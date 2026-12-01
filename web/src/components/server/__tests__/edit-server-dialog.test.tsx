import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerRecord } from "@/types/pocketbase";
import { EditServerDialog } from "../edit-server-dialog";

const mocks = vi.hoisted(() => ({
	mutate: vi.fn(),
}));

vi.mock("@/hooks/use-servers", () => ({
	useUpdateServer: () => ({ mutate: mocks.mutate, isPending: false }),
}));

vi.mock("@/components/tag-selector", () => ({
	TagSelector: () => <div data-testid="tag-selector" />,
}));

const serverFixture = {
	id: "srv1",
	name: "TakeFlow PROD",
	description: "Production on EU West",
	orchestrator: "docker",
	agent_version: "0.10.0",
	view_scope: "auto",
	enrolled_at: new Date(Date.now() - 510 * 86_400_000).toISOString(),
} as ServerRecord;

function renderDialog() {
	return render(<EditServerDialog open onOpenChange={vi.fn()} server={serverFixture} />);
}

describe("EditServerDialog", () => {
	beforeEach(() => {
		mocks.mutate.mockClear();
	});

	it("shows the enrollment and the agent version", () => {
		renderDialog();

		expect(screen.getByRole("heading", { name: "Edit server" })).toBeInTheDocument();
		expect(screen.getByText("Enrolled 510 days ago · agent 0.10.0")).toBeInTheDocument();
	});

	it("shows the name, the description, the tags and the four view scopes", () => {
		renderDialog();

		expect(screen.getByLabelText(/Name/)).toHaveValue("TakeFlow PROD");
		expect(screen.getByLabelText(/Description/)).toHaveValue("Production on EU West");
		expect(screen.getByTestId("tag-selector")).toBeInTheDocument();

		const options = screen.getAllByRole("radio");
		expect(options).toHaveLength(4);
		expect(options[0]).toHaveAttribute("aria-checked", "true");
		expect(screen.getByText("Auto")).toBeInTheDocument();
		expect(screen.getByText("Both")).toBeInTheDocument();
		expect(screen.getByText("Docker only")).toBeInTheDocument();
		expect(screen.getByText("Server apps only")).toBeInTheDocument();
	});

	it("requires the name", async () => {
		const user = userEvent.setup();
		renderDialog();

		await user.clear(screen.getByLabelText(/Name/));
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(screen.getByText("Name is required")).toBeInTheDocument();
		expect(mocks.mutate).not.toHaveBeenCalled();
	});

	it("saves the name, the description and the view scope", async () => {
		const user = userEvent.setup();
		renderDialog();

		await user.click(screen.getByText("Docker only"));
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(mocks.mutate).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "srv1",
				name: "TakeFlow PROD",
				description: "Production on EU West",
				view_scope: "docker",
			}),
			expect.anything(),
		);
	});

	it("resets edits when reopened and syncs when the server changes", async () => {
		const user = userEvent.setup();
		const { rerender } = render(
			<EditServerDialog open onOpenChange={vi.fn()} server={serverFixture} />,
		);

		const nameInput = screen.getByLabelText(/Name/);
		await user.clear(nameInput);
		await user.type(nameInput, "Temp Name");
		expect(nameInput).toHaveValue("Temp Name");

		rerender(<EditServerDialog open={false} onOpenChange={vi.fn()} server={serverFixture} />);
		rerender(<EditServerDialog open onOpenChange={vi.fn()} server={serverFixture} />);
		expect(screen.getByLabelText(/Name/)).toHaveValue("TakeFlow PROD");

		const secondServer = {
			...serverFixture,
			id: "srv2",
			name: "TakeFlow DEV",
			description: "Staging node",
			view_scope: "both",
		} as ServerRecord;
		rerender(<EditServerDialog open onOpenChange={vi.fn()} server={secondServer} />);
		expect(screen.getByLabelText(/Name/)).toHaveValue("TakeFlow DEV");
		expect(screen.getByLabelText(/Description/)).toHaveValue("Staging node");
		expect(screen.getByRole("radio", { name: /Both/ })).toHaveAttribute("aria-checked", "true");
	});
});
