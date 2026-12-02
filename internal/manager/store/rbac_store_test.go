package store

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

type rbacGroupFixture struct {
	app     *tests.TestApp
	groups  *core.Collection
	members *core.Collection
}

func newRBACGroupFixture(t *testing.T) *rbacGroupFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	groups := core.NewBaseCollection(constants.CollGroups)
	groups.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "description"},
		&core.JSONField{Name: "capabilities"},
	)
	require.NoError(t, app.Save(groups))

	members := core.NewBaseCollection(constants.CollGroupMembers)
	members.Fields.Add(
		&core.TextField{Name: "group"},
		&core.TextField{Name: "user"},
	)
	require.NoError(t, app.Save(members))

	return &rbacGroupFixture{app: app, groups: groups, members: members}
}

func (f *rbacGroupFixture) addGroup(t *testing.T, name string) *core.Record {
	t.Helper()

	group := core.NewRecord(f.groups)
	group.Set("name", name)
	group.Set("description", "internal description")
	group.Set("capabilities", []string{"servers.view"})
	require.NoError(t, f.app.Save(group))
	return group
}

func (f *rbacGroupFixture) addMember(t *testing.T, groupID, userID string) {
	t.Helper()

	member := core.NewRecord(f.members)
	member.Set("group", groupID)
	member.Set("user", userID)
	require.NoError(t, f.app.Save(member))
}

func TestGetUserGroupNamesWithoutGroupsReturnsEmptySlice(t *testing.T) {
	f := newRBACGroupFixture(t)
	f.addMember(t, f.addGroup(t, "Operators").Id, "someone-else")

	names, err := NewRBACStore(f.app).GetUserGroupNames("user1")

	require.NoError(t, err)
	require.NotNil(t, names)
	require.Empty(t, names)
}

func TestGetUserGroupNamesReturnsTheGroupName(t *testing.T) {
	f := newRBACGroupFixture(t)
	f.addMember(t, f.addGroup(t, "Operators").Id, "user1")

	names, err := NewRBACStore(f.app).GetUserGroupNames("user1")

	require.NoError(t, err)
	require.Equal(t, []string{"Operators"}, names)
}

func TestGetUserGroupNamesSortsSeveralGroupsByName(t *testing.T) {
	f := newRBACGroupFixture(t)
	f.addMember(t, f.addGroup(t, "Viewers").Id, "user1")
	f.addMember(t, f.addGroup(t, "Administrators").Id, "user1")
	f.addMember(t, f.addGroup(t, "Operators").Id, "user1")

	names, err := NewRBACStore(f.app).GetUserGroupNames("user1")

	require.NoError(t, err)
	require.Equal(t, []string{"Administrators", "Operators", "Viewers"}, names)
}

func TestGetUserGroupNamesSortsIgnoringCase(t *testing.T) {
	f := newRBACGroupFixture(t)
	f.addMember(t, f.addGroup(t, "Zeta").Id, "user1")
	f.addMember(t, f.addGroup(t, "ops").Id, "user1")
	f.addMember(t, f.addGroup(t, "Alpha").Id, "user1")

	names, err := NewRBACStore(f.app).GetUserGroupNames("user1")

	require.NoError(t, err)
	require.Equal(t, []string{"Alpha", "ops", "Zeta"}, names)
}

func TestGetUserGroupNamesSkipsAMembershipWhoseGroupWasRemoved(t *testing.T) {
	f := newRBACGroupFixture(t)
	f.addMember(t, f.addGroup(t, "Operators").Id, "user1")
	f.addMember(t, "removedgroup00001", "user1")

	names, err := NewRBACStore(f.app).GetUserGroupNames("user1")

	require.NoError(t, err)
	require.Equal(t, []string{"Operators"}, names)
}

func TestGetUserGroupNamesFailsWhenTheMembershipsCannotBeRead(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	names, err := NewRBACStore(app).GetUserGroupNames("user1")

	require.Error(t, err)
	require.Nil(t, names)
}
