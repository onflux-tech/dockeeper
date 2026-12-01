import { useCallback, useEffect, useMemo, useState } from "react";
import {
	Eye,
	EyeOff,
	Plus,
	Save,
	Trash2,
	AlertTriangle,
	ClipboardPaste,
	Undo2,
	Search,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { getAccessToken } from "@/lib/api";
import type { ContainerRecord } from "@/types/pocketbase";

interface EnvEditorProps {
	container: ContainerRecord | undefined;
	isLoading: boolean;
	readOnly?: boolean;
}

interface EnvEntry {
	key: string;
	value: string;
}

function parseEnvVars(raw: unknown): EnvEntry[] {
	if (raw == null) return [];
	let items: string[] = [];

	if (Array.isArray(raw)) {
		items = raw.map(String);
	} else if (typeof raw === "string") {
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) items = parsed.map(String);
		} catch {
			return [];
		}
	} else if (typeof raw === "object") {
		items = Object.entries(raw as Record<string, unknown>).map(
			([k, v]) => `${k}=${String(v ?? "")}`,
		);
	}

	return items.map((s) => {
		const idx = s.indexOf("=");
		if (idx < 0) return { key: s, value: "" };
		return { key: s.substring(0, idx), value: s.substring(idx + 1) };
	});
}

interface DiffItem {
	key: string;
	type: "added" | "removed" | "changed" | "unchanged";
	oldValue?: string;
	newValue?: string;
}

function computeDiff(original: EnvEntry[], current: EnvEntry[]): DiffItem[] {
	const origMap = new Map(original.map((e) => [e.key, e.value]));
	const currMap = new Map(current.map((e) => [e.key, e.value]));
	const items: DiffItem[] = [];

	for (const [key, value] of currMap) {
		if (!origMap.has(key)) {
			items.push({ key, type: "added", newValue: value });
		} else if (origMap.get(key) !== value) {
			items.push({ key, type: "changed", oldValue: origMap.get(key), newValue: value });
		}
	}

	for (const [key, value] of origMap) {
		if (!currMap.has(key)) {
			items.push({ key, type: "removed", oldValue: value });
		}
	}

	return items;
}

function parseDotEnvText(raw: string): EnvEntry[] {
	const parsed: EnvEntry[] = [];
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const clean = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
		const eqIdx = clean.indexOf("=");
		if (eqIdx <= 0) continue;
		const key = clean.slice(0, eqIdx).trim();
		let value = clean.slice(eqIdx + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (key) parsed.push({ key, value });
	}
	return parsed;
}

