package routes

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

// RegisterSystemRoutes registers self-update and version endpoints.
func RegisterSystemRoutes(se *core.ServeEvent, app core.App, updateSvc *services.SelfUpdateService, rbac *middleware.RBAC) {
	group := se.Router.Group("/api/dk/system")

	// Public: version info.
	group.GET("/version", func(e *core.RequestEvent) error {
		return e.JSON(http.StatusOK, map[string]string{
			"version": updateSvc.CurrentVersion(),
		})
	})

	// Check for updates.
	group.GET("/update/check", handleUpdateCheck(updateSvc)).BindFunc(rbac.RequireCapability(constants.CapSettingsView))

	// Trigger manager self-update.
	group.POST("/update/manager", handleManagerUpdate(updateSvc)).BindFunc(rbac.RequireCapability(constants.CapSettingsManage))

	// Agent update plan and trigger.
	group.GET("/update/agent/{id}", handleAgentUpdatePlan(app, updateSvc)).BindFunc(rbac.RequireCapability(constants.CapSettingsView))
	group.POST("/update/agent/{id}", handleAgentUpdate(app, updateSvc)).BindFunc(rbac.RequireCapability(constants.CapSettingsManage))
}

func handleUpdateCheck(svc *services.SelfUpdateService) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		release, isNewer, err := svc.CheckForUpdate()
		if err != nil {
			return e.JSON(http.StatusBadGateway, map[string]string{"error": err.Error()})
		}

		resp := map[string]any{
			"available": isNewer,
			"current":   svc.CurrentVersion(),
		}

		if release != nil {
			resp["latest"] = release.TagName
			resp["changelog"] = release.Body
			resp["published_at"] = release.PublishedAt

			assets := make([]map[string]any, 0, len(release.Assets))
			for _, a := range release.Assets {
				assets = append(assets, map[string]any{
					"name": a.Name,
					"size": a.Size,
					"url":  a.BrowserDownloadURL,
				})
			}
			resp["assets"] = assets
		}

		return e.JSON(http.StatusOK, resp)
	}
}

func handleManagerUpdate(svc *services.SelfUpdateService) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		release, isNewer, err := svc.CheckForUpdate()
		if err != nil {
			return e.JSON(http.StatusBadGateway, map[string]string{"error": err.Error()})
		}
		if !isNewer || release == nil {
			return e.JSON(http.StatusOK, map[string]string{"message": "already up to date"})
		}

		// SSE progress
		w := e.Response
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)

		flusher, ok := w.(http.Flusher)
		if !ok {
			return e.JSON(http.StatusInternalServerError, map[string]string{"error": "streaming not supported"})
		}

		sendSSE := func(event string, data any) {
			raw, _ := json.Marshal(data)
			_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, raw)
			flusher.Flush()
		}

		sendSSE("progress", map[string]any{"step": "downloading", "message": "Downloading " + release.TagName + "..."})

		if err := svc.ExecuteManagerUpdate(release); err != nil {
			sendSSE("error", map[string]any{"message": err.Error()})
			return nil
		}

		sendSSE("complete", map[string]any{"step": "done", "message": "Update installed. Restart required.", "version": release.TagName})
		return nil
	}
}

type agentUpdateService interface {
	CurrentVersion() string
	CheckForUpdate() (*services.Release, bool, error)
	DownloadAsset(release *services.Release, component, goos, goarch string) ([]byte, string, error)
	HasAsset(release *services.Release, goos, goarch string) bool
	UpdateAgent(ctx context.Context, serverID, version string, binaryData []byte, checksum string) error
}

func agentUpdateTarget(server *core.Record) (string, string) {
	serverOS := server.GetString("os")
	serverArch := server.GetString("arch")
	if serverOS == "" {
		serverOS = "linux"
	}
	if serverArch == "" {
		serverArch = "amd64"
	}
	return serverOS, serverArch
}

func buildAgentUpdatePlan(server *core.Record, svc agentUpdateService, goos, goarch string) (services.AgentUpdatePlan, error) {
	_, bundledErr := localAgentBinaryPath(goos, goarch)
	release, _, err := svc.CheckForUpdate()
	if err != nil {
		release = nil
	}
	plan := services.ResolveAgentUpdate(services.AgentUpdateInput{
		InstalledVersion: server.GetString("agent_version"),
		BundledVersion:   svc.CurrentVersion(),
		BundledAvailable: bundledErr == nil,
		Release:          release,
		ReleaseHasAsset:  svc.HasAsset(release, goos, goarch),
		AgentRuntime:     server.GetString("agent_runtime"),
	})
	if plan.Source == "" {
		return plan, fmt.Errorf("no agent binary available for %s/%s", goos, goarch)
	}
	return plan, nil
}

