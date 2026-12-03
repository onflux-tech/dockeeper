import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { authApi } from "@/lib/api";
import { useAuthStore } from "../auth-store";
import { useCleanupStore } from "../cleanup-store";
import { usePullStore } from "../pull-store";

vi.mock("@/lib/api", () => ({
	authApi: { logout: vi.fn().mockResolvedValue(undefined) },
	setAccessToken: vi.fn(),
	getAccessToken: () => "token",
}));

vi.mock("@/lib/pb", () => ({ syncPbAuth: vi.fn(), default: {} }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), dismiss: vi.fn() } }));

describe("background jobs on sign out", () => {
	let signals: AbortSignal[] = [];

	beforeEach(() => {
		signals = [];
		vi.stubGlobal(
			"fetch",
			vi.fn((_url: string, init?: RequestInit) => {
				signals.push(init?.signal as AbortSignal);
				return new Promise<Response>(() => {});
			}),
		);
		usePullStore.getState().reset();
		usePullStore.getState().start(["s1"], "nginx:1");
		useCleanupStore.getState().reset();
		useCleanupStore.getState().startPrune([{ id: "s1", name: "TakeFlow PROD" }], false);
	});

	it("stops the pulls and cleanups on logout", async () => {
		await useAuthStore.getState().logout();

		expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
		expect(usePullStore.getState().jobs).toEqual({});
		expect(useCleanupStore.getState().runs).toEqual({});
	});

	it("takes the toasts of the session down with it", () => {
		useAuthStore.getState().clear();

		expect(toast.dismiss).toHaveBeenCalledWith();
	});

	it("stops them before the server answers the logout", () => {
		vi.mocked(authApi.logout).mockReturnValueOnce(new Promise(() => {}));

		void useAuthStore.getState().logout();

		expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
	});

	it("stops the pulls and cleanups when the session is cleared", () => {
		useAuthStore.getState().clear();

		expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
		expect(usePullStore.getState().jobs).toEqual({});
		expect(useCleanupStore.getState().runs).toEqual({});
	});
});
