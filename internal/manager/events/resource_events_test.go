package events

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestResourceEventSeverityAndResolution(t *testing.T) {
	require.Equal(t, SeverityInfo, SeverityFor(ImagePruned))
	require.Equal(t, SeverityInfo, SeverityFor(VolumeRemoved))
	require.Equal(t, SeverityWarning, SeverityFor(ImagePruneFailed))
	require.Equal(t, SeverityWarning, SeverityFor(VolumeRemoveFailed))

	require.True(t, isResolutionEvent(string(ImagePruneFailed), Event{Type: ImagePruned}))
	require.True(t, isResolutionEvent(string(VolumeRemoveFailed), Event{Type: VolumeRemoved}))
	require.False(t, isResolutionEvent(string(ImagePruneFailed), Event{Type: VolumeRemoved}))
}
