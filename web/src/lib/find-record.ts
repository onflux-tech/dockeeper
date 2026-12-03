import pb from "@/lib/pb";
import { andFilters, eqFilter } from "@/lib/pocketbase-filters";

const ATTEMPTS = 10;
const DELAY_MS = 1000;

export async function findRecordByName(
	collection: "networks" | "volumes",
	serverID: string,
	name: string,
): Promise<string> {
	const filter = andFilters([eqFilter("server", serverID), eqFilter("name", name)]);
	for (let attempt = 1; ; attempt++) {
		try {
			const record = await pb.collection(collection).getFirstListItem<{ id: string }>(filter);
			return record.id;
		} catch (error) {
			if ((error as { status?: number }).status !== 404 || attempt === ATTEMPTS) throw error;
			await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
		}
	}
}
