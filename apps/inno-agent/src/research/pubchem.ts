import { getResearchJson } from "./http-json.js";

const PUBCHEM_PROPERTIES = [
	"MolecularFormula",
	"MolecularWeight",
	"ExactMass",
	"MonoisotopicMass",
	"IUPACName",
	"InChIKey",
	"CanonicalSMILES",
	"IsomericSMILES",
	"XLogP",
	"TPSA",
	"HBondDonorCount",
	"HBondAcceptorCount",
].join(",");

export type PubChemNamespace = "name" | "cid" | "inchikey" | "formula";

export interface PubChemCompound {
	cid: number;
	molecularFormula?: string;
	molecularWeight?: number;
	exactMass?: number;
	monoisotopicMass?: number;
	iupacName?: string;
	inchiKey?: string;
	canonicalSmiles?: string;
	isomericSmiles?: string;
	xlogp?: number;
	tpsa?: number;
	hBondDonorCount?: number;
	hBondAcceptorCount?: number;
	source: string;
}

function optionalString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export async function lookupPubChemCompound(
	query: string,
	namespace: PubChemNamespace,
	fetchJson: (url: URL) => Promise<unknown> = getResearchJson,
): Promise<PubChemCompound | null> {
	const normalized = query.trim();
	if (!normalized || normalized.length > 500) throw new Error("Compound query must contain 1-500 characters");
	if (namespace === "cid" && !/^\d+$/.test(normalized)) throw new Error("CID must be a positive integer");
	const url = new URL(`https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/${namespace}/${encodeURIComponent(normalized)}/property/${PUBCHEM_PROPERTIES}/JSON`);
	let payload: unknown;
	try {
		payload = await fetchJson(url);
	} catch (error) {
		const statusCode = (error as { statusCode?: unknown } | null)?.statusCode;
		if (statusCode === 404) return null;
		throw error;
	}
	if (!payload || typeof payload !== "object") throw new Error("PubChem response is malformed");
	const table = (payload as { PropertyTable?: { Properties?: unknown } }).PropertyTable;
	const row = Array.isArray(table?.Properties) ? table.Properties[0] : undefined;
	if (!row || typeof row !== "object") return null;
	const value = row as Record<string, unknown>;
	const cid = optionalNumber(value.CID);
	if (!cid) throw new Error("PubChem response is missing CID");
	return {
		cid,
		...(optionalString(value.MolecularFormula) ? { molecularFormula: optionalString(value.MolecularFormula) } : {}),
		...(optionalNumber(value.MolecularWeight) !== undefined ? { molecularWeight: optionalNumber(value.MolecularWeight) } : {}),
		...(optionalNumber(value.ExactMass) !== undefined ? { exactMass: optionalNumber(value.ExactMass) } : {}),
		...(optionalNumber(value.MonoisotopicMass) !== undefined ? { monoisotopicMass: optionalNumber(value.MonoisotopicMass) } : {}),
		...(optionalString(value.IUPACName) ? { iupacName: optionalString(value.IUPACName) } : {}),
		...(optionalString(value.InChIKey) ? { inchiKey: optionalString(value.InChIKey) } : {}),
		...(optionalString(value.CanonicalSMILES ?? value.ConnectivitySMILES) ? { canonicalSmiles: optionalString(value.CanonicalSMILES ?? value.ConnectivitySMILES) } : {}),
		...(optionalString(value.IsomericSMILES ?? value.SMILES) ? { isomericSmiles: optionalString(value.IsomericSMILES ?? value.SMILES) } : {}),
		...(optionalNumber(value.XLogP) !== undefined ? { xlogp: optionalNumber(value.XLogP) } : {}),
		...(optionalNumber(value.TPSA) !== undefined ? { tpsa: optionalNumber(value.TPSA) } : {}),
		...(optionalNumber(value.HBondDonorCount) !== undefined ? { hBondDonorCount: optionalNumber(value.HBondDonorCount) } : {}),
		...(optionalNumber(value.HBondAcceptorCount) !== undefined ? { hBondAcceptorCount: optionalNumber(value.HBondAcceptorCount) } : {}),
		source: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
	};
}
