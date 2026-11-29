//go:build linux

package collector

import (
	"context"
	"os"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReadProcessDiskIOSelf(t *testing.T) {
	_, err := readProcessDiskIO(uint32(os.Getpid()))
	require.NoError(t, err)
}

func TestProcfsReadProcessDiskIOSkipsMissing(t *testing.T) {
	self := uint32(os.Getpid())
	counters := (&procfsCollector{}).ReadProcessDiskIO(context.Background(), []uint32{self, 0})
	require.Contains(t, counters, self)
	require.NotContains(t, counters, uint32(0))
}
