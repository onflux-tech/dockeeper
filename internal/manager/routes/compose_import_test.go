package routes

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/services"
)

func TestImportStacksResponse(t *testing.T) {
	results := []services.StackImportResult{
		{ID: "a", Name: "app", Status: services.StackImportImported, ServicesCount: 1, Services: []string{"web"}},
		{ID: "b", Name: "db", Status: services.StackImportSkipped, ServicesCount: 1, Services: []string{"db"}},
		{Name: "broken", Status: services.StackImportFailed, ServicesCount: 1, Services: []string{"api"}, Error: "compose config: exit status 1"},
	}

	body := importStacksResponse(results)

	imported := body["imported"].([]services.StackImportResult)
	require.Len(t, imported, 1)
	require.Equal(t, "app", imported[0].Name)
	require.Equal(t, services.StackImportImported, imported[0].Status)

	all := body["results"].([]services.StackImportResult)
	require.Len(t, all, 3)
	require.Equal(t, "compose config: exit status 1", all[2].Error)

	empty := importStacksResponse(nil)
	require.Empty(t, empty["imported"])
	require.Empty(t, empty["results"])
	require.NotNil(t, empty["imported"])
	require.NotNil(t, empty["results"])
}