func handleAgentUpdatePlan(app core.App, svc agentUpdateService) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		serverID := e.Request.PathValue("id")
		if serverID == "" {
			return e.JSON(http.StatusBadRequest, map[string]string{"error": "server id required"})
		}

		server, err := app.FindRecordById(constants.CollServers, serverID)
		if err != nil {
			return e.JSON(http.StatusNotFound, map[string]string{"error": "server not found"})
		}

		goos, goarch := agentUpdateTarget(server)
		plan, err := buildAgentUpdatePlan(server, svc, goos, goarch)
		if err != nil {
			return e.JSON(http.StatusBadGateway, map[string]string{"error": err.Error()})
		}
		return e.JSON(http.StatusOK, plan)
	}
}

func agentUpdateEvent(step string, plan services.AgentUpdatePlan, message string) map[string]any {
	data := agentUpdatePlanFields(plan)
	data["step"] = step
	if message != "" {
		data["message"] = message
	}
	return data
}

func agentUpdatePlanFields(plan services.AgentUpdatePlan) map[string]any {
	return map[string]any{
		"source":        plan.Source,
		"from_version":  plan.FromVersion,
		"to_version":    plan.ToVersion,
		"available":     plan.Available,
		"agent_runtime": plan.AgentRuntime,
	}
}

func loadAgentUpdateBinary(svc agentUpdateService, plan services.AgentUpdatePlan, goos, goarch, installed string) ([]byte, string, string, string, error) {
	if plan.Source == services.AgentUpdateSourceBundled {
		data, checksum, err := readLocalAgentBinary(goos, goarch)
		return data, checksum, plan.Source, plan.ToVersion, err
	}

	release, _, releaseErr := svc.CheckForUpdate()
	if releaseErr == nil {
		data, checksum, err := svc.DownloadAsset(release, "agent", goos, goarch)
		if err == nil {
			return data, checksum, plan.Source, plan.ToVersion, nil
		}
		releaseErr = err
	}

	_, bundledErr := localAgentBinaryPath(goos, goarch)
	fallback := services.ResolveAgentUpdate(services.AgentUpdateInput{
		InstalledVersion: installed,
		BundledVersion:   svc.CurrentVersion(),
		BundledAvailable: bundledErr == nil,
	})
	if !fallback.Available || fallback.Source != services.AgentUpdateSourceBundled {
		return nil, "", "", "", releaseErr
	}

	data, checksum, err := readLocalAgentBinary(goos, goarch)
	return data, checksum, fallback.Source, fallback.ToVersion, err
}

func handleAgentUpdate(app core.App, svc agentUpdateService) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		serverID := e.Request.PathValue("id")
		if serverID == "" {
			return e.JSON(http.StatusBadRequest, map[string]string{"error": "server id required"})
		}

		server, err := app.FindRecordById(constants.CollServers, serverID)
		if err != nil {
			return e.JSON(http.StatusNotFound, map[string]string{"error": "server not found"})
		}
		if server.GetString("ip_address") == "" {
			return e.JSON(http.StatusBadRequest, map[string]string{"error": "server has no IP address"})
		}

		goos, goarch := agentUpdateTarget(server)
		plan, err := buildAgentUpdatePlan(server, svc, goos, goarch)
		if err != nil {
			return e.JSON(http.StatusBadGateway, map[string]string{"error": err.Error()})
		}
		if !plan.Available {
			data := agentUpdatePlanFields(plan)
			data["message"] = "agent already up to date"
			return e.JSON(http.StatusOK, data)
		}

		w := e.Response
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)

		flusher, ok := w.(http.Flusher)
		if !ok {
			return e.JSON(http.StatusInternalServerError, map[string]string{"error": "streaming not supported"})
		}

		sendSSE := func(event string, data any) {
			raw, _ := json.Marshal(data)
			_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, raw)
			flusher.Flush()
		}

		sendSSE("progress", agentUpdateEvent("resolved", plan, ""))

		binaryData, checksum, source, version, err := loadAgentUpdateBinary(svc, plan, goos, goarch, server.GetString("agent_version"))
		if err != nil {
			sendSSE("error", map[string]any{"message": err.Error()})
			return nil
		}
		if source != plan.Source {
			plan.Source = source
			plan.ToVersion = version
			sendSSE("progress", agentUpdateEvent("fallback", plan, "Release download failed, using bundled agent "+version+"..."))
		}

		message := fmt.Sprintf("Downloading agent %s for %s/%s...", version, goos, goarch)
		if source == services.AgentUpdateSourceBundled {
			message = fmt.Sprintf("Using bundled agent binary for %s/%s...", goos, goarch)
		}
		sendSSE("progress", agentUpdateEvent("downloading", plan, message))
		sendSSE("progress", agentUpdateEvent("uploading", plan, fmt.Sprintf("Streaming binary to agent (%d bytes)...", len(binaryData))))

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		if err := svc.UpdateAgent(ctx, serverID, version, binaryData, checksum); err != nil {
			sendSSE("error", map[string]any{"message": err.Error()})
			return nil
		}

		complete := agentUpdateEvent("done", plan, "Agent updated to "+version+". Agent will restart automatically.")
		complete["version"] = version
		sendSSE("complete", complete)
		return nil
	}
}
