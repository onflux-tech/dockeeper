import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	status: vi.fn(),
	login: vi.fn(),
	setup: vi.fn(),
	health: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
	const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
	return {
		...actual,
		authApi: {
			...actual.authApi,
			status: mocks.status,
			login: mocks.login,
			setup: mocks.setup,
		},
	};
});

vi.mock("@/lib/pb", () => ({ syncPbAuth: vi.fn() }));

vi.mock("@/hooks/use-settings", () => ({
	useHealth: () => mocks.health(),
}));

import { ApiRequestError } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import LoginPage from "../login";

const authResponse = {
	token: "token",
	refresh: "refresh",
	admin: {
		id: "u1",
		email: "ana@example.com",
		created: "",
		updated: "",
		is_superuser: false,
		capabilities: [],
		groups: [],
	},
};

function renderLogin() {
	return render(
		<MemoryRouter initialEntries={["/login"]}>
			<Routes>
				<Route path="/login" element={<LoginPage />} />
				<Route path="/" element={<div>home</div>} />
				<Route path="/docs" element={<div>docs</div>} />
			</Routes>
		</MemoryRouter>,
	);
}

async function fillAndSubmit(
	user: ReturnType<typeof userEvent.setup>,
	buttonName: string,
	email = "ana@example.com",
	password = "correct horse",
) {
	await user.type(screen.getByLabelText("Email"), email);
	await user.type(screen.getByLabelText("Password"), password);
	await user.click(screen.getByRole("button", { name: buttonName }));
}

