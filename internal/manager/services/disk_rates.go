package services

import "time"

const diskRateMaxGap = time.Minute

type DiskSample struct {
	At         time.Time
	ReadBytes  float64
	WriteBytes float64
}

type DiskRate struct {
	At               string  `json:"at"`
	ReadBytesPerSec  float64 `json:"read_bytes_per_sec"`
	WriteBytesPerSec float64 `json:"write_bytes_per_sec"`
}

func DiskRates(samples []DiskSample) []DiskRate {
	rates := []DiskRate{}
	var minute time.Time
	var read, write, seconds float64

	flush := func() {
		if seconds > 0 {
			rates = append(rates, DiskRate{
				At:               minute.UTC().Format(time.RFC3339),
				ReadBytesPerSec:  read / seconds,
				WriteBytesPerSec: write / seconds,
			})
		}
		read, write, seconds = 0, 0, 0
	}

	for i := 1; i < len(samples); i++ {
		interval := samples[i].At.Sub(samples[i-1].At)
		if interval <= 0 || interval > diskRateMaxGap {
			continue
		}
		if bucket := samples[i].At.Truncate(time.Minute); !bucket.Equal(minute) {
			flush()
			minute = bucket
		}
		read += samples[i].ReadBytes
		write += samples[i].WriteBytes
		seconds += interval.Seconds()
	}
	flush()
	return rates
}