export function EnvEditor({ container, isLoading, readOnly = false }: EnvEditorProps) {
	const [entries, setEntries] = useState<EnvEntry[]>([]);
	const [original, setOriginal] = useState<EnvEntry[]>([]);
	const [revealed, setRevealed] = useState<Set<number>>(new Set());
	const [showAllValues, setShowAllValues] = useState(false);
	const [filter, setFilter] = useState("");
	const [pasteOpen, setPasteOpen] = useState(false);
	const [pasteText, setPasteText] = useState("");
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!container) return;
		const parsed = parseEnvVars(container.env_vars);
		setOriginal(parsed);
		setEntries(parsed.map((e) => ({ ...e })));
		setRevealed(new Set());
		setShowAllValues(false);
	}, [container]);

	const diff = useMemo(() => computeDiff(original, entries), [original, entries]);
	const hasChanges = diff.length > 0;
	const origMap = useMemo(() => new Map(original.map((e) => [e.key, e.value])), [original]);
	const removedItems = useMemo(() => diff.filter((d) => d.type === "removed"), [diff]);

	const filteredEntries = useMemo(() => {
		const q = filter.trim().toLowerCase();
		return entries
			.map((entry, idx) => ({ entry, idx }))
			.filter(({ entry }) => !q || entry.key.toLowerCase().includes(q));
	}, [entries, filter]);

	const applyPasteEnv = useCallback(() => {
		const incoming = parseDotEnvText(pasteText);
		if (incoming.length === 0) {
			setPasteOpen(false);
			return;
		}
		setEntries((prev) => {
			const next = [...prev];
			for (const item of incoming) {
				const existingIdx = next.findIndex((e) => e.key === item.key);
				if (existingIdx >= 0) {
					next[existingIdx] = { ...next[existingIdx], value: item.value };
				} else {
					next.push(item);
				}
			}
			return next;
		});
		setPasteText("");
		setPasteOpen(false);
	}, [pasteText]);

	const undoEntry = useCallback(
		(idx: number) => {
			setEntries((prev) => {
				const target = prev[idx];
				if (!target) return prev;
				if (!origMap.has(target.key)) {
					return prev.filter((_, i) => i !== idx);
				}
				return prev.map((e, i) =>
					i === idx ? { key: e.key, value: origMap.get(e.key) ?? "" } : e,
				);
			});
		},
		[origMap],
	);

	const restoreRemoved = useCallback((key: string, value: string) => {
		setEntries((prev) => [...prev, { key, value }]);
	}, []);

	const toggleReveal = useCallback((idx: number) => {
		setRevealed((prev) => {
			const next = new Set(prev);
			if (next.has(idx)) next.delete(idx);
			else next.add(idx);
			return next;
		});
	}, []);

	const updateEntry = useCallback((idx: number, field: "key" | "value", val: string) => {
		setEntries((prev) => prev.map((e, i) => (i === idx ? { ...e, [field]: val } : e)));
	}, []);

	const removeEntry = useCallback((idx: number) => {
		setEntries((prev) => prev.filter((_, i) => i !== idx));
		setRevealed((prev) => {
			const next = new Set<number>();
			for (const v of prev) {
				if (v < idx) next.add(v);
				else if (v > idx) next.add(v - 1);
			}
			return next;
		});
	}, []);

	const addEntry = useCallback(() => {
		setEntries((prev) => [...prev, { key: "", value: "" }]);
	}, []);

	const handleSave = useCallback(async () => {
		if (!container) return;
		setConfirmOpen(false);
		setSaving(true);

		try {
			const envMap: Record<string, string> = {};
			for (const e of entries) {
				if (e.key.trim()) envMap[e.key.trim()] = e.value;
			}

			const token = getAccessToken();
			const res = await fetch(`/api/dk/containers/${container.id}/env`, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					...(token ? { Authorization: token } : {}),
				},
				body: JSON.stringify({ env: envMap }),
			});

			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Failed to update environment");
			}

			toast.success("Environment updated — container was recreated");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Failed to update environment");
		} finally {
			setSaving(false);
		}
	}, [container, entries]);

	if (isLoading) {
		return (
			<Card>
				<CardHeader>
					<Skeleton className="h-5 w-48" />
				</CardHeader>
				<CardContent className="space-y-2">
					{[1, 2, 3].map((i) => (
						<Skeleton key={i} className="h-8 w-full" />
					))}
				</CardContent>
			</Card>
		);
	}

	if (!container) {
		return (
			<Card>
				<CardContent className="py-8 text-center text-sm text-muted-foreground">
					Environment variables unavailable.
				</CardContent>
			</Card>
		);
	}

	return (
		<>
			<Card>
				<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
					<CardTitle className="text-sm">Environment Variables</CardTitle>
					<div className="flex flex-wrap items-center gap-2">
						<div className="relative">
							<Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={filter}
								onChange={(e) => setFilter(e.target.value)}
								placeholder={`Filter ${entries.length} variables`}
								className="h-8 w-44 pl-7 text-xs"
							/>
						</div>
						<Button
							variant="outline"
							size="sm"
							onClick={() => setShowAllValues((prev) => !prev)}
						>
							{showAllValues ? (
								<>
									<EyeOff className="mr-1.5 h-3.5 w-3.5" />
									Hide values
								</>
							) : (
								<>
									<Eye className="mr-1.5 h-3.5 w-3.5" />
									Show values
								</>
							)}
						</Button>
						<Button
							variant="outline"
							size="sm"
							disabled={readOnly}
							onClick={() => setPasteOpen(true)}
						>
							<ClipboardPaste className="mr-1.5 h-3.5 w-3.5" />
							Paste .env
						</Button>
						<Button variant="outline" size="sm" disabled={readOnly} onClick={addEntry}>
							<Plus className="mr-1.5 h-3.5 w-3.5" />
							Add variable
						</Button>
						<Button
							size="sm"
							onClick={() => setConfirmOpen(true)}
							disabled={readOnly || !hasChanges || saving}
						>
							<Save className="mr-1.5 h-3.5 w-3.5" />
							{saving ? "Saving..." : "Apply"}
						</Button>
					</div>
				</CardHeader>
				<CardContent>
					{entries.length === 0 && removedItems.length === 0 ? (
						<p className="text-sm text-muted-foreground">No environment variables set.</p>
					) : (
						<div className="space-y-2">
							<div className="grid grid-cols-[1fr_1fr_auto] gap-2 px-1 text-xs font-medium text-muted-foreground">
								<span>Key</span>
								<span>Value</span>
								<span className="w-20" />
							</div>
							{filteredEntries.map(({ entry, idx }) => {
								const origVal = origMap.get(entry.key);
								const rowState = !entry.key
									? "new"
									: origVal === undefined
										? "new"
										: origVal !== entry.value
											? "changed"
											: null;
								const isVisible = showAllValues || revealed.has(idx);
								return (
									<div key={idx} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
										<div className="flex items-center gap-1.5">
											<Input
												value={entry.key}
												disabled={readOnly}
												onChange={(e) => updateEntry(idx, "key", e.target.value)}
												className="h-8 font-mono text-xs"
												placeholder="KEY"
											/>
											{rowState && (
												<Badge
													variant={rowState === "new" ? "default" : "secondary"}
													className="shrink-0 text-[10px]"
												>
													{rowState}
												</Badge>
											)}
										</div>
										<div className="relative">
											<Input
												type={isVisible ? "text" : "password"}
												value={entry.value}
												disabled={readOnly}
												onChange={(e) => updateEntry(idx, "value", e.target.value)}
												className="h-8 pr-8 font-mono text-xs"
												placeholder="value"
											/>
											<button
												type="button"
												onClick={() => toggleReveal(idx)}
												aria-label={isVisible ? "Hide value" : "Show value"}
												className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
											>
												{isVisible ? (
													<EyeOff className="h-3.5 w-3.5" />
												) : (
													<Eye className="h-3.5 w-3.5" />
												)}
											</button>
										</div>
										<div className="flex items-center gap-1">
											{rowState && (
												<Button
													variant="ghost"
													size="icon"
													className="h-8 w-8"
													disabled={readOnly}
													onClick={() => undoEntry(idx)}
													aria-label={`Undo ${entry.key}`}
												>
													<Undo2 className="h-3.5 w-3.5" />
												</Button>
											)}
											<Button
												variant="ghost"
												size="icon"
												className="h-8 w-8"
												disabled={readOnly}
												onClick={() => removeEntry(idx)}
												aria-label={`Remove ${entry.key}`}
											>
												<Trash2 className="h-3.5 w-3.5 text-destructive" />
											</Button>
										</div>
									</div>
								);
							})}
							{removedItems.map((item) => (
								<div
									key={`removed-${item.key}`}
									className="flex items-center justify-between rounded-md border border-dashed border-destructive/40 px-2.5 py-1.5 text-xs"
								>
									<div className="flex items-center gap-2 font-mono">
										<Badge variant="destructive" className="text-[10px]">
											removed
										</Badge>
										<span className="line-through text-muted-foreground">{item.key}</span>
									</div>
									<Button
										variant="ghost"
										size="sm"
										className="h-6 gap-1 px-2 text-xs"
										disabled={readOnly}
										onClick={() => restoreRemoved(item.key, item.oldValue ?? "")}
									>
										<Undo2 className="h-3 w-3" />
										Undo
									</Button>
								</div>
							))}
						</div>
					)}

					<p className="mt-4 text-xs text-muted-foreground">
						Changing environment variables requires recreating{" "}
						<span className="font-mono font-medium text-foreground">{container.name}</span>.
					</p>
				</CardContent>
			</Card>

			<Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Paste .env</DialogTitle>
						<DialogDescription>
							Paste KEY=VALUE lines below. Existing keys are updated and new keys are added.
						</DialogDescription>
					</DialogHeader>
					<Textarea
						value={pasteText}
						onChange={(e) => setPasteText(e.target.value)}
						placeholder={"POSTGRES_USER=takeflow\nTZ=America/Sao_Paulo"}
						rows={8}
						className="font-mono text-xs"
					/>
					<DialogFooter>
						<Button variant="outline" onClick={() => setPasteOpen(false)}>
							Cancel
						</Button>
						<Button onClick={applyPasteEnv}>Apply variables</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Diff preview + recreate confirmation dialog */}
			<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<AlertTriangle className="h-5 w-5 text-warning" />
							Confirm Environment Update
						</DialogTitle>
						<DialogDescription>
							This will recreate the container with updated environment variables. The container
							will be briefly stopped.
						</DialogDescription>
					</DialogHeader>

					{diff.length > 0 && (
						<div className="space-y-1.5 max-h-60 overflow-y-auto rounded-md border p-3">
							{diff.map((item) => (
								<div key={item.key} className="flex items-center gap-2 text-xs font-mono">
									<Badge
										variant={
											item.type === "added"
												? "default"
												: item.type === "removed"
													? "destructive"
													: "secondary"
										}
										className="text-[10px] w-16 justify-center"
									>
										{item.type}
									</Badge>
									<span className="font-semibold">{item.key}</span>
									{item.type === "changed" && (
										<>
											<span className="text-destructive line-through truncate max-w-32">
												{item.oldValue}
											</span>
											<span className="text-muted-foreground">&rarr;</span>
											<span className="text-success truncate max-w-32">{item.newValue}</span>
										</>
									)}
								</div>
							))}
						</div>
					)}

					<DialogFooter>
						<Button variant="outline" onClick={() => setConfirmOpen(false)}>
							Cancel
						</Button>
						<Button onClick={handleSave} disabled={saving}>
							{saving ? "Recreating..." : "Recreate Container"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}
