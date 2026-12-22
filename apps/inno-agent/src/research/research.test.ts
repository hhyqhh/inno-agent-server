import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchCrossrefWorks } from "./crossref.js";
import { lookupPubChemCompound } from "./pubchem.js";

const getJsonMock = vi.fn<(url: URL) => Promise<unknown>>();

beforeEach(() => getJsonMock.mockReset());

describe("PubChem response mapping", () => {
	it("maps supported properties and preserves zero-valued descriptors", async () => {
		getJsonMock.mockResolvedValue({ PropertyTable: { Properties: [{
			CID: 702,
			MolecularFormula: "C2H6O",
			MolecularWeight: 46.069,
			XLogP: -0.1,
			TPSA: 0,
			CanonicalSMILES: "CCO",
		}] } });
		const compound = await lookupPubChemCompound("ethanol", "name", getJsonMock);
		expect(compound?.cid).toBe(702);
		expect(compound?.tpsa).toBe(0);
		expect(compound?.canonicalSmiles).toBe("CCO");
		const url = getJsonMock.mock.calls[0]![0];
		expect(url.origin).toBe("https://pubchem.ncbi.nlm.nih.gov");
		expect(url.pathname).toContain("/compound/name/ethanol/property/");
	});

	it("maps a PubChem HTTP 404 to no compound", async () => {
		const notFound = async (): Promise<unknown> => { throw Object.assign(new Error("Research API returned HTTP 404"), { statusCode: 404 }); };
		expect(await lookupPubChemCompound("definitely-not-a-compound", "name", notFound)).toBeNull();
	});

	it("does not hide other PubChem transport failures", async () => {
		const unavailable = async (): Promise<unknown> => { throw Object.assign(new Error("Research API returned HTTP 503"), { statusCode: 503 }); };
		await expect(lookupPubChemCompound("ethanol", "name", unavailable)).rejects.toMatchObject({ statusCode: 503 });
	});
});

describe("Crossref response mapping", () => {
	it("searches bounded bibliographic metadata", async () => {
		getJsonMock.mockResolvedValue({ message: { items: [{
			DOI: "10.1000/chemistry",
			title: ["A chemistry study"],
			author: [{ given: "Ada", family: "Lovelace" }],
			published: { "date-parts": [[2024, 1, 2]] },
			"container-title": ["Journal of Chemistry"],
			"is-referenced-by-count": 7,
		}] } });
		const works = await searchCrossrefWorks("green chemistry", 5, 2020, getJsonMock);
		expect(works[0]).toMatchObject({ doi: "10.1000/chemistry", title: "A chemistry study", year: 2024, citationCount: 7 });
		const url = getJsonMock.mock.calls[0]![0];
		expect(url.searchParams.get("query.bibliographic")).toBe("green chemistry");
		expect(url.searchParams.get("filter")).toBe("from-pub-date:2020-01-01");
	});

	it("uses the single-work endpoint for a DOI", async () => {
		getJsonMock.mockResolvedValue({ message: { DOI: "10.1000/chemistry", title: ["A chemistry study"] } });
		expect(await searchCrossrefWorks("10.1000/chemistry", 5, undefined, getJsonMock)).toHaveLength(1);
		const url = getJsonMock.mock.calls[0]![0];
		expect(url.pathname).toBe("/works/10.1000%2Fchemistry");
	});
});
