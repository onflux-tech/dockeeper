package routes

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	_ "github.com/onflux-tech/dockeeper/migrations"
)

const authRoutePassword = "password123"

type authRouteFixture struct {
	app   *tests.TestApp
	user  *core.Record
	token string
	mux   http.Handler
}

func newAuthRouteFixture(t *testing.T) *authRouteFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	user := core.NewRecord(mustCollection(t, app, constants.CollDkUsers))
	user.SetEmail("auth-route@example.com")
	user.SetPassword(authRoutePassword)
	user.Set("enabled", true)
	require.NoError(t, app.Save(user))

	token, err := user.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	router, err := apis.NewRouter(app)
	require.NoError(t, err)
	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterAuthRoutes(e, middleware.NewRateLimiter(100, time.Minute), store.NewRBACStore(app))
		return e.Next()
	})
	require.NoError(t, err)
	mux, err := router.BuildMux()
	require.NoError(t, err)

	return &authRouteFixture{app: app, user: user, token: token, mux: mux}
}

func (f *authRouteFixture) join(t *testing.T, user *core.Record, groupName string) *core.Record {
	t.Helper()

	group, err := f.app.FindFirstRecordByFilter(
		constants.CollGroups,
		"name = {:name}",
		map[string]any{"name": groupName},
	)
	if err != nil {
		group = core.NewRecord(mustCollection(t, f.app, constants.CollGroups))
		group.Set("name", groupName)
		group.Set("description", "private description of "+groupName)
		group.Set("is_preset", false)
		group.Set("capabilities", []string{"servers.view"})
		require.NoError(t, f.app.Save(group))
	}

	member := core.NewRecord(mustCollection(t, f.app, constants.CollGroupMembers))
	member.Set("group", group.Id)
	member.Set("user", user.Id)
	require.NoError(t, f.app.Save(member))
	return group
}

func (f *authRouteFixture) do(method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", token)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	f.mux.ServeHTTP(rec, req)
	return rec
}

func (f *authRouteFixture) login(email, password string) *httptest.ResponseRecorder {
	body := `{"email":"` + email + `","password":"` + password + `"}`
	return f.do(http.MethodPost, "/api/dk/auth/login", "", body)
}

type authGroupsPayload struct {
	Groups []string `json:"groups"`
	Admin  struct {
		Groups []string `json:"groups"`
	} `json:"admin"`
}

func decodeAuthGroups(t *testing.T, rec *httptest.ResponseRecorder) authGroupsPayload {
	t.Helper()

	var payload authGroupsPayload
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &payload))
	return payload
}

func TestAuthMeReturnsAnEmptyGroupListForAUserWithoutGroups(t *testing.T) {
	f := newAuthRouteFixture(t)

	rec := f.do(http.MethodGet, "/api/dk/auth/me", f.token, "")

	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), `"groups":[]`)
	require.Empty(t, decodeAuthGroups(t, rec).Groups)
}

func TestAuthMeReturnsTheGroupNamesSortedAndNothingElse(t *testing.T) {
	f := newAuthRouteFixture(t)
	custom := f.join(t, f.user, "Zeta team")
	operators := f.join(t, f.user, "Operators")

	rec := f.do(http.MethodGet, "/api/dk/auth/me", f.token, "")

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, []string{"Operators", "Zeta team"}, decodeAuthGroups(t, rec).Groups)
	require.NotContains(t, rec.Body.String(), custom.Id)
	require.NotContains(t, rec.Body.String(), operators.Id)
	require.NotContains(t, rec.Body.String(), "private description")
}

func TestAuthLoginReturnsTheGroupsInsideAdmin(t *testing.T) {
	f := newAuthRouteFixture(t)
	f.join(t, f.user, "Operators")

	rec := f.login("auth-route@example.com", authRoutePassword)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, []string{"Operators"}, decodeAuthGroups(t, rec).Admin.Groups)
	require.NotContains(t, rec.Body.String(), "private description")
}

func TestAuthLoginReturnsAnEmptyGroupListForAUserWithoutGroups(t *testing.T) {
	f := newAuthRouteFixture(t)

	rec := f.login("auth-route@example.com", authRoutePassword)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), `"groups":[]`)
}

