import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: toastMock }));

import { useAuthStore } from "@/stores/auth-store";
import { RequireCapability } from "../require-capability";

const originalLogout = useAuthStore.getState().logout;

function setAdmin(
	options: { groups?: string[]; capabilities?: string[]; superuser?: boolean } = {},
) {
	useAuthStore.setState({
		isAuthenticated: true,
		isLoading: false,
		logout: originalLogout,
		admin: {
			id: "u1",
			email: "ana@example.com",
			created: "",
			updated: "",
			is_superuser: options.superuser ?? false,
			capabilities: options.capabilities ?? [],
			groups: options.groups,
		},
	});
}

function renderAt(path: string, capability = "settings.view") {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<Routes>
				<Route
					path="/settings"
					element={
						<RequireCapability capability={capability}>
							<div>secret page</div>
						</RequireCapability>
					}
				/>
				<Route path="/" element={<div>overview</div>} />
			</Routes>
		</MemoryRouter>,
	);
}

function setClipboard(value: unknown) {
	Object.defineProperty(navigator, "clipboard", { value, configurable: true });
}

const expectedRequest =
	"Hi, I signed in as ana@example.com and tried to open /settings?tab=system. It needs the settings.view capability, which my group (Operators) doesn't include. Could you grant it?";

describe("RequireCapability", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("renders the children when the capability is granted", () => {
		setAdmin({ capabilities: ["settings.view"] });
		renderAt("/settings");
		expect(screen.getByText("secret page")).toBeInTheDocument();
		expect(screen.queryByRole("heading")).not.toBeInTheDocument();
	});

	it("renders the children for a superuser", () => {
		setAdmin({ superuser: true });
		renderAt("/settings");
		expect(screen.getByText("secret page")).toBeInTheDocument();
	});

	it("names the page, the capability, the group and the link that was opened", () => {
		setAdmin({ groups: ["Operators"] });
		renderAt("/settings?tab=system");

		expect(screen.getByRole("heading", { name: "You can't open Settings" })).toBeInTheDocument();
		expect(
			screen.getByText(
				"This page needs the settings.view capability, and your group doesn't include it.",
			),
		).toBeInTheDocument();
		expect(screen.getByText("Needs").nextElementSibling).toHaveTextContent("settings.view");
		expect(screen.getByText("Needs").nextElementSibling?.className).toContain("font-mono");
		expect(screen.getByText("Your group").nextElementSibling?.className).not.toContain("font-mono");
		expect(screen.getByText("Your group").nextElementSibling).toHaveTextContent("Operators");
		expect(screen.getByText("Link you opened").nextElementSibling).toHaveTextContent(
			"/settings?tab=system",
		);
		expect(
			screen.getByText(
				"Ask an admin to add settings.view to Operators in Settings › Groups, or to move you to a group that has it.",
			),
		).toBeInTheDocument();
		expect(screen.queryByText("secret page")).not.toBeInTheDocument();
		expect(screen.queryByText("Access Denied")).not.toBeInTheDocument();
	});

	it("lists several groups separated by commas", () => {
		setAdmin({ groups: ["Operators", "Viewers"] });
		renderAt("/settings");

		expect(screen.getByText("Your group").nextElementSibling).toHaveTextContent(
			"Operators, Viewers",
		);
		expect(screen.getByText(/add settings.view to Operators, Viewers in/)).toBeInTheDocument();
	});

	it.each([
		["a user without a group", undefined],
		["a stored session with an empty group list", []],
	])("says there is no group for %s", (_label, groups) => {
		setAdmin({ groups });
		renderAt("/settings");

		expect(screen.getByText("Your group").nextElementSibling).toHaveTextContent("No group");
		expect(
			screen.getByText("Ask an admin to add you to a group that has settings.view."),
		).toBeInTheDocument();
	});

	it("falls back to this page for a capability without a name", () => {
		setAdmin({ groups: ["Operators"] });
		renderAt("/settings", "mystery.view");

		expect(screen.getByRole("heading", { name: "You can't open this page" })).toBeInTheDocument();
	});

	it("copies the access request and confirms it", async () => {
		setAdmin({ groups: ["Operators"] });
		const user = userEvent.setup();
		const writeText = vi.fn().mockResolvedValue(undefined);
		setClipboard({ writeText });
		renderAt("/settings?tab=system");

		await user.click(screen.getByRole("button", { name: "Copy access request" }));

		expect(writeText).toHaveBeenCalledWith(expectedRequest);
		await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("Access request copied"));
		expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
	});

	it("copies a request that says the account has no group", async () => {
		setAdmin();
		const user = userEvent.setup();
		const writeText = vi.fn().mockResolvedValue(undefined);
		setClipboard({ writeText });
		renderAt("/settings");

		await user.click(screen.getByRole("button", { name: "Copy access request" }));

		expect(writeText).toHaveBeenCalledWith(
			"Hi, I signed in as ana@example.com and tried to open /settings. It needs the settings.view capability, and my account isn't in any group yet. Could you grant it?",
		);
	});

	it("shows the text to copy by hand when the clipboard is unavailable", async () => {
		setAdmin({ groups: ["Operators"] });
		const user = userEvent.setup();
		setClipboard(undefined);
		renderAt("/settings?tab=system");

		await user.click(screen.getByRole("button", { name: "Copy access request" }));

		expect(toastMock.error).toHaveBeenCalledWith(
			"Couldn't copy. Select the text and copy it manually.",
		);
		expect(toastMock.success).not.toHaveBeenCalled();
		const box = screen.getByRole("textbox", { name: "Access request" });
		expect(box).toHaveValue(expectedRequest);
		expect(box).toHaveAttribute("readonly");
	});

	it("shows the text to copy by hand when the clipboard rejects", async () => {
		setAdmin({ groups: ["Operators"] });
		const user = userEvent.setup();
		setClipboard({ writeText: vi.fn().mockRejectedValue(new Error("denied")) });
		renderAt("/settings?tab=system");

		await user.click(screen.getByRole("button", { name: "Copy access request" }));

		await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
		expect(screen.getByRole("textbox", { name: "Access request" })).toHaveValue(expectedRequest);
	});

	it("hides the manual text once a later copy works", async () => {
		setAdmin({ groups: ["Operators"] });
		const user = userEvent.setup();
		const writeText = vi
			.fn()
			.mockRejectedValueOnce(new Error("denied"))
			.mockResolvedValueOnce(undefined);
		setClipboard({ writeText });
		renderAt("/settings?tab=system");

		await user.click(screen.getByRole("button", { name: "Copy access request" }));
		expect(await screen.findByRole("textbox", { name: "Access request" })).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Copy access request" }));
		await waitFor(() =>
			expect(screen.queryByRole("textbox", { name: "Access request" })).not.toBeInTheDocument(),
		);
		expect(toastMock.success).toHaveBeenCalledWith("Access request copied");
	});

	it("keeps the manual text in step with the link that is open", async () => {
		setAdmin({ groups: ["Operators"] });
		const user = userEvent.setup();
		setClipboard(undefined);
		render(
			<MemoryRouter initialEntries={["/settings?tab=a"]}>
				<Link to="/settings?tab=b">other tab</Link>
				<Routes>
					<Route
						path="/settings"
						element={
							<RequireCapability capability="settings.view">
								<div>secret page</div>
							</RequireCapability>
						}
					/>
				</Routes>
			</MemoryRouter>,
		);

		await user.click(screen.getByRole("button", { name: "Copy access request" }));
		const box = (await screen.findByRole("textbox", {
			name: "Access request",
		})) as HTMLTextAreaElement;
		expect(box.value).toContain("/settings?tab=a.");

		await user.click(screen.getByRole("link", { name: "other tab" }));

		expect(
			(screen.getByRole("textbox", { name: "Access request" }) as HTMLTextAreaElement).value,
		).toContain("/settings?tab=b.");
	});

	it("goes back to the overview", async () => {
		setAdmin();
		const user = userEvent.setup();
		renderAt("/settings");

		const link = screen.getByRole("link", { name: "Go to Overview" });
		expect(link).toHaveAttribute("href", "/");
		await user.click(link);
		expect(await screen.findByText("overview")).toBeInTheDocument();
	});

	it("shows who is signed in and signs out", async () => {
		const logout = vi.fn().mockResolvedValue(undefined);
		setAdmin();
		useAuthStore.setState({ logout });
		const user = userEvent.setup();
		renderAt("/settings");

		expect(screen.getByText("Signed in as ana@example.com ·")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Sign out" }));
		expect(logout).toHaveBeenCalledTimes(1);
	});
});
