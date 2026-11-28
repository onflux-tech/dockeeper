package main

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/agent"
)

func TestRunLoopWaitsForContextAfterDeletedServer(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	started := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- runLoop(ctx, func(context.Context) error {
			close(started)
			return fmt.Errorf("enrollment: %w", agent.ErrServerDeleted)
		})
	}()
	<-started

	select {
	case err := <-done:
		t.Fatalf("runLoop returned before context cancellation: %v", err)
	case <-time.After(50 * time.Millisecond):
	}

	cancel()
	require.NoError(t, <-done)
}

func TestRunLoopRetriesAfterReEnrollmentNeeded(t *testing.T) {
	calls := 0
	err := runLoop(context.Background(), func(context.Context) error {
		calls++
		if calls == 1 {
			return fmt.Errorf("auth: %w", agent.ErrReEnrollmentNeeded)
		}
		return nil
	})
	require.NoError(t, err)
	require.Equal(t, 2, calls)
}

func TestRunLoopReturnsOtherErrors(t *testing.T) {
	boom := errors.New("boom")
	err := runLoop(context.Background(), func(context.Context) error { return boom })
	require.ErrorIs(t, err, boom)
}
