/**
 * Semantic Scholar API Service
 * Searches for papers using the Semantic Scholar Academic Graph API
 * Rate limit: shared pool without API key (prone to HTTP 429); dedicated quota with x-api-key header.
 */

import type { ServiceSearchOutcome } from './SourceStatus';
import { getBrowserCorsProxyUrl } from './ProxyConfig';

export const S2_API_KEY_STORAGE_KEY = 'checkifexist_s2_api_key';

export interface SemanticScholarResult {
    paperId: string;
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    externalIds?: {
        DOI?: string;
    };
    url: string;
    citationCount?: number;
    isRetracted?: boolean;
}

interface SemanticScholarPaper {
    paperId: string;
    title: string;
    authors: { name: string }[];
    year: number | null;
    venue: string;
    externalIds?: {
        DOI?: string;
    };
    url: string;
    citationCount?: number;
}

interface SemanticScholarResponse {
    total: number;
    data: SemanticScholarPaper[];
}

/**
 * Resolve an optional Semantic Scholar API key without hardcoding secrets in the static client bundle.
 * Priority: explicit argument > Node.js env (S2_API_KEY / SEMANTIC_SCHOLAR_API_KEY) >
 * browser localStorage (user-supplied key) > Vite env (local self-hosting only).
 */
export const getSemanticScholarApiKey = (explicitKey?: string): string | undefined => {
    if (explicitKey?.trim()) return explicitKey.trim();

    // Node.js runtime (MCP server, CLI/evaluation scripts)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nodeEnv = (globalThis as any)?.process?.env;
    const envKey: string | undefined = nodeEnv?.S2_API_KEY || nodeEnv?.SEMANTIC_SCHOLAR_API_KEY;
    if (envKey?.trim()) return envKey.trim();

    // Browser runtime (optional user-configured key stored locally)
    try {
        if (typeof localStorage !== 'undefined') {
            const stored = localStorage.getItem(S2_API_KEY_STORAGE_KEY);
            if (stored?.trim()) return stored.trim();
        }
    } catch {
        // Ignore storage access errors
    }

    // Local Vite dev/self-hosted builds (never commit keys to public repos)
    const viteKey: string | undefined = typeof import.meta !== 'undefined'
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? (import.meta as any).env?.VITE_S2_API_KEY
        : undefined;
    if (viteKey?.trim()) return viteKey.trim();

    return undefined;
};

/**
 * Simple title similarity for best-match selection
 */
const titleSimilarity = (a: string, b: string): number => {
    const clean = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, '').trim();
    const ca = clean(a);
    const cb = clean(b);
    if (ca === cb) return 100;
    // Word overlap ratio
    const wordsA = new Set(ca.split(/\s+/));
    const wordsB = new Set(cb.split(/\s+/));
    let overlap = 0;
    for (const w of wordsA) { if (wordsB.has(w)) overlap++; }
    const maxLen = Math.max(wordsA.size, wordsB.size);
    return maxLen > 0 ? Math.round((overlap / maxLen) * 100) : 0;
};

/**
 * Search Semantic Scholar for a paper by title, returning both the best match and explicit API status.
 * Note: Semantic Scholar Academic Graph API does not offer an `isRetracted` field; retraction alerts
 * are obtained from CrossRef (`update-to` / `is-retracted-by`) and OpenAlex (`is_retracted`), plus
 * title-based heuristics here.
 */
export const searchSemanticScholarWithStatus = async (
    title: string,
    expectedYear?: string,
    apiKey?: string
): Promise<ServiceSearchOutcome<SemanticScholarResult>> => {
    try {
        const encodedQuery = encodeURIComponent(title);
        const fields = 'paperId,title,authors,year,venue,externalIds,url,citationCount';
        const apiUrl = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodedQuery}&limit=5&fields=${fields}`;

        const headers: Record<string, string> = {
            'Accept': 'application/json'
        };
        const resolvedApiKey = getSemanticScholarApiKey(apiKey);
        if (resolvedApiKey) {
            headers['x-api-key'] = resolvedApiKey;
        }

        let response: Response;
        try {
            response = await fetch(apiUrl, { headers });
        } catch (directErr) {
            // Semantic Scholar omits Access-Control-Allow-Origin on HTTP 429 responses,
            // causing browsers to throw a CORS TypeError instead of exposing status 429.
            const browserProxyBase = getBrowserCorsProxyUrl();
            if (!browserProxyBase) {
                throw directErr;
            }
            const proxyUrl = `${browserProxyBase}/s2/paper/search?query=${encodedQuery}&limit=5&fields=${fields}`;
            response = await fetch(proxyUrl, { headers });
        }

        if (!response.ok) {
            if (response.status === 429) {
                console.warn('Semantic Scholar rate limit reached (HTTP 429)');
                return {
                    data: null,
                    status: { status: 'rate_limited', httpStatus: 429, message: 'Rate limit reached' }
                };
            }
            console.warn(`Semantic Scholar API error (HTTP ${response.status})`);
            return {
                data: null,
                status: { status: 'error', httpStatus: response.status, message: `HTTP ${response.status}` }
            };
        }

        const data: SemanticScholarResponse = await response.json();

        if (data.data && data.data.length > 0) {
            // Pick the best match by title similarity + year preference
            let bestPaper = data.data[0];
            let bestScore = -1;

            for (const paper of data.data) {
                let score = titleSimilarity(title, paper.title);

                // Boost score if year matches expected
                if (expectedYear && paper.year) {
                    if (paper.year.toString() === expectedYear) {
                        score += 20; // Strong boost for exact year match
                    } else if (Math.abs(paper.year - parseInt(expectedYear)) === 1) {
                        score += 5; // Small boost for ±1 year (preprint/published)
                    }
                }

                if (score > bestScore) {
                    bestScore = score;
                    bestPaper = paper;
                }
            }

            return {
                data: {
                    paperId: bestPaper.paperId,
                    title: bestPaper.title,
                    authors: (bestPaper.authors || []).map(a => a.name),
                    year: bestPaper.year,
                    venue: bestPaper.venue || '',
                    externalIds: bestPaper.externalIds,
                    url: bestPaper.url || `https://www.semanticscholar.org/paper/${bestPaper.paperId}`,
                    citationCount: bestPaper.citationCount,
                    isRetracted: bestPaper.title.toLowerCase().includes('retract') || bestPaper.title.toLowerCase().includes('withdraw')
                },
                status: { status: 'ok', httpStatus: response.status }
            };
        }

        return {
            data: null,
            status: { status: 'not_found', httpStatus: response.status }
        };
    } catch (error) {
        console.error('Semantic Scholar search failed:', error);
        return {
            data: null,
            status: {
                status: 'error',
                message: error instanceof Error ? error.message : 'Network error'
            }
        };
    }
};

