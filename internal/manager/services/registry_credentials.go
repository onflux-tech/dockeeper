package services

import (
	"log/slog"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func ReloadRegistryCredentials(app core.App, adapter *RegistryAdapter) {
	adapter.reloadMu.Lock()
	defer adapter.reloadMu.Unlock()

	records, err := app.FindRecordsByFilter(
		constants.CollRegistryCredentials,
		"", "-updated", 0, 0,
	)
	if err != nil {
		slog.Warn("failed to load registry credentials", "error", err)
		adapter.SetCredentials(map[string]RegistryCredential{})
		return
	}

	creds := make(map[string]RegistryCredential, len(records))
	for _, r := range records {
		cred, err := adapter.LoadCredential(r.GetString("config"))
		if err != nil {
			slog.Warn("failed to decrypt registry credential",
				"id", r.Id,
				"host", r.GetString("registry_host"),
				"error", err,
			)
			continue
		}

		host := NormalizeRegistryHost(r.GetString("registry_host"))
		if _, exists := creds[host]; exists {
			slog.Warn("duplicate normalized registry host", "host", host)
			continue
		}
		creds[host] = *cred
	}

	adapter.SetCredentials(creds)
	slog.Info("registry credentials loaded", "count", len(creds))
}
