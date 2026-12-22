import { request } from "undici";

const JSON_LIMIT_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export class ResearchApiError extends Error {
	constructor(
		message: string,
		readonly statusCode?: number,
	) {
		super(message);
		this.name = "ResearchApiError";
	}
}

/** Fixed-endpoint JSON GET with no redirects, bounded time and response size. */
export async function getResearchJson(url: URL): Promise<unknown> {
	const response = await request(url, {
		method: "GET",
		headers: {
			accept: "application/json",
			"user-agent": "InnoAgent-Chemistry/0.7",
		},
		headersTimeout: REQUEST_TIMEOUT_MS,
		bodyTimeout: REQUEST_TIMEOUT_MS,
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of response.body) {
		size += chunk.length;
		if (size > JSON_LIMIT_BYTES) {
			response.body.destroy();
			throw new ResearchApiError("Research API response exceeded the size limit");
		}
		chunks.push(Buffer.from(chunk));
	}
	const text = Buffer.concat(chunks).toString("utf8");
	if (response.statusCode < 200 || response.statusCode >= 300) {
		throw new ResearchApiError(`Research API returned HTTP ${response.statusCode}`, response.statusCode);
	}
	try {
		return JSON.parse(text) as unknown;
	} catch {
		throw new ResearchApiError("Research API returned invalid JSON");
	}
}
