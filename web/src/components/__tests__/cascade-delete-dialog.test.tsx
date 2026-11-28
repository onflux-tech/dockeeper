import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-cascade-preview", () => ({
	useCascadePreview: () => ({ data: undefined, isLoading: true }),
}));

import { CascadeDeleteDialog } from "../cascade-delete-dialog";

describe("CascadeDeleteDialog", () => {
	it("explains how to uninstall the systemd and Docker agents", () => {
		render(
			<CascadeDeleteDialog
				open
				onOpenChange={() => {}}
				entityType="server"
				entityId="srv1"
				entityName="host-a"
				onConfirm={() => {}}
			/>,
		);

		expect(screen.getByText(/systemctl disable --now dockeeper-agent/)).toBeInTheDocument();
		expect(screen.getByText(/docker rm -f dockeeper-agent/)).toBeInTheDocument();
	});
});
