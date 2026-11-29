//go:build !linux

package collector

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReadProcessDiskIOUnsupported(t *testing.T) {
	counters, err := readProcessDiskIO(1)
	require.ErrorIs(t, err, errors.ErrUnsupported)
	require.Zero(t, counters.ReadBytes)
	require.Zero(t, counters.WriteBytes)
}

func TestProcfsReadProcessDiskIOEmpty(t *testing.T) {
	counters := (&procfsCollector{}).ReadProcessDiskIO(context.Background(), []uint32{1, 2})
	require.Empty(t, counters)
}
