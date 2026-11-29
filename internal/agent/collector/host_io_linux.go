//go:build linux

package collector

import (
	"os"
	"path/filepath"
	"strconv"
)

func readProcessDiskIO(pid uint32) (ProcessDiskIO, error) {
	data, err := os.ReadFile(filepath.Join("/proc", strconv.FormatUint(uint64(pid), 10), "io"))
	if err != nil {
		return ProcessDiskIO{}, err
	}
	return parseProcIO(data), nil
}
