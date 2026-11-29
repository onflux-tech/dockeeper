package routes

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"

	dockerregistry "github.com/docker/docker/api/types/registry"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/metadata"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type imagePullCommandStream struct {
	ctx  context.Context
	mu   sync.Mutex
	sent []*agentpb.OpenChannelResponse
}

func (m *imagePullCommandStream) Send(msg *agentpb.OpenChannelResponse) error {
	m.mu.Lock()
	m.sent = append(m.sent, msg)
	m.mu.Unlock()
	return nil
}

func (m *imagePullCommandStream) Recv() (*agentpb.OpenChannelRequest, error) {
	<-m.ctx.Done()
	return nil, m.ctx.Err()
}

func (m *imagePullCommandStream) SetHeader(metadata.MD) error  { return nil }
func (m *imagePullCommandStream) SendHeader(metadata.MD) error { return nil }
func (m *imagePullCommandStream) SetTrailer(metadata.MD)       {}
func (m *imagePullCommandStream) Context() context.Context     { return m.ctx }
func (m *imagePullCommandStream) SendMsg(any) error            { return nil }
func (m *imagePullCommandStream) RecvMsg(any) error            { return nil }

func (m *imagePullCommandStream) signals() []*agentpb.OpenDataStreamSignal {
	m.mu.Lock()
	defer m.mu.Unlock()

	signals := make([]*agentpb.OpenDataStreamSignal, 0, len(m.sent))
	for _, msg := range m.sent {
		if signal := msg.GetOpenDataStream(); signal != nil {
			signals = append(signals, signal)
		}
	}
	return signals
}

type imagePullDataStream struct {
	msgs []*agentpb.OpenDataStreamRequest
	pos  int
}

func (m *imagePullDataStream) Send(*agentpb.OpenDataStreamResponse) error { return nil }

func (m *imagePullDataStream) Recv() (*agentpb.OpenDataStreamRequest, error) {
	if m.pos >= len(m.msgs) {
		return nil, io.EOF
	}
	msg := m.msgs[m.pos]
	m.pos++
	return msg, nil
}

func (m *imagePullDataStream) SetHeader(metadata.MD) error  { return nil }
func (m *imagePullDataStream) SendHeader(metadata.MD) error { return nil }
func (m *imagePullDataStream) SetTrailer(metadata.MD)       {}
func (m *imagePullDataStream) Context() context.Context     { return context.Background() }
func (m *imagePullDataStream) SendMsg(any) error            { return nil }
func (m *imagePullDataStream) RecvMsg(any) error            { return nil }

func runImagePullSSE(t *testing.T, adapter *services.RegistryAdapter, imageRef string) (*httptest.ResponseRecorder, *agentpb.OpenDataStreamSignal) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	serverCol, err := app.FindCollectionByNameOrId(constants.CollServers)
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "image-pull-host")
	server.Set("hostname", "image-pull-host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	registry := channel.NewRegistry(app, nil)
	cmd := &imagePullCommandStream{ctx: context.Background()}
	agentChannel := channel.NewAgentChannel(server.Id, cmd)
	registry.Register(server.Id, agentChannel)
	t.Cleanup(func() { registry.Unregister(server.Id) })

	svc := services.NewImageService(app, nil, registry)

	query := url.Values{}
	query.Set("server_id", server.Id)
	query.Set("image", imageRef)
	req := httptest.NewRequest(http.MethodGet, "/api/dk/images/pull?"+query.Encode(), nil)
	res := httptest.NewRecorder()
	event := &core.RequestEvent{App: app}
	event.Request = req
	event.Response = res

	done := make(chan error, 1)
	go func() {
		done <- handlePullImageSSE(event, svc, registry, adapter)
	}()

	var signal *agentpb.OpenDataStreamSignal
	require.Eventually(t, func() bool {
		signals := cmd.signals()
		if len(signals) == 0 {
			return false
		}
		signal = signals[0]
		return true
	}, 2*time.Second, 10*time.Millisecond)

	require.NotNil(t, signal.GetPullImage())
	stream := &imagePullDataStream{msgs: []*agentpb.OpenDataStreamRequest{
		{Payload: &agentpb.OpenDataStreamRequest_Progress{
			Progress: &agentpb.DataStreamProgress{Status: "Pulling"},
		}},
	}}
	require.True(t, agentChannel.DeliverDataStream(signal.GetStreamId(), stream))

	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for image pull SSE handler")
	}

	return res, signal
}

func TestPullImageSSECarriesRegistryAuth(t *testing.T) {
	adapter := services.NewRegistryAdapter("")
	adapter.SetCredentials(map[string]services.RegistryCredential{
		"registry-1.docker.io": {Username: "alice", Password: "secret"},
	})

	res, signal := runImagePullSSE(t, adapter, "user/repo")

	assert.Equal(t, "user/repo", signal.GetPullImage().GetImageRef())
	cfg, err := dockerregistry.DecodeAuthConfig(signal.GetPullImage().GetRegistryAuth())
	require.NoError(t, err)
	assert.Equal(t, "alice", cfg.Username)
	assert.Equal(t, "secret", cfg.Password)

	body := res.Body.String()
	assert.Contains(t, body, "event: progress")
	assert.Contains(t, body, "event: done")
}

func TestPullImageSSEWithoutCredentialSendsEmptyAuth(t *testing.T) {
	adapter := services.NewRegistryAdapter("")

	_, signal := runImagePullSSE(t, adapter, "user/repo")

	assert.Empty(t, signal.GetPullImage().GetRegistryAuth())
}
