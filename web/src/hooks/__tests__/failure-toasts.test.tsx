import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	useCreatePolicy,
	useDeletePolicy,
	useRestoreBackup,
	useTriggerBackup,
	useUpdatePolicy,
} from "../use-backups";
import { useHostAction } from "../use-host-actions";
import { useImageRemove } from "../use-images";
import { useRemoveVolume } from "../use-volumes";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/pb", () => ({ default: {} }));

const sticky = expect.objectContaining({
	duration: Number.POSITIVE_INFINITY,
	closeButton: true,
});

type Mutation = () => { mutate: (value: unknown) => void };

function wrapper({ children }: { children: ReactNode }) {
	return createElement(QueryClientProvider, { client: new QueryClient() }, children);
}

describe("failure toasts of single actions", () => {
	beforeEach(() => {
		vi.mocked(toast.error).mockClear();
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				ok: false,
				status: 502,
				statusText: "Bad Gateway",
				json: async () => ({ error: "boom" }),
			}),
		);
	});
	afterEach(() => vi.unstubAllGlobals());

	it.each<[string, Mutation, unknown]>([
		["image removal", useImageRemove as unknown as Mutation, { id: "i1" }],
		["volume removal", useRemoveVolume as unknown as Mutation, { id: "v1" }],
		[
			"host action",
			useHostAction as unknown as Mutation,
			{ serverID: "s1", source: "pm2", name: "api", action: "restart" },
		],
		["backup trigger", useTriggerBackup as unknown as Mutation, "p1"],
		["policy creation", useCreatePolicy as unknown as Mutation, { server_id: "s1" }],
		["policy update", useUpdatePolicy as unknown as Mutation, { id: "p1", fields: {} }],
		["policy removal", useDeletePolicy as unknown as Mutation, "p1"],
		["restore", useRestoreBackup as unknown as Mutation, "r1"],
	])("keeps the failure of a %s on screen", async (_name, useAction, input) => {
		const { result } = renderHook(() => useAction(), { wrapper });

		result.current.mutate(input);

		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("boom"), sticky);
	});
});
