package collector

import (
	"context"
	"strconv"
	"strings"
)

type ProcessDiskIO struct {
	ReadBytes  uint64
	WriteBytes uint64
}

func (*procfsCollector) ReadProcessDiskIO(ctx context.Context, pids []uint32) map[uint32]ProcessDiskIO {
	ioByPID := make(map[uint32]ProcessDiskIO, len(pids))
	for _, pid := range pids {
		if ctx.Err() != nil {
			break
		}
		counters, err := readProcessDiskIO(pid)
		if err != nil {
			continue
		}
		ioByPID[pid] = counters
	}
	return ioByPID
}

func parseProcIO(data []byte) ProcessDiskIO {
	var counters ProcessDiskIO
	for _, line := range strings.Split(string(data), "\n") {
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		parsed, err := strconv.ParseUint(strings.TrimSpace(value), 10, 64)
		if err != nil {
			continue
		}
		switch key {
		case "read_bytes":
			counters.ReadBytes = parsed
		case "write_bytes":
			counters.WriteBytes = parsed
		}
	}
	return counters
}