/**
 * Search Semantic Scholar for a paper by title
 * @param title - The paper title to search for
 * @param expectedYear - Optional expected year to prefer the correct version (preprint vs published)
 * @param apiKey - Optional Semantic Scholar API key
 * @returns The best matching paper or null
 */
export const searchSemanticScholar = async (
    title: string,
    expectedYear?: string,
    apiKey?: string
): Promise<SemanticScholarResult | null> => {
    const outcome = await searchSemanticScholarWithStatus(title, expectedYear, apiKey);
    return outcome.data;
};

/**
 * Format a Semantic Scholar result to APA citation
 */
export const formatSemanticScholarAPA = (paper: SemanticScholarResult): string => {
    const authors = paper.authors.map((name, idx) => {
        const parts = name.split(' ');
        const lastName = parts.pop() || '';
        const initials = parts.map(p => p[0] + '.').join(' ');
        return idx === paper.authors.length - 1 && paper.authors.length > 1
            ? `& ${lastName}, ${initials}`
            : `${lastName}, ${initials}`;
    }).join(', ');

    const year = paper.year || 'n.d.';
    const doi = paper.externalIds?.DOI ? `https://doi.org/${paper.externalIds.DOI}` : '';

    let citation = `${authors} (${year}). ${paper.title}.`;
    if (paper.venue) {
        citation += ` ${paper.venue}.`;
    }
    if (doi) {
        citation += ` ${doi}`;
    }
    return citation;
};

export const formatSemanticScholarMLA = (paper: SemanticScholarResult): string => {
    let authorsStr = '';
    const authors = paper.authors;
    if (authors.length === 1) {
        authorsStr = authors[0];
    } else if (authors.length === 2) {
        authorsStr = `${authors[0]} and ${authors[1]}`;
    } else if (authors.length > 2) {
        authorsStr = `${authors[0]}, et al`;
    }
    
    if (authorsStr && !authorsStr.endsWith('.')) authorsStr += '.';
    
    const year = paper.year || 'n.d.';
    const doi = paper.externalIds?.DOI ? `https://doi.org/${paper.externalIds.DOI}` : '';
    
    let citation = authorsStr ? `${authorsStr} ` : '';
    citation += `"${paper.title}."`;
    if (paper.venue) citation += ` ${paper.venue},`;
    citation += ` ${year}.`;
    if (doi) citation += ` ${doi}.`;
    
    return citation;
};

export const formatSemanticScholarISO690 = (paper: SemanticScholarResult): string => {
    const authors = paper.authors.map(a => a.toUpperCase()).join('; ');
    const year = paper.year || 'n.d.';
    const doi = paper.externalIds?.DOI ? `https://doi.org/${paper.externalIds.DOI}` : '';
    
    let citation = authors ? `${authors}. ` : '';
    citation += `${paper.title}.`;
    if (paper.venue) citation += ` ${paper.venue},`;
    citation += ` ${year}.`;
    if (doi) citation += ` ${doi}`;
    
    return citation;
};

/**
 * Generate BibTeX from a Semantic Scholar result
 */
export const generateSemanticScholarBibTeX = (paper: SemanticScholarResult): string => {
    const authors = paper.authors.join(' and ');
    const year = paper.year || 'n.d.';
    const firstAuthor = paper.authors[0]?.split(' ').pop() || 'Unknown';
    const cleanTitle = paper.title.split(' ')[0].replace(/[^a-zA-Z0-9]/g, '');
    const id = `${firstAuthor}${year}${cleanTitle}`;

    let bib = `@article{${id},
  title={${paper.title}},
  author={${authors}},
  year={${year}}`;

    if (paper.venue) bib += `,\n  journal={${paper.venue}}`;
    if (paper.externalIds?.DOI) bib += `,\n  doi={${paper.externalIds.DOI}}`;

    bib += `\n}`;
    return bib;
};
