package collector

import (
	"log/slog"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestApplyUnitUptimeInactive(t *testing.T) {
	unit := &SystemdUnit{Active: "inactive", UptimeSeconds: 99}
	applyUnitUptime(unit, 3_600_000_000, 7_200)
	require.Zero(t, unit.UptimeSeconds)
}

func TestApplyUnitUptimeActive(t *testing.T) {
	unit := &SystemdUnit{Active: "active"}
	applyUnitUptime(unit, 3_600_000_000, 7_200)
	require.Equal(t, uint64(3_600), unit.UptimeSeconds)
}

func TestApplyUnitProperties(t *testing.T) {
	properties := map[string]any{
		"MainPID":                       uint32(4321),
		"User":                          "www-data",
		"ActiveEnterTimestampMonotonic": uint64(3_600_000_000),
	}

	unit := &SystemdUnit{Active: "active"}
	applyUnitProperties(unit, properties, 7_200)
	require.Equal(t, uint32(4321), unit.MainPID)
	require.Equal(t, "www-data", unit.User)
	require.Equal(t, uint64(3_600), unit.UptimeSeconds)

	inactive := &SystemdUnit{Active: "inactive"}
	applyUnitProperties(inactive, properties, 7_200)
	require.Zero(t, inactive.UptimeSeconds)
}

func TestApplySystemctlProperties(t *testing.T) {
	values := map[string]string{
		"MainPID":                       "4321",
		"User":                          "www-data",
		"ActiveEnterTimestampMonotonic": "3600000000",
	}

	unit := &SystemdUnit{Active: "active"}
	applySystemctlProperties(unit, values, 7_200)
	require.Equal(t, uint32(4321), unit.MainPID)
	require.Equal(t, "www-data", unit.User)
	require.Equal(t, uint64(3_600), unit.UptimeSeconds)

	inactive := &SystemdUnit{Active: "inactive"}
	applySystemctlProperties(inactive, values, 7_200)
	require.Zero(t, inactive.UptimeSeconds)
}

func TestSystemctlUptimeEnablesCPU(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "system.slice", "nginx.service")
	require.NoError(t, os.MkdirAll(dir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "cpu.stat"), []byte("usage_usec 2500000\n"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "memory.current"), []byte("1048576\n"), 0o644))

	collector := &systemdCollector{logger: slog.Default(), cgroupRoot: root}
	unit := &SystemdUnit{Name: "nginx.service", Active: "active"}
	applySystemctlProperties(unit, map[string]string{"ActiveEnterTimestampMonotonic": "3600000000"}, 7_200)
	collector.readCgroupUsage(unit)

	require.Equal(t, uint64(3_600), unit.UptimeSeconds)
	require.Greater(t, unit.CPUPercent, 0.0)
}

func TestParseSystemctlProperties(t *testing.T) {
	output := "Id=nginx.service\nMainPID=123\nUser=root\nActiveEnterTimestampMonotonic=3600000000\n\nId=api.service\nMainPID=456\nUser=deploy\nActiveEnterTimestampMonotonic=7200000000\n"

	properties := parseSystemctlProperties(output)
	require.Equal(t, "123", properties["nginx.service"]["MainPID"])
	require.Equal(t, "root", properties["nginx.service"]["User"])
	require.Equal(t, "3600000000", properties["nginx.service"]["ActiveEnterTimestampMonotonic"])
	require.Equal(t, "456", properties["api.service"]["MainPID"])
	require.Equal(t, "deploy", properties["api.service"]["User"])
}
