package events

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"regexp"
	"sort"
	"strconv"
	"testing"

	"github.com/stretchr/testify/require"
)

var uiEventTypePattern = regexp.MustCompile(`value:\s*"([^"]+)"`)

func TestEventTypesParity(t *testing.T) {
	backend := backendEventTypes(t)
	ui := uiEventTypes(t)

	requireUniqueEventTypes(t, "backend", backend)
	requireUniqueEventTypes(t, "ui", ui)

	sort.Strings(backend)
	sort.Strings(ui)

	require.Equal(t, backend, ui, "ui event types must match internal/manager/events/types.go")
}

func backendEventTypes(t *testing.T) []string {
	t.Helper()

	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "types.go", nil, 0)
	require.NoError(t, err)

	var values []string
	ast.Inspect(file, func(node ast.Node) bool {
		spec, ok := node.(*ast.ValueSpec)
		if !ok {
			return true
		}
		ident, ok := spec.Type.(*ast.Ident)
		if !ok || ident.Name != "EventType" {
			return true
		}
		for _, value := range spec.Values {
			lit, ok := value.(*ast.BasicLit)
			if !ok || lit.Kind != token.STRING {
				continue
			}
			unquoted, err := strconv.Unquote(lit.Value)
			require.NoError(t, err)
			values = append(values, unquoted)
		}
		return true
	})

	return values
}

func uiEventTypes(t *testing.T) []string {
	t.Helper()

	source, err := os.ReadFile("../../../web/src/components/alerts/event-types.ts")
	require.NoError(t, err)

	matches := uiEventTypePattern.FindAllStringSubmatch(string(source), -1)
	values := make([]string, 0, len(matches))
	for _, match := range matches {
		values = append(values, match[1])
	}

	return values
}

func requireUniqueEventTypes(t *testing.T, side string, values []string) {
	t.Helper()

	counts := make(map[string]int, len(values))
	for _, value := range values {
		counts[value]++
	}
	for value, count := range counts {
		require.Equal(t, 1, count, "duplicate %s event type %q", side, value)
	}
}
