package routes

import (
	"log/slog"
	"net/http"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	"github.com/onflux-tech/dockeeper/internal/shared/security"
)

// RegisterVolumeRoutes adds volume management endpoints.
func RegisterVolumeRoutes(se *core.ServeEvent, svc *services.VolumeService, cascadeSvc *services.CascadeService, rbac *middleware.RBAC) {
	volumes := se.Router.Group("/api/dk/volumes")

	volumes.POST("", func(e *core.RequestEvent) error {
		return handleCreateVolume(e, svc)
	}).BindFunc(rbac.RequireCapability(constants.CapVolumesManage))

	volumes.DELETE("/{id}", func(e *core.RequestEvent) error {
		return handleRemoveVolume(e, svc, cascadeSvc)
	}).BindFunc(rbac.RequireCapability(constants.CapVolumesManage))

	volumes.GET("/{id}/inspect", func(e *core.RequestEvent) error {
		return handleInspectVolume(e, svc)
	}).BindFunc(rbac.RequireCapability(constants.CapVolumesView))
}

type createVolumeBody struct {
	ServerID   string            `json:"server_id"`
	Name       string            `json:"name"`
	Driver     string            `json:"driver"`
	DriverOpts map[string]string `json:"driver_opts"`
}

func handleCreateVolume(e *core.RequestEvent, svc *services.VolumeService) error {
	var body createVolumeBody
	if err := e.BindBody(&body); err != nil || body.ServerID == "" || body.Name == "" {
		return e.JSON(http.StatusBadRequest, map[string]string{"error": "server_id and name are required"})
	}

	if err := security.ValidateVolumeName(body.Name); err != nil {
		return e.JSON(http.StatusBadRequest, map[string]string{"error": err.Error()})
	}

	if body.Driver == "" {
		body.Driver = "local"
	}

	userID := ""
	if e.Auth != nil {
		userID = e.Auth.Id
	}

	resp, err := svc.CreateVolume(e.Request.Context(), body.ServerID, body.Name, body.Driver, body.DriverOpts, userID, e.RealIP())
	if err != nil {
		return mapVolumeServiceError(e, err)
	}

	if !resp.GetSuccess() {
		return e.JSON(http.StatusBadGateway, map[string]string{"error": resp.GetError()})
	}

	return e.JSON(http.StatusCreated, resp)
}

func handleRemoveVolume(e *core.RequestEvent, svc *services.VolumeService, cascadeSvc *services.CascadeService) error {
	volumeID := e.Request.PathValue("id")

	var body struct {
		Force          bool                           `json:"force"`
		CascadeOptions *services.VolumeCascadeOptions `json:"cascade_options"`
	}
	_ = e.BindBody(&body)

	userID := ""
	if e.Auth != nil {
		userID = e.Auth.Id
	}

	var volumeRecord *core.Record
	if body.CascadeOptions != nil {
		record, lookupErr := e.App.FindRecordById(constants.CollVolumes, volumeID)
		if lookupErr != nil {
			slog.Warn("volume cascade skipped: record lookup failed", "volume_id", volumeID, "error", lookupErr)
		}
		volumeRecord = record
	}

	resp, err := svc.RemoveVolume(e.Request.Context(), volumeID, body.Force, userID, e.RealIP())
	if err != nil {
		return mapVolumeServiceError(e, err)
	}

	if !resp.GetSuccess() {
		return e.JSON(http.StatusBadGateway, map[string]string{"error": resp.GetError()})
	}

	var cascadeResult *services.CascadeResult
	if volumeRecord != nil {
		var cascadeErr error
		cascadeResult, cascadeErr = cascadeSvc.ExecuteVolumeCascade(volumeRecord, *body.CascadeOptions, userID, e.RealIP())
		if cascadeErr != nil {
			slog.Warn("volume cascade failed (best-effort)", "volume_id", volumeID, "error", cascadeErr)
		}
	}

	result := map[string]any{
		"success": resp.GetSuccess(),
	}
	if cascadeResult != nil {
		result["cascade"] = map[string]any{
			"deleted_resources":   cascadeResult.DeletedResources,
			"protected_resources": cascadeResult.ProtectedResources,
		}
	}

	return e.JSON(http.StatusOK, result)
}

func handleInspectVolume(e *core.RequestEvent, svc *services.VolumeService) error {
	volumeID := e.Request.PathValue("id")

	resp, err := svc.InspectVolume(e.Request.Context(), volumeID)
	if err != nil {
		return mapVolumeServiceError(e, err)
	}

	if !resp.GetSuccess() {
		return e.JSON(http.StatusBadGateway, map[string]string{"error": resp.GetError()})
	}

	return e.JSON(http.StatusOK, resp)
}

func mapVolumeServiceError(e *core.RequestEvent, err error) error {
	switch err {
	case services.ErrServerNotFound:
		return e.JSON(http.StatusNotFound, map[string]string{"error": "server not found"})
	case services.ErrServerOffline:
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "server is offline"})
	case services.ErrVolumeExists:
		return e.JSON(http.StatusConflict, map[string]string{"error": "volume already exists"})
	default:
		if err.Error() == "volume not found" {
			return e.JSON(http.StatusNotFound, map[string]string{"error": "volume not found"})
		}
		return e.JSON(http.StatusBadGateway, map[string]string{"error": err.Error()})
	}
}
