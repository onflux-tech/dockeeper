package routes

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type resourceCommandFixture struct {
	*readGuardFixture
	mux       http.Handler
	agent     *scriptedCommandStream
	published chan events.Event
	serverID  string
}

func newResourceCommandFixture(t *testing.T, reply agentReply) *resourceCommandFixture {
	t.Helper()

	base := newReadGuardFixture(t, []string{
		constants.CapImagesView, constants.CapImagesManage,
		constants.CapVolumesView, constants.CapVolumesManage,
		constants.CapNetworksView, constants.CapNetworksManage,
	})
	app := base.app
	serverID := base.volume.GetString("server")

	bus := events.NewBus()
	published := make(chan events.Event, 16)
	bus.Subscribe(events.HandlerFunc(func(e events.Event) { published <- e }))
	t.Cleanup(bus.Close)

	registry := channel.NewRegistry(app, events.NewBus())
	auditStore := store.NewAuditStore(app)
	imageSvc := services.NewImageService(app, auditStore, registry, bus)
	volumeSvc := services.NewVolumeService(app, auditStore, registry, bus)
	networkSvc := services.NewNetworkService(app, auditStore, registry)
	cascadeSvc := services.NewCascadeService(app, auditStore, volumeSvc)
	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)
	serve := &core.ServeEvent{App: app, Router: router}
	require.NoError(t, app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterImageRoutes(e, app, imageSvc, registry, services.NewRegistryAdapter(""), rbac)
		RegisterVolumeRoutes(e, volumeSvc, cascadeSvc, rbac)
		RegisterNetworkRoutes(e, networkSvc, rbac)
		return e.Next()
	}))
	mux, err := router.BuildMux()
	require.NoError(t, err)

	return &resourceCommandFixture{
		readGuardFixture: base,
		mux:              mux,
		agent:            connectScriptedAgent(t, registry, serverID, reply),
		published:        published,
		serverID:         serverID,
	}
}

func (f *resourceCommandFixture) request(ctx context.Context, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body)).WithContext(ctx)
	req.Header.Set("Authorization", f.token)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	f.mux.ServeHTTP(rec, req)
	return rec
}

func (f *resourceCommandFixture) do(method, path, body string) *httptest.ResponseRecorder {
	return f.request(context.Background(), method, path, body)
}

func (f *resourceCommandFixture) nextEvent(t *testing.T) events.Event {
	t.Helper()

	select {
	case event := <-f.published:
		return event
	case <-time.After(2 * time.Second):
		t.Fatal("no event published")
		return events.Event{}
	}
}

func (f *resourceCommandFixture) noEvent(t *testing.T) {
	t.Helper()

	select {
	case event := <-f.published:
		t.Fatalf("unexpected event %s", event.Type)
	case <-time.After(200 * time.Millisecond):
	}
}

func (f *resourceCommandFixture) seedImage(t *testing.T, imageID string, inUse bool) *core.Record {
	t.Helper()

	image := core.NewRecord(mustCollection(t, f.app, constants.CollImages))
	image.Set("server", f.serverID)
	image.Set("image_id", imageID)
	image.Set("tags", []string{"repo:tag", "repo:latest"})
	image.Set("in_use", inUse)
	require.NoError(t, f.app.Save(image))
	return image
}

func pruneReply(resp *agentpb.ImagePruneResponse) agentReply {
	return func(*agentpb.ChannelCommand) *agentpb.ChannelCommandResult {
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_PruneImages{PruneImages: resp}}
	}
}

func removeImageReply(success bool) agentReply {
	return func(*agentpb.ChannelCommand) *agentpb.ChannelCommandResult {
		resp := &agentpb.ImageRemoveResponse{Success: success}
		if !success {
			resp.Error = "conflict: image is being used"
		}
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_RemoveImage{RemoveImage: resp}}
	}
}

func errorBody(t *testing.T, res *httptest.ResponseRecorder) string {
	t.Helper()

	var body map[string]any
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &body))
	message, _ := body["error"].(string)
	return message
}

func TestPruneImagesPublishesResult(t *testing.T) {
	f := newResourceCommandFixture(t, pruneReply(&agentpb.ImagePruneResponse{
		Success:        true,
		Deleted:        []string{"sha256:87c02fd58f47ffff", "repo:old"},
		SpaceReclaimed: 2048,
	}))
	f.seedImage(t, "87c02fd58f47", false)

	res := f.do(http.MethodPost, "/api/dk/images/prune", `{"server_id":"`+f.serverID+`","all":true}`)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	event := f.nextEvent(t)
	require.Equal(t, events.ImagePruned, event.Type)
	require.Equal(t, f.serverID, event.ServerID)
	require.Equal(t, "route-test-server", event.ServerName)
	require.Equal(t, 1, event.Details["images_deleted"])
	require.Equal(t, uint64(2048), event.Details["space_reclaimed"])
	require.Equal(t, true, event.Details["all"])
}

