import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCollection } from "@/hooks/use-collection";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers } from "@/hooks/use-servers";
import {
	useCreateHealthCheck,
	useUpdateHealthCheck,
	type CreateHealthCheckInput,
} from "@/hooks/use-health-checks";
import { eqFilter } from "@/lib/pocketbase-filters";
import type { HealthCheckRecord } from "@/types/pocketbase";

export interface HealthCheckDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	check?: HealthCheckRecord;
	serverID?: string;
	initialTargetType?: "container" | "host_app";
	initialContainer?: string;
	initialAppSource?: "systemd" | "pm2" | "process";
	initialAppName?: string;
	initialPort?: number;
	initialName?: string;
	returnFocusTo?: () => HTMLElement | null;
}

export function HealthCheckDialog({
	open,
	onOpenChange,
	check,
	serverID,
	initialTargetType,
	initialContainer,
	initialAppSource,
	initialAppName,
	initialPort,
	initialName,
	returnFocusTo,
}: HealthCheckDialogProps) {
	const canViewServers = useHasCapability("servers.view");
	const canViewContainers = useHasCapability("containers.view");
	const canViewHostApps = useHasCapability("host.apps.view");
	const { data: servers } = useServers(open && canViewServers);
	const createMut = useCreateHealthCheck();
	const updateMut = useUpdateHealthCheck();

	const isEdit = !!check;

	const [name, setName] = useState(check?.name ?? initialName ?? "");
	const [server, setServer] = useState(check?.server ?? serverID ?? "");
	const [targetType, setTargetType] = useState<"container" | "host_app">(
		check?.target_type ?? initialTargetType ?? "container",
	);
	const [container, setContainer] = useState(check?.container ?? initialContainer ?? "");
	const [appSource, setAppSource] = useState<"systemd" | "pm2" | "process">(
		check?.app_source ?? initialAppSource ?? "systemd",
	);
	const [appName, setAppName] = useState(check?.app_name ?? initialAppName ?? "");
	const [checkType, setCheckType] = useState<"http" | "tcp" | "process">(
		check?.check_type ?? "http",
	);
	const [host, setHost] = useState(check?.host ?? "127.0.0.1");
	const [scheme, setScheme] = useState(check?.scheme ?? "http");
	const [method, setMethod] = useState(check?.method ?? "GET");
	const [port, setPort] = useState(
		check?.port?.toString() ?? (initialPort ? String(initialPort) : "80"),
	);
	const [urlPath, setUrlPath] = useState(check?.url_path ?? "/");
	const [expectedStatus, setExpectedStatus] = useState(check?.expected_status?.toString() ?? "200");
	const [expectedBody, setExpectedBody] = useState(check?.expected_body ?? "");
	const [tlsSkipVerify, setTlsSkipVerify] = useState(check?.tls_skip_verify ?? false);
	const [interval, setInterval] = useState(check?.interval_seconds?.toString() ?? "30");
	const [timeout, setTimeout] = useState(check?.timeout_seconds?.toString() ?? "5");
	const [failureThreshold, setFailureThreshold] = useState(
		check?.failure_threshold?.toString() ?? "3",
	);
	const [successThreshold, setSuccessThreshold] = useState(
		check?.success_threshold?.toString() ?? "1",
	);
	const [autoRestart, setAutoRestart] = useState(check?.auto_restart ?? false);
	const [maxRestarts, setMaxRestarts] = useState(check?.max_restarts?.toString() ?? "3");
	const [restartWindow, setRestartWindow] = useState(
		check?.restart_window_minutes?.toString() ?? "60",
	);
	const [enabled, setEnabled] = useState(check?.enabled ?? true);

	const { data: containers } = useCollection("containers", {
		perPage: 500,
		filter: eqFilter("server", server),
		enabled: open && canViewContainers,
	});

	const { data: hostApps } = useCollection("host_apps", {
		perPage: 200,
		filter: eqFilter("server", server),
		enabled: open && targetType === "host_app" && !!server && canViewHostApps,
	});

	const isHostApp = targetType === "host_app";
	const isProcess = isHostApp && checkType === "process";

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();

		const common = {
			name,
			url_path: urlPath,
			port: Number(port) || 0,
			expected_status: Number(expectedStatus),
			interval_seconds: Number(interval),
			timeout_seconds: Number(timeout),
			failure_threshold: Number(failureThreshold),
			success_threshold: Number(successThreshold),
			auto_restart: isHostApp ? false : autoRestart,
			max_restarts: Number(maxRestarts),
			restart_window_minutes: Number(restartWindow),
			enabled,
		};

		const hostFields = {
			target_type: "host_app" as const,
			app_source: appSource,
			app_name: appName,
			check_type: checkType,
			host,
			scheme,
			method,
			expected_body: expectedBody,
			tls_skip_verify: tlsSkipVerify,
		};

		if (isEdit) {
			updateMut.mutate(
				{
					id: check.id,
					fields: isHostApp ? { ...common, ...hostFields } : common,
				},
				{ onSuccess: () => onOpenChange(false) },
			);
			return;
		}

		const input: CreateHealthCheckInput = isHostApp
			? { ...common, server, ...hostFields }
			: { ...common, server, container, target_type: "container", check_type: "http" };
		createMut.mutate(input, { onSuccess: () => onOpenChange(false) });
	};

	const isPending = createMut.isPending || updateMut.isPending;
	const filteredContainers = containers?.items?.filter((c) => !server || c.server === server);
	const filteredApps = hostApps?.items?.filter((app) => !appSource || app.source === appSource);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="sm:max-w-lg max-h-[85vh] overflow-y-auto"
				onCloseAutoFocus={(event) => {
					const target = returnFocusTo?.();
					if (!target) return;
					event.preventDefault();
					target.focus({ preventScroll: true });
				}}
			>
				<DialogHeader>
					<DialogTitle>{isEdit ? "Edit Health Check" : "New Health Check"}</DialogTitle>
				</DialogHeader>
				<form onSubmit={handleSubmit} className="space-y-4">
					<div className="space-y-2">
						<Label>Name</Label>
						<Input value={name} onChange={(e) => setName(e.target.value)} required />
					</div>

					{!isEdit && (
						<>
							<div className="grid grid-cols-2 gap-4">
								<div className="space-y-2">
									<Label>Target Type</Label>
									<Select
										value={targetType}
										onValueChange={(value) => {
											setTargetType(value as "container" | "host_app");
											setContainer("");
											setAppName("");
										}}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="container">Container</SelectItem>
											<SelectItem value="host_app">Application</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-2">
									<Label>Server</Label>
									<Select value={server} onValueChange={setServer} required>
										<SelectTrigger>
											<SelectValue placeholder="Select server..." />
										</SelectTrigger>
										<SelectContent>
											{servers?.map((s) => (
												<SelectItem key={s.id} value={s.id}>
													{s.name || s.hostname}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							</div>

							{isHostApp ? (
								<div className="grid grid-cols-2 gap-4">
									<div className="space-y-2">
										<Label>App Source</Label>
										<Select
											value={appSource}
											onValueChange={(value) => {
												setAppSource(value as "systemd" | "pm2" | "process");
												setAppName("");
											}}
										>
											<SelectTrigger>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="systemd">systemd</SelectItem>
												<SelectItem value="pm2">PM2</SelectItem>
												<SelectItem value="process">process</SelectItem>
											</SelectContent>
										</Select>
									</div>
									<div className="space-y-2">
										<Label>Application</Label>
										<Select value={appName} onValueChange={setAppName} required>
											<SelectTrigger>
												<SelectValue placeholder="Select application..." />
											</SelectTrigger>
											<SelectContent>
												{filteredApps?.map((app) => (
													<SelectItem key={app.id} value={app.name}>
														{app.name}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
								</div>
							) : (
								<div className="space-y-2">
									<Label>Container</Label>
									<Select value={container} onValueChange={setContainer} required>
										<SelectTrigger>
											<SelectValue placeholder="Select container..." />
										</SelectTrigger>
										<SelectContent>
											{filteredContainers?.map((c) => (
												<SelectItem key={c.id} value={c.id}>
													{c.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							)}
						</>
					)}

					{isHostApp && (
						<div className="space-y-2">
							<Label>Check Type</Label>
							<Select
								value={checkType}
								onValueChange={(value) => setCheckType(value as "http" | "tcp" | "process")}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="http">HTTP</SelectItem>
									<SelectItem value="tcp">TCP</SelectItem>
									<SelectItem value="process">Process</SelectItem>
								</SelectContent>
							</Select>
						</div>
					)}

					{!isProcess && (
						<div className="grid grid-cols-2 gap-4">
							<div className="space-y-2">
								<Label>Port</Label>
								<Input
									type="number"
									min={1}
									max={65535}
									value={port}
									onChange={(e) => setPort(e.target.value)}
									required
								/>
							</div>
							<div className="space-y-2">
								<Label>URL Path</Label>
								<Input
									value={urlPath}
									onChange={(e) => setUrlPath(e.target.value)}
									placeholder="/"
								/>
							</div>
						</div>
					)}

					{isHostApp && !isProcess && (
						<div className="grid grid-cols-3 gap-4">
							<div className="space-y-2">
								<Label>Host</Label>
								<Input
									value={host}
									onChange={(e) => setHost(e.target.value)}
									placeholder="127.0.0.1"
								/>
							</div>
							<div className="space-y-2">
								<Label>Scheme</Label>
								<Select
									value={scheme}
									onValueChange={(value) => setScheme(value as "http" | "https")}
								>
									<SelectTrigger>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="http">http</SelectItem>
										<SelectItem value="https">https</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-2">
								<Label>Method</Label>
								<Select value={method} onValueChange={setMethod}>
									<SelectTrigger>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="GET">GET</SelectItem>
										<SelectItem value="HEAD">HEAD</SelectItem>
										<SelectItem value="POST">POST</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
					)}

					{!isProcess && (
						<>
							<div className="grid grid-cols-3 gap-4">
								<div className="space-y-2">
									<Label>Expected Status</Label>
									<Input
										type="number"
										value={expectedStatus}
										onChange={(e) => setExpectedStatus(e.target.value)}
									/>
								</div>
								<div className="space-y-2">
									<Label>Interval (s)</Label>
									<Input
										type="number"
										min={5}
										value={interval}
										onChange={(e) => setInterval(e.target.value)}
									/>
								</div>
								<div className="space-y-2">
									<Label>Timeout (s)</Label>
									<Input
										type="number"
										min={1}
										value={timeout}
										onChange={(e) => setTimeout(e.target.value)}
									/>
								</div>
							</div>

							{isHostApp && (
								<>
									<div className="space-y-2">
										<Label>Expected Body Contains</Label>
										<Input
											value={expectedBody}
											onChange={(e) => setExpectedBody(e.target.value)}
											placeholder="Optional substring"
										/>
									</div>
									<div className="flex items-center justify-between rounded-md border p-3">
										<div>
											<p className="text-sm font-medium">Skip TLS verification</p>
											<p className="text-xs text-muted-foreground">
												Accept self-signed certificates for HTTPS checks
											</p>
										</div>
										<Switch checked={tlsSkipVerify} onCheckedChange={setTlsSkipVerify} />
									</div>
								</>
							)}
						</>
					)}

					<div className="grid grid-cols-2 gap-4">
						<div className="space-y-2">
							<Label>Failure Threshold</Label>
							<Input
								type="number"
								min={1}
								value={failureThreshold}
								onChange={(e) => setFailureThreshold(e.target.value)}
							/>
						</div>
						<div className="space-y-2">
							<Label>Success Threshold</Label>
							<Input
								type="number"
								min={1}
								value={successThreshold}
								onChange={(e) => setSuccessThreshold(e.target.value)}
							/>
						</div>
					</div>

					{!isHostApp && (
						<>
							<div className="flex items-center justify-between rounded-md border p-3">
								<div>
									<p className="text-sm font-medium">Auto-Restart</p>
									<p className="text-xs text-muted-foreground">
										Restart container on failure threshold
									</p>
								</div>
								<Switch checked={autoRestart} onCheckedChange={setAutoRestart} />
							</div>

							{autoRestart && (
								<div className="grid grid-cols-2 gap-4">
									<div className="space-y-2">
										<Label>Max Restarts</Label>
										<Input
											type="number"
											min={1}
											value={maxRestarts}
											onChange={(e) => setMaxRestarts(e.target.value)}
										/>
									</div>
									<div className="space-y-2">
										<Label>Window (min)</Label>
										<Input
											type="number"
											min={1}
											value={restartWindow}
											onChange={(e) => setRestartWindow(e.target.value)}
										/>
									</div>
								</div>
							)}
						</>
					)}

					<div className="flex items-center justify-between rounded-md border p-3">
						<div>
							<p className="text-sm font-medium">Enabled</p>
							<p className="text-xs text-muted-foreground">
								Start checking immediately after creation
							</p>
						</div>
						<Switch checked={enabled} onCheckedChange={setEnabled} />
					</div>

					<Button type="submit" className="w-full" disabled={isPending}>
						{isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
						{isEdit ? "Update" : "Create"}
					</Button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
