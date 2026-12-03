package services

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestDiskRatesPerMinute(t *testing.T) {
	base := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)
	at := func(seconds int) time.Time { return base.Add(time.Duration(seconds) * time.Second) }

	rates := DiskRates([]DiskSample{
		{At: at(0), ReadBytes: 999999, WriteBytes: 999999},
		{At: at(10), ReadBytes: 100, WriteBytes: 10},
		{At: at(20), ReadBytes: 300, WriteBytes: 30},
		{At: at(70), ReadBytes: 500, WriteBytes: 50},
		{At: at(300), ReadBytes: 7000, WriteBytes: 7000},
		{At: at(310), ReadBytes: 40, WriteBytes: 20},
	})

	require.Equal(t, []DiskRate{
		{At: "2026-12-02T10:00:00Z", ReadBytesPerSec: 20, WriteBytesPerSec: 2},
		{At: "2026-12-02T10:01:00Z", ReadBytesPerSec: 10, WriteBytesPerSec: 1},
		{At: "2026-12-02T10:05:00Z", ReadBytesPerSec: 4, WriteBytesPerSec: 2},
	}, rates)
}

func TestDiskRatesWithoutIntervals(t *testing.T) {
	require.Equal(t, []DiskRate{}, DiskRates(nil))
	require.Equal(t, []DiskRate{}, DiskRates([]DiskSample{{At: time.Now(), ReadBytes: 1}}))
}
