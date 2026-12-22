import { beforeEach, describe, expect, it, vi } from "vitest";

const lookupMock = vi.hoisted(() => vi.fn());
const searchMock = vi.hoisted(() => vi.fn());
vi.mock("../research/pubchem.js", () => ({ lookupPubChemCompound: lookupMock }));
vi.mock("../research/crossref.js", () => ({ searchCrossrefWorks: searchMock }));

import { analyzeMolecule, createChemistryTools } from "./chemistry-tools.js";

function execute(name: string, params: Record<string, unknown>) {
	const tool = createChemistryTools().find((item) => item.name === name)!;
	return (tool.execute as (...args: any[]) => Promise<any>)(params, { callId: "call-1" }, { abortSignal: undefined });
}

beforeEach(() => {
	lookupMock.mockReset();
	searchMock.mockReset();
});

describe("RDKit molecule analysis", () => {
	it("canonicalizes ethanol and releases WASM molecules", async () => {
		const result = await analyzeMolecule("OCC", true);
		expect(result.canonicalSmiles).toBe("CCO");
		expect(result.inchiKey).toBe("LFQSCWFLJHTTHZ-UHFFFAOYSA-N");
		expect(result.atomCount).toBe(3);
		expect(result.descriptors.amw).toBeCloseTo(46.069, 2);
		expect(result.svg).toContain("<svg");
	});

	it("rejects invalid SMILES", async () => {
		await expect(analyzeMolecule("not-a-smiles")).rejects.toThrow("could not parse");
	});
});

describe("chemistry research tools", () => {
	it("returns PubChem metadata with its source", async () => {
		lookupMock.mockResolvedValue({ cid: 2244, molecularFormula: "C9H8O4", source: "https://pubchem.ncbi.nlm.nih.gov/compound/2244" });
		const result = await execute("chemistry_compound_lookup", { query: "aspirin" });
		expect(result.isError).not.toBe(true);
		expect(result.details.compound.cid).toBe(2244);
		expect(lookupMock).toHaveBeenCalledWith("aspirin", "name");
	});

	it("returns Crossref works and supports dilution arithmetic", async () => {
		searchMock.mockResolvedValue([{ doi: "10.1000/example", title: "Example", authors: [], url: "https://doi.org/10.1000%2Fexample", source: "Crossref" }]);
		const literature = await execute("chemistry_literature_search", { query: "catalysis", rows: 3 });
		expect(literature.details.count).toBe(1);
		const dilution = await execute("chemistry_dilution_calculator", { stockConcentration: 2, targetConcentration: 0.5, finalVolume: 100 });
		expect(dilution.details.stockVolume).toBe(25);
		expect(dilution.details.diluentVolume).toBe(75);
		const invalid = await execute("chemistry_dilution_calculator", { stockConcentration: 1, targetConcentration: 2, finalVolume: 100 });
		expect(invalid.isError).toBe(true);
	});
});
