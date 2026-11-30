import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { LegacyResourceRedirect } from "../legacy-resource-redirect";

function LocationProbe() {
	const location = useLocation();
	return <div>{location.pathname + location.search}</div>;
}

function renderRedirect(path: string) {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<Routes>
				<Route path="/networks" element={<LegacyResourceRedirect resource="networks" />} />
				<Route path="/servers/:id/networks" element={<LocationProbe />} />
				<Route path="/servers" element={<LocationProbe />} />
			</Routes>
		</MemoryRouter>,
	);
}

describe("LegacyResourceRedirect", () => {
	it("keeps the query when moving to the server route", () => {
		renderRedirect("/networks?server=s1&search=db&page=2");
		expect(screen.getByText("/servers/s1/networks?search=db&page=2")).toBeInTheDocument();
	});

	it("falls back to the server list without a server", () => {
		renderRedirect("/networks?search=db");
		expect(screen.getByText("/servers")).toBeInTheDocument();
	});
});