func TestPruneImagesFailureIsAnError(t *testing.T) {
	f := newResourceCommandFixture(t, pruneReply(&agentpb.ImagePruneResponse{Error: "a prune operation is already running"}))

	res := f.do(http.MethodPost, "/api/dk/images/prune", `{"server_id":"`+f.serverID+`"}`)

	require.Equal(t, http.StatusBadGateway, res.Code, res.Body.String())
	require.Equal(t, "a prune operation is already running", errorBody(t, res))
	event := f.nextEvent(t)
	require.Equal(t, events.ImagePruneFailed, event.Type)
	require.Equal(t, events.SeverityWarning, event.Severity)
	require.Equal(t, "a prune operation is already running", event.Details["error"])
}

func TestPruneImagesTransportErrorPublishesNothing(t *testing.T) {
	f := newResourceCommandFixture(t, func(*agentpb.ChannelCommand) *agentpb.ChannelCommandResult { return nil })

	res := f.do(http.MethodPost, "/api/dk/images/prune", `{"server_id":"`+f.serverID+`"}`)

	require.Equal(t, http.StatusBadGateway, res.Code, res.Body.String())
	f.noEvent(t)
}

func TestImageCommandsSurviveAClosedRequest(t *testing.T) {
	f := newResourceCommandFixture(t, pruneReply(&agentpb.ImagePruneResponse{Success: true}))
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	res := f.request(ctx, http.MethodPost, "/api/dk/images/prune", `{"server_id":"`+f.serverID+`"}`)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.Len(t, f.agent.commands(), 1)
}

func anyResourceReply(cmd *agentpb.ChannelCommand) *agentpb.ChannelCommandResult {
	switch {
	case cmd.GetRemoveImage() != nil:
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_RemoveImage{RemoveImage: &agentpb.ImageRemoveResponse{Success: true}}}
	case cmd.GetRemoveVolume() != nil:
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_RemoveVolume{RemoveVolume: &agentpb.RemoveVolumeResponse{Success: true}}}
	case cmd.GetCreateNetwork() != nil:
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_CreateNetwork{CreateNetwork: &agentpb.CreateNetworkResponse{Success: true, NetworkId: "new-network-id"}}}
	case cmd.GetRemoveNetwork() != nil:
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_RemoveNetwork{RemoveNetwork: &agentpb.RemoveNetworkResponse{Success: true}}}
	case cmd.GetConnectContainer() != nil:
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_ConnectContainer{ConnectContainer: &agentpb.NetworkConnectResponse{Success: true}}}
	default:
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_DisconnectContainer{DisconnectContainer: &agentpb.NetworkDisconnectResponse{Success: true}}}
	}
}

func TestResourceMutationsSurviveAClosedRequest(t *testing.T) {
	f := newResourceCommandFixture(t, anyResourceReply)
	image := f.seedImage(t, "87c02fd58f47", false)
	container := core.NewRecord(mustCollection(t, f.app, constants.CollContainers))
	container.Set("server", f.serverID)
	container.Set("container_id", "abc123abc123")
	container.Set("name", "web")
	container.Set("image", "nginx:1.27")
	container.Set("status", "running")
	require.NoError(t, f.app.Save(container))

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	target := `{"container_id":"` + container.Id + `"}`
	requests := []struct{ method, path, body string }{
		{http.MethodDelete, "/api/dk/images/" + image.Id, ""},
		{http.MethodDelete, "/api/dk/volumes/" + f.volume.Id, ""},
		{http.MethodPost, "/api/dk/networks", `{"server_id":"` + f.serverID + `","name":"edge","driver":"bridge"}`},
		{http.MethodPost, "/api/dk/networks/" + f.network.Id + "/connect", target},
		{http.MethodPost, "/api/dk/networks/" + f.network.Id + "/disconnect", target},
		{http.MethodDelete, "/api/dk/networks/" + f.network.Id, ""},
	}

	for index, req := range requests {
		res := f.request(ctx, req.method, req.path, req.body)

		require.Less(t, res.Code, http.StatusMultipleChoices, req.method+" "+req.path+" "+res.Body.String())
		require.Len(t, f.agent.commands(), index+1, req.method+" "+req.path)
	}
}

func TestRemoveImageInUseIsRefused(t *testing.T) {
	f := newResourceCommandFixture(t, removeImageReply(true))
	image := f.seedImage(t, "87c02fd58f47", true)

	res := f.do(http.MethodDelete, "/api/dk/images/"+image.Id+"?force=true", "")

	require.Equal(t, http.StatusConflict, res.Code, res.Body.String())
	require.Equal(t, "image is in use", errorBody(t, res))
	require.Empty(t, f.agent.commands())
}

func TestRemoveImageFailureIsAnError(t *testing.T) {
	f := newResourceCommandFixture(t, removeImageReply(false))
	image := f.seedImage(t, "87c02fd58f47", false)

	res := f.do(http.MethodDelete, "/api/dk/images/"+image.Id+"?force=true", "")

	require.Equal(t, http.StatusBadGateway, res.Code, res.Body.String())
	require.Equal(t, "conflict: image is being used", errorBody(t, res))
}

