//go:build !linux

package collector

import "errors"

func readProcessDiskIO(uint32) (ProcessDiskIO, error) {
	return ProcessDiskIO{}, errors.ErrUnsupported
}
