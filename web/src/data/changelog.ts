import type { ChangelogEntry } from "@/types/docs";

export const changelog: ChangelogEntry[] = [
	{
		version: "Unreleased",
		date: "2026-12-03",
		title: "Next release",
		summary: "Work in progress.",
		changes: [
			{
				type: "feat",
				area: "web",
				description:
					"Redesigned the Storage tab with disk and disk I/O strip, a volumes table with backup status, inspect, add backup and retry, and an images panel with prune, pull and a step by step cleanup review that keeps running when closed.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Redesigned the Processes tab with filter, segments, sort, host memory share, restart and open app actions, and a by process name breakdown.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Redesigned the fleet Images page with search, in use and unused filters, sortable columns, bulk removal with progress, prune and pull on several servers, and offline, partial and pull error states.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"The Network and proxy tab now lists Docker networks, with create, connect, disconnect and remove, and the listening ports of containers and host apps.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Image pulls and prunes keep running in the background with a toast that brings the progress back, and prune always asks first.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Server detail reads containers, host apps, processes and disk through permission checked routes, so dashboard users without superuser access see them.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Dashboard users without superuser access now see server metrics, containers, host apps and backups, limited by their group capabilities.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Failed image, volume and network commands now return an error instead of reporting success, in use images are refused, creating an existing volume name is refused, and closing the page no longer cancels a running command.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Volume removal previews now find backup policies and records, and cleanup runs only after Docker confirms the removal. Kept backup records stay restorable after their policy is deleted.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Connecting or disconnecting a network now updates the container right away and intermediate image layers are no longer listed. Update the agent on each server to get them.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added the Network and proxy tab on server detail with a connectivity strip (internet, DNS and gateway sparklines, HTTP and TCP check ratio) and a proxy routes panel with instance chips, filter, route status, health check summary, an Add check shortcut and a route detail dialog.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Traefik routes read from the API now report their upstreams and middlewares, and a malformed upstream URL no longer carries its credentials to the manager. Update the agent on each server to get them.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"The Network and proxy tab no longer says no proxy was detected on servers that do report proxy routes.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"The health check form lists the containers of the chosen server, so the Container field no longer comes up empty on large fleets.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Proxy instances now report whether their app is running, health checks keep the last successful latency and status code, and the connectivity samples are readable by dashboard users. Without superuser access the Network and proxy tab shows routes and connectivity, but not resolved upstream names or health check shortcuts.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Rebuilt the sign in, first run and access denied screens to the redesign, with a show password toggle, clearer error messages, the manager version and API docs link in the footer, and an access denied page that names the missing capability, your group and the link you opened, with a button to copy an access request. The sidebar now shows your group name and the auth endpoints return it.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Rebuilt the remove container dialog to the redesign layout so long volume names no longer overflow the modal, with the server name, a per-container list on bulk removal and an impact table.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Long image names, such as digest pinned references, no longer widen the container and top workload tables and push the row actions out of view, and the image updates, update history and confirmation dialogs keep them inside the box.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added StackSheet inspector (Services, Compose file editor with Save and up, Logs with 1-container LogViewer and MultiLogViewer service chips, Output stream), per-stack import results (#34), explicit Down confirmation (#32), and ComposeCreatePage file upload and validation checklist.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added the Server A Containers tab and fleet Containers view with stack grouping, ContainerSheet inspector (Logs with Since, multi-session Terminal, Info, Metrics, Environment with Paste .env, Resources), ImageUpdatesDialogs, bulk tagging, batch job cancel, and aggregated multi-container delete impact.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added the full host apps view on server detail and fleet Apps, with health status badges, 48-slot app metrics, log path copy, processes, backup runs, and the app restore confirmation dialog.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Applied the redesign tokens and Geist fonts, aligned buttons, badges and tabs with the design system, and updated dialogs, menus, toasts and skeletons.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added a shared query state component with loading skeletons, empty states and retryable errors for the redesign pages.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Rebuilt the shell with a collapsible sidebar, breadcrumb header and a scoped command palette, and moved networks, volumes, compose and proxies to server routes with legacy redirects.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Added a container summary route so the overview can count containers for readers without opening the containers collection to dk_users.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Rebuilt the overview with derived attention, servers, activity and up-next panels, a first-run checklist and explicit loading, partial, stale and offline states.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Rebuilt Servers with the six fleet tabs, search, tag pills, sort, the responsive table, and explicit loading, empty, error, no-match, partial and offline states.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Replaced the Add server wizard with a sheet offering Name it first and Quick install, with masked commands, polling by server id and a route that closes back to the list.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Rebuilt the server delete dialog with the curated cascade impact, the exact-name confirmation, the systemd and Docker uninstall commands and the enrollment rejection copy.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Redacted the per-server enrollment token from the server list and added a host app summary route for capability-gated fleet counts.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Counted every collection in the server cascade preview, including host apps, proxies, health checks and host app backups and alerts, and deleted host app alert rules and notification logs explicitly.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Rebuilt the server detail page with a server switcher and pins, resource and server action menus, overview charts, workloads, attention and schedule panels, and tab states.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added agent update confirmation with source and target versions, live byte progress and failure feedback, plus fleet agent version updates in Settings.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Reported the agent binary total size on the agent update progress event stream.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Disabled container table actions with an offline tooltip when the host is disconnected and aligned PageHeader search spacing with the prototype.",
			},
		],
	},
	{
		version: "0.10.0",
		date: "2026-11-29",
		title: "Host apps, proxies and fleet operations",
		summary:
			"Host-only mode, host apps, proxies, registry credentials, safer image and agent updates, and global search since v0.9.0.",
		changes: [
			{
				type: "feat",
				area: "manager",
				description:
					"Included host applications and proxy routes in the global search, gated by host.apps.view and proxies.view, and limited every group to one server with ?server=<id>.",
			},
			{
				type: "fix",
				area: "manager",
				description: "Fixed the proxy route list search, which returned a 500 for any query.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Updated a server's orchestrator when its agent reconnects with Docker available, so a host-only server starts using Docker without a new enrollment.",
			},
			{
				type: "feat",
				area: "agent",
				description:
					"Reported the agent version and whether it runs in Docker when connecting, so the manager can tell that an update inside a container is reverted on recreate.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Chose the agent update binary between the manager's embedded copy and the latest release by version, and exposed the source, the current and target versions, availability and agent runtime in the update plan.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Ran the volume backup before an image update when backup_before_update is set, and aborted the update when the backup fails or cannot be confirmed.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Recorded the old and new image digest and whether an update was manual or automatic in the update history.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Sent the stored registry credentials on every image pull, including Images › Pull and the auto-pull when creating a container, and reloaded the cache when a credential is saved or removed. An agent older than this release ignores the credentials on pull.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Normalized docker.io to registry-1.docker.io, so a credential saved for docker.io applies to user/repo images.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Dispatched container create to the agent by server id and allowed the auto-pull enough time to finish.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Created nfs and tmpfs volumes with the local Docker driver and the type, o and device options instead of passing a driver that does not exist, and returned a clear error for a missing or invalid option.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Refused to remove a volume that containers still mount, naming the containers in the error instead of relying on Docker's force flag.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Reported the disk usage size of local volumes in the volume list, refreshed every five minutes so discovery is not delayed.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Checked nginx and HAProxy upstreams over TCP, so a route with a down upstream reports degraded, an unverifiable upstream reports unknown, and the instance reflects the worst verified route instead of always showing healthy.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Filled host app disk read and write counters from /proc/<pid>/io on Linux so they no longer report zero.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Reported systemd unit uptime only while the unit is active, instead of showing stale uptime for a stopped unit.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Made auto-restart a container-only health check option, so a host app check with a legacy flag is ignored without an unsupported-feature warning.",
			},
			{
				type: "fix",
				area: "web",
				description: "Hid the Auto-restart badge for host app checks in the health checks list.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Marked a health check as unknown when its server has no agent channel, so an offline server no longer counts as unhealthy, logs a failure, raises an alert, or triggers an auto-restart.",
			},
			{
				type: "fix",
				area: "compose",
				description:
					"Stopped importing a compose file from overwriting managed stacks or replacing their saved YAML, and returned the result for each stack so one failure no longer hides the others.",
			},
			{
				type: "fix",
				area: "compose",
				description:
					"Ran Compose Up and Pull from the YAML saved in the Dockeeper, written to a per-stack file on the agent, instead of the file present on the host.",
			},
			{
				type: "fix",
				area: "compose",
				description:
					"Reported a compose stream error as a failed exit code instead of a silent success.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Moved the tag routes from containers.view/containers.manage to tags.view/tags.manage. API keys and custom groups that only have the container capabilities must add tags.view/tags.manage to keep using tags.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Told when a tag is already applied instead of showing No tags found, and documented the tag route capabilities in the API reference.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Listed every event type the manager emits in the alert rule dialog, dropped the never-emitted container.oom_killed, and aligned the blackout window types with server_ids, recurrence_rule and duration_minutes.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Granted the missing RBAC capabilities to the Administrators, Operators and Viewers presets, added networks.view and volumes.view, and let dk_users read the networks and volumes collections while writes stay manage-gated. Volume inspect now requires volumes.view, so API keys and custom groups with only containers.view must add it.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Gated the Networks and Volumes pages and navigation by the new read capabilities and listed them in the capability selector.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Rejected re-enrollment of a deleted server with the legacy global token; a per-server token still reinstalls the host and clears the deletion marker.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Stopped the agent with a clear reason when the manager no longer has the server, instead of clearing the enrollment and recreating the server.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Explained how to uninstall the systemd or Docker agent in the server delete dialog.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Scoped volume backup S3 keys to the server and backup record so two servers with the same volume no longer overwrite each other's backups.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Record scheduled backups that fail before the upload, publish backup.failed, and persist the last backup and restore progress on the record.",
			},
			{
				type: "feat",
				area: "agent",
				description:
					"Kept the agent online on hosts without Docker, reporting systemd units, PM2 apps, processes and listening ports every 15 seconds.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Persisted the host inventory and per-app metrics, pruning rows that disappear from the latest report.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added a read-only Host tab for host-only servers with live applications, top processes and system metrics.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added a global Applications page with server, source, status and search filters.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Fixed the dashboard container count to include every reported container instead of only the first page.",
			},
			{
				type: "fix",
				area: "web",
				description:
					"Show the agent update button only when the latest release is newer than the version reported by the server.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Let each server's disk chart switch between all disks summed and a single mountpoint, remembering the choice per server.",
			},
			{
				type: "feat",
				area: "agent",
				description:
					"Start, stop and restart systemd units and PM2 apps from the manager, running PM2 with the owning user's credentials.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Added host app actions with RBAC (host.apps.manage), an in-flight lock, audit entries and optimistic status updates.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Generalized health checks to host applications with HTTP, TCP and process checks, and applied success thresholds to container checks as well.",
			},
			{
				type: "feat",
				area: "agent",
				description:
					"Probed internet, DNS and gateway every minute and reported connectivity state with latency history.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Stored connectivity history, flagged degraded servers, and allowed alerts on host app metrics and connectivity probes.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Enabled host app actions from the Host tab and Applications page, added connectivity and health cards, host app health checks and a per-server view scope.",
			},
			{
				type: "feat",
				area: "agent",
				description:
					"Backed up absolute paths of systemd units and PM2 apps with a manifest, exclusions and size limits, restoring with a safety archive, stop/start and rollback.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Let backup policies target a volume or a host app, required a typed RESTORE confirmation for app restores and published backup completed, failed and restored events.",
			},
			{
				type: "feat",
				area: "agent",
				description:
					"Collected nginx, Caddy, HAProxy, Envoy and Traefik instances and routes every minute without requiring Docker.",
			},
			{
				type: "feat",
				area: "manager",
				description:
					"Stored proxy instances and routes per server and exposed a read-only Proxies API guarded by proxies.view.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added the Proxies page, replaced the Traefik menu item and redirected /traefik to /proxies.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Added volume or host app targets to backup policies, typed app restore confirmation and a backups card on the Host tab.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Reported the digest of the running image so the manager can detect real image updates without recreating containers that are already current.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Compared the running image digest with the registry before flagging or auto-updating a container, so the update badge clears after an update and up-to-date containers are left alone.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Reused the old container's anonymous volumes when recreating it to change environment variables, so services with an image volume keep their data.",
			},
		],
	},
	{
		version: "0.9.0",
		date: "2026-11-21",
		title: "Agent performance and review harness",
		summary: "Agent performance, review harness and quality fixes since v0.8.0.",
		changes: [
			{
				type: "perf",
				area: "agent",
				description:
					"Stopped measuring Docker when the manager is unreachable, with exponential backoff before retrying.",
			},
			{
				type: "perf",
				area: "agent",
				description:
					"Detected Traefik from container summaries and inspected only the Traefik container.",
			},
			{
				type: "perf",
				area: "agent",
				description:
					"Refreshed container discovery from Docker events, with a full sync every 10 minutes as a safety net.",
			},
			{
				type: "perf",
				area: "agent",
				description:
					"Collected container stats with one-shot requests and up to eight concurrent calls, keeping the CPU delta in the agent.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Logged one warning when the command channel drops and another when it reconnects, moving repeated retries to debug.",
			},
			{
				type: "feat",
				area: "infra",
				description:
					"Added an adversarial review refuter and a shared read-only shell guard for Claude Code and OpenCode.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Removed pruned images from the store immediately so the listing refreshes after a prune.",
			},
			{
				type: "fix",
				area: "web",
				description: "Fixed container column sorting on the server detail page.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Reused existing server records on re-enrollment so agents no longer appear twice after rejoining.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Raised text field limits so long compose YAML keeps saving after the PocketBase upgrade.",
			},
			{
				type: "fix",
				area: "infra",
				description:
					"Updated Go and npm dependencies to patched versions, clearing the open Dependabot alerts.",
			},
			{
				type: "fix",
				area: "manager",
				description:
					"Removed images, networks and volumes that disappear from the host so stale records no longer linger.",
			},
			{
				type: "fix",
				area: "agent",
				description:
					"Fixed discovery so containers and images are resent after a failed report instead of staying stale.",
			},
			{
				type: "fix",
				area: "web",
				description: "Fixed the dashboard tests and the frontend lint/format issues.",
			},
			{
				type: "refactor",
				area: "infra",
				description: "Added a CI quality gate and a pre-push hook with lint, format and tests.",
			},
			{
				type: "feat",
				area: "infra",
				description:
					"Added a single agent harness source with sync/check for Claude Code and OpenCode.",
			},
			{
				type: "docs",
				area: "infra",
				description:
					"Added architecture, gotchas, migrations, review, release and e2e documentation.",
			},
			{
				type: "docs",
				area: "infra",
				description:
					"Published a bilingual README with configuration, security and network requirements, under the MIT license.",
			},
			{
				type: "feat",
				area: "web",
				description:
					"Replaced the raster logo with the vector Hull D mark, favicon and README banner.",
			},
		],
	},
	{
		version: "0.8.0",
		date: "2026-04-06",
		title: "Security patch",
		summary: "Dependency vulnerabilities patched.",
		changes: [
			{
				type: "fix",
				area: "infra",
				description: "Patched 11 dependency vulnerabilities reported by Dependabot.",
			},
		],
	},
];

export const latestRelease = changelog.find((entry) => entry.version !== "Unreleased");

export function sortChangelog(entries: ChangelogEntry[]): ChangelogEntry[] {
	return [...entries].sort((a, b) => {
		if (a.version === "Unreleased") return -1;
		if (b.version === "Unreleased") return 1;
		return b.version.localeCompare(a.version, undefined, { numeric: true });
	});
}
