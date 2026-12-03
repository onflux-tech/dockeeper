package collector

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/events"
	"github.com/docker/docker/api/types/image"
	dockerclient "github.com/docker/docker/client"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func fakeDaemonClient(t *testing.T, handler http.HandlerFunc) *DockerClient {
	t.Helper()

	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	cli, err := dockerclient.NewClientWithOpts(dockerclient.WithHost(server.URL), dockerclient.WithVersion("1.47"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = cli.Close() })
	return &DockerClient{cli: cli, lastCPU: make(map[string]container.CPUStats)}
}

func TestListImagesSkipsIntermediateLayers(t *testing.T) {
	all := make(chan string, 1)
	d := fakeDaemonClient(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if strings.HasSuffix(r.URL.Path, "/images/json") {
			all <- r.URL.Query().Get("all")
			_ = json.NewEncoder(w).Encode([]image.Summary{})
			return
		}
		_ = json.NewEncoder(w).Encode([]container.Summary{})
	})

	_, err := d.ListImages(context.Background())

	require.NoError(t, err)
	assert.Empty(t, <-all)
}

func TestWatchContainerEventsFollowsNetworkMembership(t *testing.T) {
	filtersSeen := make(chan string, 1)
	d := fakeDaemonClient(t, func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/events") {
			http.NotFound(w, r)
			return
		}
		filtersSeen <- r.URL.Query().Get("filters")
		w.Header().Set("Content-Type", "application/json")
		encoder := json.NewEncoder(w)
		_ = encoder.Encode(events.Message{Type: events.NetworkEventType, Action: events.ActionCreate, Actor: events.Actor{ID: "net1"}})
		_ = encoder.Encode(events.Message{Type: events.NetworkEventType, Action: events.ActionConnect, Actor: events.Actor{
			ID: "net1", Attributes: map[string]string{"container": "abc123abc123abc123"},
		}})
		_ = encoder.Encode(events.Message{Type: events.ContainerEventType, Action: events.ActionStart, Actor: events.Actor{ID: "c1"}})
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	stream, _ := d.WatchContainerEvents(ctx)

	var got []ContainerEvent
	for len(got) < 2 {
		select {
		case ev := <-stream:
			got = append(got, ev)
		case <-time.After(2 * time.Second):
			t.Fatalf("received only %v", got)
		}
	}
	assert.Equal(t, []ContainerEvent{
		{ContainerID: "abc123abc123abc123", Action: "network_connect"},
		{ContainerID: "c1", Action: "start"},
	}, got)
	query := <-filtersSeen
	assert.Contains(t, query, "container")
	assert.Contains(t, query, "network")
}

func TestDiscoveryReinspectsOnNetworkChangeWithoutRevivingRemoved(t *testing.T) {
	orch := &fakeOrchestrator{containers: []*agentpb.ContainerInfo{
		{ContainerId: "c1"},
		{ContainerId: "c2"},
	}}
	client := &fakeDiscoveryClient{}
	d := newIncrementalDiscovery(orch, client)
	seedDiscoveryContainers(d, orch, client, orch.containers)
	orch.inspectResult = &agentpb.ContainerInfo{ContainerId: "c2", NetworksJson: `{"proxy":{}}`}

	d.handleContainerEvent(ContainerEvent{ContainerID: "c1", Action: "destroy"})
	d.handleContainerEvent(ContainerEvent{ContainerID: "c1", Action: "network_disconnect"})
	d.handleContainerEvent(ContainerEvent{ContainerID: "c2", Action: "network_connect"})
	d.collect(context.Background())

	assert.Equal(t, []string{"c2"}, orch.inspectCalls)
	require.NotNil(t, client.lastContainers)
	require.Len(t, client.lastContainers.GetContainers(), 1)
	assert.Equal(t, `{"proxy":{}}`, client.lastContainers.GetContainers()[0].GetNetworksJson())
}
