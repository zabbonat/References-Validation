/**
 * DBLP API Service
 * Searches for publications using the DBLP API (JSON)
 * No API key required. Covers CS conferences, journals, and workshops.
 * Used as a FALLBACK source alongside arXiv.
 */

import type { ServiceSearchOutcome } from './SourceStatus';
import { getBrowserCorsProxyUrl } from './ProxyConfig';

export interface DblpResult {
    key: string;         // DBLP internal key
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    type: string;        // e.g., "Conference and Workshop Papers", "Journal Articles"
    doi: string | null;
    url: string;         // DBLP record URL
    eeUrl: string;       // Electronic edition URL (publisher/DOI link)
}

/**
 * Simple title similarity for best-match selection
 */
const titleSimilarity = (a: string, b: string): number => {
    const clean = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, '').trim();
    const ca = clean(a);
    const cb = clean(b);
    if (ca === cb) return 100;
    const wordsA = new Set(ca.split(/\s+/));
    const wordsB = new Set(cb.split(/\s+/));
    let overlap = 0;
    for (const w of wordsA) { if (wordsB.has(w)) overlap++; }
    const maxLen = Math.max(wordsA.size, wordsB.size);
    return maxLen > 0 ? Math.round((overlap / maxLen) * 100) : 0;
};

/**
 * Extract DOI from a DBLP "ee" (electronic edition) URL
 * e.g., "https://doi.org/10.1145/12345" → "10.1145/12345"
 */
const extractDoiFromEe = (ee: string | string[] | undefined): string | null => {
    if (!ee) return null;
    const urls = Array.isArray(ee) ? ee : [ee];
    for (const url of urls) {
        const match = url.match(/doi\.org\/(10\.\d{4,9}\/[^\s,;]+)/i);
        if (match) return match[1];
    }
    return null;
};

/**
 * Normalize DBLP author format.
 * DBLP authors can be either strings or objects with a "text" field.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const normalizeAuthors = (authorData: any): string[] => {
    if (!authorData) return [];
    const authors = Array.isArray(authorData) ? authorData : [authorData];
    return authors.map((a: unknown) => {
        let name = '';
        if (typeof a === 'string') name = a;
        else if (typeof a === 'object' && a !== null && 'text' in a) name = (a as { text: string }).text;
        else name = String(a);
        
        // Remove DBLP disambiguation digits (e.g., "Diletta Abbonato 0001" -> "Diletta Abbonato")
        return name.replace(/\s+\d{4}$/, '').trim();
    }).filter((name: string) => name.length > 0);
};

const DBLP_TIMEOUT_MS = 8000;

let dblpAntiBotWarned = false;

const fetchWithTimeout = async (url: string, init: RequestInit, timeoutMs: number): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
};

const isAntiBotHtmlResponse = (response: Response, bodyText: string): boolean => {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const trimmed = bodyText.trimStart();
    if (response.status === 202 && (contentType.includes('text/html') || trimmed.startsWith('<'))) {
        return true;
    }
    if (
        trimmed.startsWith('<!doctype') ||
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html') ||
        bodyText.includes('Making sure you&#39;re not a bot') ||
        bodyText.includes("Making sure you're not a bot") ||
        bodyText.includes('/.within.website/')
    ) {
        return true;
    }
    return false;
};

/**
 * Search DBLP for a paper by title, returning both the best match and explicit API status.
 * Detects DBLP's Anubis anti-bot HTML challenge (HTTP 202 / text/html) cleanly without throwing
 * JSON parse errors, and enforces a strict request timeout.
 */