func TestAuthLoginOfASuperuserReportsItsGroupsAndAnEmptyListWithoutOne(t *testing.T) {
	f := newAuthRouteFixture(t)
	superusers := mustCollection(t, f.app, core.CollectionNameSuperusers)

	seeded := core.NewRecord(superusers)
	seeded.SetEmail("seeded-admin@example.com")
	seeded.SetPassword(authRoutePassword)
	require.NoError(t, f.app.Save(seeded))
	f.join(t, seeded, "Administrators")

	plain := core.NewRecord(superusers)
	plain.SetEmail("plain-admin@example.com")
	plain.SetPassword(authRoutePassword)
	require.NoError(t, f.app.Save(plain))

	seededRec := f.login("seeded-admin@example.com", authRoutePassword)
	require.Equal(t, http.StatusOK, seededRec.Code)
	require.Equal(t, []string{"Administrators"}, decodeAuthGroups(t, seededRec).Admin.Groups)

	plainRec := f.login("plain-admin@example.com", authRoutePassword)
	require.Equal(t, http.StatusOK, plainRec.Code)
	require.Contains(t, plainRec.Body.String(), `"groups":[]`)
}

func TestAuthMeAndRefreshOfASeededSuperuserReportTheirGroups(t *testing.T) {
	f := newAuthRouteFixture(t)
	seeded := core.NewRecord(mustCollection(t, f.app, core.CollectionNameSuperusers))
	seeded.SetEmail("seeded-admin@example.com")
	seeded.SetPassword(authRoutePassword)
	require.NoError(t, f.app.Save(seeded))
	f.join(t, seeded, "Administrators")
	token, err := seeded.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	me := f.do(http.MethodGet, "/api/dk/auth/me", token, "")
	require.Equal(t, http.StatusOK, me.Code)
	require.Equal(t, []string{"Administrators"}, decodeAuthGroups(t, me).Groups)

	refresh := f.do(http.MethodPost, "/api/dk/auth/refresh", token, "")
	require.Equal(t, http.StatusOK, refresh.Code)
	require.Equal(t, []string{"Administrators"}, decodeAuthGroups(t, refresh).Admin.Groups)
}

func TestAuthSetupReturnsAnEmptyGroupList(t *testing.T) {
	f := newAuthRouteFixture(t)
	existing, err := f.app.FindAllRecords(core.CollectionNameSuperusers)
	require.NoError(t, err)
	require.NotEmpty(t, existing)
	for _, record := range existing[1:] {
		require.NoError(t, f.app.Delete(record))
	}
	existing[0].SetEmail(core.DefaultInstallerEmail)
	require.NoError(t, f.app.Save(existing[0]))

	rec := f.do(http.MethodPost, "/api/dk/auth/setup", "",
		`{"email":"first-admin@example.com","password":"`+authRoutePassword+`"}`)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), `"groups":[]`)
	require.Empty(t, decodeAuthGroups(t, rec).Admin.Groups)
}

func TestAuthRefreshKeepsTheGroupsInsideAdmin(t *testing.T) {
	f := newAuthRouteFixture(t)
	f.join(t, f.user, "Operators")

	rec := f.do(http.MethodPost, "/api/dk/auth/refresh", f.token, "")

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, []string{"Operators"}, decodeAuthGroups(t, rec).Admin.Groups)
}

func TestAuthResponsesDegradeToAnEmptyGroupListWhenMembershipsCannotBeRead(t *testing.T) {
	f := newAuthRouteFixture(t)
	require.NoError(t, f.app.Delete(mustCollection(t, f.app, constants.CollGroupMembers)))

	me := f.do(http.MethodGet, "/api/dk/auth/me", f.token, "")
	require.Equal(t, http.StatusOK, me.Code)
	require.Contains(t, me.Body.String(), `"groups":[]`)

	login := f.login("auth-route@example.com", authRoutePassword)
	require.Equal(t, http.StatusOK, login.Code)
	require.Contains(t, login.Body.String(), `"groups":[]`)

	refresh := f.do(http.MethodPost, "/api/dk/auth/refresh", f.token, "")
	require.Equal(t, http.StatusOK, refresh.Code)
	require.Contains(t, refresh.Body.String(), `"groups":[]`)
}