describe("LoginPage", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		useAuthStore.setState({
			token: null,
			refresh: null,
			admin: null,
			isAuthenticated: false,
			isLoading: false,
		});
		mocks.status.mockResolvedValue({ needs_setup: false });
		mocks.login.mockResolvedValue(authResponse);
		mocks.setup.mockResolvedValue(authResponse);
		mocks.health.mockReturnValue({ data: { status: "ok", version: "v0.9.0", commit: "abc" } });
	});

	describe("sign in", () => {
		it("shows the lockup, the heading and the fields of the prototype", () => {
			renderLogin();
			expect(screen.getByText("dockeeper")).toBeInTheDocument();
			expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
			expect(screen.getByText("Sign in to manage your containers")).toBeInTheDocument();
			expect(screen.getByLabelText("Email")).toHaveAttribute("placeholder", "admin@example.com");
			expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
			expect(screen.getByLabelText("Password")).not.toHaveAttribute("placeholder");
			expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
			expect(screen.queryByText("First run")).not.toBeInTheDocument();
		});

		it("does not keep the old green override on the page", () => {
			const { container } = renderLogin();
			expect(container.querySelector("[style*='--primary']")).toBeNull();
		});

		it("signs in with the typed credentials and leaves the page", async () => {
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in");

			await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
			expect(mocks.login).toHaveBeenCalledWith("ana@example.com", "correct horse");
			expect(mocks.setup).not.toHaveBeenCalled();
		});

		it.each([401, 400])("shows the wrong credentials message for a %i", async (status) => {
			mocks.login.mockRejectedValue(new ApiRequestError("invalid credentials", status));
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in");

			const alert = await screen.findByRole("alert");
			expect(alert).toHaveTextContent("Wrong email or password.");
			expect(
				screen.getByText("After too many failed tries, sign-in pauses for a while."),
			).toBeInTheDocument();
			const password = screen.getByLabelText("Password");
			expect(password).toHaveAttribute("aria-invalid", "true");
			expect(password).toHaveAttribute("aria-describedby", alert.id);
		});

		it("shows the attempts message for a 429 without the pause note", async () => {
			mocks.login.mockRejectedValue(new ApiRequestError("rate limited", 429));
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in");

			expect(await screen.findByRole("alert")).toHaveTextContent(
				"Too many attempts. Try again later.",
			);
			expect(screen.queryByText(/sign-in pauses/)).not.toBeInTheDocument();
		});

		it("shows the server message for any other API error", async () => {
			mocks.login.mockRejectedValue(new ApiRequestError("account is disabled", 403));
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in");

			expect(await screen.findByRole("alert")).toHaveTextContent("account is disabled");
			expect(screen.queryByText(/sign-in pauses/)).not.toBeInTheDocument();
		});

		it("shows a generic message when the request itself fails", async () => {
			mocks.login.mockRejectedValue(new TypeError("Failed to fetch"));
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in");

			expect(await screen.findByRole("alert")).toHaveTextContent("An unexpected error occurred");
		});

		it("validates the email and the password before calling the API", async () => {
			const user = userEvent.setup();
			renderLogin();

			await user.type(screen.getByLabelText("Email"), "not-an-email");
			await user.click(screen.getByRole("button", { name: "Sign in" }));

			expect(await screen.findByText("Enter a valid email address")).toBeInTheDocument();
			expect(screen.getByText("Password is required")).toBeInTheDocument();
			expect(mocks.login).not.toHaveBeenCalled();
		});

		it("disables the button while the request is running", async () => {
			let resolve: (value: typeof authResponse) => void = () => {};
			mocks.login.mockReturnValue(
				new Promise<typeof authResponse>((done) => {
					resolve = done;
				}),
			);
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in");

			await waitFor(() => expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled());
			resolve(authResponse);
			await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
		});

		it("accepts a short password when signing in", async () => {
			const user = userEvent.setup();
			renderLogin();

			await fillAndSubmit(user, "Sign in", "ana@example.com", "short");

			await waitFor(() => expect(mocks.login).toHaveBeenCalledWith("ana@example.com", "short"));
			expect(screen.queryByText("Use at least 8 characters.")).not.toBeInTheDocument();
		});

		it("toggles the password visibility", async () => {
			const user = userEvent.setup();
			renderLogin();

			expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
			await user.click(screen.getByRole("button", { name: "Show password" }));
			expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
		});

		it("redirects an authenticated visitor to the overview", () => {
			useAuthStore.setState({ isAuthenticated: true });
			renderLogin();
			expect(screen.getByText("home")).toBeInTheDocument();
		});
	});

	describe("first run", () => {
		beforeEach(() => {
			mocks.status.mockResolvedValue({ needs_setup: true });
		});

		it("shows the first run copy and the admin note", async () => {
			renderLogin();

			expect(
				await screen.findByRole("heading", { name: "Create the admin account" }),
			).toBeInTheDocument();
			expect(screen.getByText("First run")).toBeInTheDocument();
			expect(screen.getByText("Nobody has signed in to this manager yet.")).toBeInTheDocument();
			expect(
				screen.getByText(
					"This account can do everything. Add more people later in Settings › Users.",
				),
			).toBeInTheDocument();
			expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
			const password = screen.getByLabelText("Password");
			expect(password).toHaveAttribute("placeholder", "choose a strong password");
			expect(password).toHaveAttribute("autocomplete", "new-password");
		});

		it("creates the account through setup", async () => {
			const user = userEvent.setup();
			renderLogin();
			await screen.findByRole("button", { name: "Create account" });

			await fillAndSubmit(user, "Create account", "root@example.com", "a strong password");

			await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
			expect(mocks.setup).toHaveBeenCalledWith("root@example.com", "a strong password");
			expect(mocks.login).not.toHaveBeenCalled();
		});

		it("blocks a password shorter than 8 characters before calling setup", async () => {
			const user = userEvent.setup();
			renderLogin();
			await screen.findByRole("button", { name: "Create account" });

			await fillAndSubmit(user, "Create account", "root@example.com", "short");

			expect(await screen.findByText("Use at least 8 characters.")).toBeInTheDocument();
			expect(mocks.setup).not.toHaveBeenCalled();
			const password = screen.getByLabelText("Password");
			expect(password).toHaveAttribute("aria-invalid", "true");
			expect(password).toHaveFocus();
			const message = screen.getByText("Use at least 8 characters.");
			expect(password.getAttribute("aria-describedby")).toBe(message.id);
		});

		it("shows the attempts message for a 429 on first run too", async () => {
			mocks.setup.mockRejectedValue(new ApiRequestError("rate limited", 429));
			const user = userEvent.setup();
			renderLogin();
			await screen.findByRole("button", { name: "Create account" });

			await fillAndSubmit(user, "Create account", "root@example.com", "a strong password");

			expect(await screen.findByRole("alert")).toHaveTextContent(
				"Too many attempts. Try again later.",
			);
		});

		it("shows the generic message when setup cannot reach the server", async () => {
			mocks.setup.mockRejectedValue(new TypeError("Failed to fetch"));
			const user = userEvent.setup();
			renderLogin();
			await screen.findByRole("button", { name: "Create account" });

			await fillAndSubmit(user, "Create account", "root@example.com", "a strong password");

			expect(await screen.findByRole("alert")).toHaveTextContent("An unexpected error occurred");
		});

		it("shows the server message of a failed setup without the sign in wording", async () => {
			mocks.setup.mockRejectedValue(new ApiRequestError("failed to create admin: taken", 400));
			const user = userEvent.setup();
			renderLogin();
			await screen.findByRole("button", { name: "Create account" });

			await fillAndSubmit(user, "Create account", "root@example.com", "a strong password");

			expect(await screen.findByRole("alert")).toHaveTextContent("failed to create admin: taken");
			expect(screen.queryByText("Wrong email or password.")).not.toBeInTheDocument();
			expect(screen.queryByText(/sign-in pauses/)).not.toBeInTheDocument();
		});
	});

	describe("footer", () => {
		it("shows the manager version and links to the API docs", () => {
			renderLogin();
			expect(screen.getByText("Dockeeper v0.9.0")).toBeInTheDocument();
			expect(screen.getByRole("link", { name: "API docs" })).toHaveAttribute("href", "/docs");
		});

		it("shows only the API docs link when the version is unknown", () => {
			mocks.health.mockReturnValue({ data: undefined });
			renderLogin();
			expect(screen.queryByText(/^Dockeeper v/)).not.toBeInTheDocument();
			expect(screen.getByRole("link", { name: "API docs" })).toBeInTheDocument();
		});

		it("treats an empty version as unknown", () => {
			mocks.health.mockReturnValue({ data: { status: "ok", version: "", commit: "" } });
			renderLogin();
			expect(screen.queryByText(/^Dockeeper/)).not.toBeInTheDocument();
			expect(screen.getByRole("link", { name: "API docs" })).toBeInTheDocument();
		});
	});
});