export const searchDblpWithStatus = async (
    title: string,
    expectedYear?: string
): Promise<ServiceSearchOutcome<DblpResult>> => {
    try {
        const encodedQuery = encodeURIComponent(title);
        const directApiUrl = `https://dblp.org/search/publ/api?q=${encodedQuery}&format=json&h=5`;
        const browserProxyBase = getBrowserCorsProxyUrl();
        const apiUrl = browserProxyBase
            ? `${browserProxyBase}/dblp?q=${encodedQuery}&format=json&h=5`
            : directApiUrl;

        const response = await fetchWithTimeout(
            apiUrl,
            { headers: { Accept: 'application/json' } },
            DBLP_TIMEOUT_MS
        );

        if (!response.ok) {
            if (response.status === 429) {
                console.warn('DBLP API rate limit reached (HTTP 429)');
                return {
                    data: null,
                    status: { status: 'rate_limited', httpStatus: 429, message: 'Rate limit reached' }
                };
            }
            console.warn(`DBLP API returned ${response.status}`);
            return {
                data: null,
                status: { status: 'error', httpStatus: response.status, message: `HTTP ${response.status}` }
            };
        }

        const rawText = await response.text();
        if (isAntiBotHtmlResponse(response, rawText)) {
            if (!dblpAntiBotWarned) {
                dblpAntiBotWarned = true;
                console.warn(`DBLP blocked by anti-bot challenge (HTTP ${response.status} HTML)`);
            }
            return {
                data: null,
                status: {
                    status: 'error',
                    httpStatus: response.status,
                    message: 'Blocked by anti-bot challenge'
                }
            };
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let data: any;
        try {
            data = JSON.parse(rawText);
        } catch {
            console.warn(`DBLP returned non-JSON response (HTTP ${response.status})`);
            return {
                data: null,
                status: {
                    status: 'error',
                    httpStatus: response.status,
                    message: 'Invalid non-JSON response'
                }
            };
        }
        const hits = data?.result?.hits?.hit;

        if (!hits || !Array.isArray(hits) || hits.length === 0) {
            return { data: null, status: { status: 'not_found', httpStatus: response.status } };
        }

        // Pick the best match by title similarity + year preference
        let bestHit = hits[0];
        let bestScore = -1;

        for (const hit of hits) {
            const info = hit.info;
            if (!info?.title) continue;

            // DBLP titles sometimes end with a trailing period — strip it
            const hitTitle = info.title.replace(/\.\s*$/, '');
            let score = titleSimilarity(title, hitTitle);

            // Boost score if year matches expected
            const hitYear = info.year ? parseInt(info.year) : null;
            if (expectedYear && hitYear) {
                if (hitYear.toString() === expectedYear) {
                    score += 20;
                } else if (Math.abs(hitYear - parseInt(expectedYear)) === 1) {
                    score += 5;
                }
            }

            if (score > bestScore) {
                bestScore = score;
                bestHit = hit;
            }
        }

        const info = bestHit.info;
        if (!info?.title) {
            return { data: null, status: { status: 'not_found', httpStatus: response.status } };
        }

        const hitTitle = info.title.replace(/\.\s*$/, '');
        const authors = normalizeAuthors(info.authors?.author);
        const year = info.year ? parseInt(info.year) : null;
        const doi = extractDoiFromEe(info.ee);

        // Get the best URL — prefer DOI, then ee, then DBLP record
        const eeUrl = Array.isArray(info.ee) ? info.ee[0] : (info.ee || '');

        return {
            data: {
                key: info.key || bestHit['@id'] || '',
                title: hitTitle,
                authors,
                year,
                venue: info.venue || '',
                type: info.type || '',
                doi,
                url: info.url || `https://dblp.org/rec/${info.key || ''}`,
                eeUrl: eeUrl || ''
            },
            status: { status: 'ok', httpStatus: response.status }
        };
    } catch (error) {
        const isTimeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
        if (isTimeout) {
            console.warn(`DBLP search timed out after ${DBLP_TIMEOUT_MS}ms`);
            return {
                data: null,
                status: { status: 'error', message: 'Request timed out' }
            };
        }
        console.error('DBLP search failed:', error);
        return {
            data: null,
            status: { status: 'error', message: error instanceof Error ? error.message : 'Network error' }
        };
    }
};

/**
 * Search DBLP for a paper by title.
 * @param title - The paper title to search for
 * @param expectedYear - Optional expected year to prefer the correct version
 * @returns The best matching paper or null
 */
export const searchDblp = async (title: string, expectedYear?: string): Promise<DblpResult | null> => {
    const outcome = await searchDblpWithStatus(title, expectedYear);
    return outcome.data;
};

// ===== CITATION FORMATTERS =====

/**
 * Format a DBLP result to APA citation
 */
export const formatDblpAPA = (paper: DblpResult): string => {
    const authors = paper.authors.map((name, idx) => {
        const parts = name.split(' ');
        const lastName = parts.pop() || '';
        const initials = parts.map(p => p[0] + '.').join(' ');
        return idx === paper.authors.length - 1 && paper.authors.length > 1
            ? `& ${lastName}, ${initials}`
            : `${lastName}, ${initials}`;
    }).join(', ');

    const year = paper.year || 'n.d.';
    const doi = paper.doi ? `https://doi.org/${paper.doi}` : '';

    let citation = `${authors} (${year}). ${paper.title}.`;
    if (paper.venue) {
        citation += ` ${paper.venue}.`;
    }
    if (doi) {
        citation += ` ${doi}`;
    } else if (paper.eeUrl) {
        citation += ` ${paper.eeUrl}`;
    }
    return citation;
};

/**
 * Format a DBLP result to MLA citation
 */
export const formatDblpMLA = (paper: DblpResult): string => {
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
    const doi = paper.doi ? `https://doi.org/${paper.doi}` : (paper.eeUrl || '');

    let citation = authorsStr ? `${authorsStr} ` : '';
    citation += `"${paper.title}."`;
    if (paper.venue) citation += ` ${paper.venue},`;
    citation += ` ${year}.`;
    if (doi) citation += ` ${doi}.`;

    return citation;
};

/**
 * Format a DBLP result to ISO 690 citation
 */
export const formatDblpISO690 = (paper: DblpResult): string => {
    const authors = paper.authors.map(a => a.toUpperCase()).join('; ');
    const year = paper.year || 'n.d.';
    const doi = paper.doi ? `https://doi.org/${paper.doi}` : (paper.eeUrl || '');

    let citation = authors ? `${authors}. ` : '';
    citation += `${paper.title}.`;
    if (paper.venue) citation += ` ${paper.venue},`;
    citation += ` ${year}.`;
    if (doi) citation += ` ${doi}`;

    return citation;
};

/**
 * Generate BibTeX from a DBLP result
 */
export const generateDblpBibTeX = (paper: DblpResult): string => {
    const authors = paper.authors.join(' and ');
    const year = paper.year || 'n.d.';
    const firstAuthor = paper.authors[0]?.split(' ').pop() || 'Unknown';
    const cleanTitle = paper.title.split(' ')[0].replace(/[^a-zA-Z0-9]/g, '');
    const id = `${firstAuthor}${year}${cleanTitle}`;

    // Use appropriate BibTeX type based on DBLP type
    const isConference = paper.type.toLowerCase().includes('conference') || paper.type.toLowerCase().includes('workshop');
    const bibType = isConference ? 'inproceedings' : 'article';
    const venueField = isConference ? 'booktitle' : 'journal';

    let bib = `@${bibType}{${id},
  title={${paper.title}},
  author={${authors}},
  year={${year}}`;

    if (paper.venue) bib += `,\n  ${venueField}={${paper.venue}}`;
    if (paper.doi) bib += `,\n  doi={${paper.doi}}`;

    bib += `\n}`;
    return bib;
};