func volumeReply(inspect *agentpb.InspectVolumeResponse, removed bool) agentReply {
	return func(cmd *agentpb.ChannelCommand) *agentpb.ChannelCommandResult {
		switch {
		case cmd.GetInspectVolume() != nil:
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_InspectVolume{InspectVolume: inspect}}
		case cmd.GetCreateVolume() != nil:
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_CreateVolume{
				CreateVolume: &agentpb.CreateVolumeResponse{Success: true, Name: cmd.GetCreateVolume().GetName()},
			}}
		default:
			resp := &agentpb.RemoveVolumeResponse{Success: removed}
			if !removed {
				resp.Error = "volume is in use"
			}
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_RemoveVolume{RemoveVolume: resp}}
		}
	}
}

func TestRemoveVolumePublishesResult(t *testing.T) {
	f := newResourceCommandFixture(t, volumeReply(nil, true))

	res := f.do(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, "")

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	event := f.nextEvent(t)
	require.Equal(t, events.VolumeRemoved, event.Type)
	require.Equal(t, "route-test-volume", event.Details["name"])
}

func TestRemoveVolumeRefusalPublishesFailure(t *testing.T) {
	f := newResourceCommandFixture(t, volumeReply(nil, false))

	res := f.do(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, "")

	require.Equal(t, http.StatusBadGateway, res.Code, res.Body.String())
	event := f.nextEvent(t)
	require.Equal(t, events.VolumeRemoveFailed, event.Type)
	require.Equal(t, "volume is in use", event.Details["error"])
}

func TestCreateVolumeRefusesAnExistingName(t *testing.T) {
	f := newResourceCommandFixture(t, volumeReply(&agentpb.InspectVolumeResponse{Success: true, Name: "data"}, true))

	res := f.do(http.MethodPost, "/api/dk/volumes", `{"server_id":"`+f.serverID+`","name":"data"}`)

	require.Equal(t, http.StatusConflict, res.Code, res.Body.String())
	require.Equal(t, "volume already exists", errorBody(t, res))
	for _, cmd := range f.agent.commands() {
		require.Nil(t, cmd.GetCreateVolume())
	}
}

func TestCreateVolumeWithAFreeName(t *testing.T) {
	f := newResourceCommandFixture(t, volumeReply(&agentpb.InspectVolumeResponse{
		Error: "volume inspect data: Error response from daemon: get data: no such volume",
	}, true))

	res := f.do(http.MethodPost, "/api/dk/volumes", `{"server_id":"`+f.serverID+`","name":"data"}`)

	require.Equal(t, http.StatusCreated, res.Code, res.Body.String())
	commands := f.agent.commands()
	require.Len(t, commands, 2)
	require.Equal(t, "data", commands[1].GetCreateVolume().GetName())
}

func TestCreateVolumeStopsWhenInspectFails(t *testing.T) {
	f := newResourceCommandFixture(t, volumeReply(&agentpb.InspectVolumeResponse{Error: "Cannot connect to the Docker daemon"}, true))

	res := f.do(http.MethodPost, "/api/dk/volumes", `{"server_id":"`+f.serverID+`","name":"data"}`)

	require.Equal(t, http.StatusBadGateway, res.Code, res.Body.String())
	require.Len(t, f.agent.commands(), 1)
}

func TestNetworkMembershipIsReflectedAtOnce(t *testing.T) {
	f := newResourceCommandFixture(t, func(cmd *agentpb.ChannelCommand) *agentpb.ChannelCommandResult {
		if cmd.GetConnectContainer() != nil {
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_ConnectContainer{
				ConnectContainer: &agentpb.NetworkConnectResponse{Success: true},
			}}
		}
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_DisconnectContainer{
			DisconnectContainer: &agentpb.NetworkDisconnectResponse{Success: true},
		}}
	})
	container := core.NewRecord(mustCollection(t, f.app, constants.CollContainers))
	container.Set("server", f.serverID)
	container.Set("container_id", "abc123abc123")
	container.Set("name", "web")
	container.Set("image", "nginx:1.27")
	container.Set("status", "running")
	container.Set("networks", map[string]any{"bridge": map[string]any{"IPAddress": "172.17.0.2"}})
	require.NoError(t, f.app.Save(container))
	networkNames := func() []string {
		record, err := f.app.FindRecordById(constants.CollContainers, container.Id)
		require.NoError(t, err)
		networks := map[string]any{}
		require.NoError(t, record.UnmarshalJSONField("networks", &networks))
		names := make([]string, 0, len(networks))
		for name := range networks {
			names = append(names, name)
		}
		return names
	}
	body := `{"container_id":"` + container.Id + `"}`

	res := f.do(http.MethodPost, "/api/dk/networks/"+f.network.Id+"/connect", body)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.ElementsMatch(t, []string{"bridge", "route-test-network"}, networkNames())

	res = f.do(http.MethodPost, "/api/dk/networks/"+f.network.Id+"/disconnect", body)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.ElementsMatch(t, []string{"bridge"}, networkNames())
}
