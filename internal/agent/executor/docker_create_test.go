package executor

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/docker/docker/api/types/container"
	dockerclient "github.com/docker/docker/client"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type autoPullDaemon struct {
	mu          sync.Mutex
	createCalls int
	authHeader  string
}

func (d *autoPullDaemon) handler(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/containers/create"):
		d.mu.Lock()
		d.createCalls++
		call := d.createCalls
		d.mu.Unlock()

		if call == 1 {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = fmt.Fprint(w, `{"message":"No such image: user/repo"}`)
			return
		}
		writeFakeJSON(w, container.CreateResponse{ID: "abc123456789"})
	case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/images/create"):
		d.mu.Lock()
		d.authHeader = r.Header.Get("X-Registry-Auth")
		d.mu.Unlock()
		_, _ = fmt.Fprint(w, `{"status":"Pulling"}`+"\n")
	default:
		http.NotFound(w, r)
	}
}

func TestCreateAutoPullUsesRegistryAuth(t *testing.T) {
	daemon := &autoPullDaemon{}
	server := httptest.NewServer(http.HandlerFunc(daemon.handler))
	t.Cleanup(server.Close)

	cli, err := dockerclient.NewClientWithOpts(
		dockerclient.WithHost(server.URL),
		dockerclient.WithVersion("1.47"),
	)
	require.NoError(t, err)
	t.Cleanup(func() { _ = cli.Close() })

	exec := NewDockerExecutorFromClient(cli)
	result := exec.Create(context.Background(), &ContainerSpec{
		Name:         "app",
		Image:        "user/repo",
		RegistryAuth: "encoded-auth",
		AutoStart:    false,
	})

	require.True(t, result.Success, result.Error)
	daemon.mu.Lock()
	assert.Equal(t, "encoded-auth", daemon.authHeader)
	assert.Equal(t, 2, daemon.createCalls)
	daemon.mu.Unlock()
}
