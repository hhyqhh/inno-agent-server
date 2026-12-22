import { getResearchJson } from "./http-json.js";

export interface LiteratureWork {
	doi: string;
	title: string;
	authors: string[];
	year?: number;
	journal?: string;
	type?: string;
	citationCount?: number;
	url: string;
	source: "Crossref";
}

function firstString(value: unknown): string | undefined {
	return Array.isArray(value) && typeof value[0] === "string" && value[0].trim() ? value[0] : undefined;
}

function publicationYear(value: unknown): number | undefined {
	if (!value || typeof value !== "object") return undefined;
	const parts = (value as { "date-parts"?: unknown })["date-parts"];
	const year = Array.isArray(parts) && Array.isArray(parts[0]) ? parts[0][0] : undefined;
	return typeof year === "number" && Number.isInteger(year) ? year : undefined;
}

function normalizeWork(value: unknown): LiteratureWork | null {
	if (!value || typeof value !== "object") return null;
	const work = value as Record<string, unknown>;
	if (typeof work.DOI !== "string" || !work.DOI.trim()) return null;
	const doi = work.DOI.trim();
	const authors = Array.isArray(work.author)
		? work.author.slice(0, 12).flatMap((author) => {
			if (!author || typeof author !== "object") return [];
			const value = author as { given?: unknown; family?: unknown; name?: unknown };
			const name = typeof value.name === "string"
				? value.name
				: [value.given, value.family].filter((part): part is string => typeof part === "string").join(" ");
			return name.trim() ? [name.trim()] : [];
		})
		: [];
	const year = publicationYear(work.published) ?? publicationYear(work.issued);
	return {
		doi,
		title: firstString(work.title) ?? "Untitled work",
		authors,
		...(year ? { year } : {}),
		...(firstString(work["container-title"]) ? { journal: firstString(work["container-title"]) } : {}),
		...(typeof work.type === "string" ? { type: work.type } : {}),
		...(typeof work["is-referenced-by-count"] === "number" && Number.isFinite(work["is-referenced-by-count"])
			? { citationCount: work["is-referenced-by-count"] }
			: {}),
		url: `https://doi.org/${encodeURIComponent(doi)}`,
		source: "Crossref",
	};
}

export async function searchCrossrefWorks(
	query: string,
	rows: number,
	fromYear?: number,
	fetchJson: (url: URL) => Promise<unknown> = getResearchJson,
): Promise<LiteratureWork[]> {
	const normalized = query.trim();
	if (!normalized || normalized.length > 500) throw new Error("Literature query must contain 1-500 characters");
	const doiMatch = normalized.match(/^10\.\d{4,9}\/\S+$/i);
	const url = doiMatch
		? new URL(`https://api.crossref.org/works/${encodeURIComponent(normalized)}`)
		: new URL("https://api.crossref.org/works");
	if (!doiMatch) {
		url.searchParams.set("query.bibliographic", normalized);
		url.searchParams.set("rows", String(Math.min(Math.max(Math.floor(rows), 1), 10)));
		if (fromYear !== undefined) url.searchParams.set("filter", `from-pub-date:${fromYear}-01-01`);
	}
	const payload = await fetchJson(url);
	if (!payload || typeof payload !== "object") throw new Error("Crossref response is malformed");
	const message = (payload as { message?: unknown }).message;
	if (!message || typeof message !== "object") throw new Error("Crossref response is missing message");
	const items = doiMatch ? [message] : (message as { items?: unknown }).items;
	if (!Array.isArray(items)) return [];
	return items.map(normalizeWork).filter((work): work is LiteratureWork => work !== null);
}
