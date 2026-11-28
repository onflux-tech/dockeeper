package routes

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func TestNetworkDeleteRequiresNetworksManage(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapNetworksView})

	rec := performAuthorizedRequest(
		readGuardMux(t, fixture.app),
		http.MethodDelete,
		"/api/dk/networks/"+fixture.network.Id,
		fixture.token,
	)

	require.Equal(t, http.StatusForbidden, rec.Code)
}
