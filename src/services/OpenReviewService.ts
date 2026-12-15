/**
 * OpenReview API Service
 * Searches conference & workshop papers (NeurIPS, ICLR, ICML, TMLR, COLM, CoRL, DBLP-synced records)
 * via OpenReview API v2 (/notes/search), routed through the dedicated Cloudflare Worker CORS proxy in browsers.
 */

import type { ServiceSearchOutcome } from './SourceStatus';
import { getBrowserCorsProxyUrl } from './ProxyConfig';

export interface OpenReviewResult {
    id: string;
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    url: string;
    pdfUrl?: string;
    rawBibtex?: string;
}

const OPENREVIEW_TIMEOUT_MS = 8000;

const unwrapField = <T>(field: unknown): T | undefined => {
    if (field === null || field === undefined) return undefined;
    if (typeof field === 'object' && 'value' in (field as Record<string, unknown>)) {
        return (field as { value: T }).value;
    }
    return field as T;
};

const titleSimilarity = (a: string, b: string): number => {
    const clean = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, '').trim();
    const ca = clean(a);
    const cb = clean(b);
    if (!ca || !cb) return 0;
    if (ca === cb) return 100;
    const wordsA = new Set(ca.split(/\s+/));
    const wordsB = new Set(cb.split(/\s+/));
    let overlap = 0;
    for (const w of wordsA) {
        if (wordsB.has(w)) overlap++;
    }
    const maxLen = Math.max(wordsA.size, wordsB.size);
    return maxLen > 0 ? Math.round((overlap / maxLen) * 100) : 0;
};

const fetchWithTimeout = async (url: string, timeoutMs: number): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: controller.signal
        });
    } finally {
        clearTimeout(timer);
    }
};

export const searchOpenReviewWithStatus = async (
    title: string,
    expectedYear?: string
): Promise<ServiceSearchOutcome<OpenReviewResult>> => {
    try {
        const cleanTitle = title.replace(/["'()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
        if (cleanTitle.length < 6) {
            return { data: null, status: { status: 'not_found' } };
        }

        const params = new URLSearchParams({
            term: `"${cleanTitle}"`,
            content: 'title',
            source: 'forum',
            limit: '5'
        });

        const proxyBase = getBrowserCorsProxyUrl();
        const apiUrl = proxyBase
            ? `${proxyBase}/openreview?${params.toString()}`
            : `https://api2.openreview.net/notes/search?${params.toString()}`;

        const response = await fetchWithTimeout(apiUrl, OPENREVIEW_TIMEOUT_MS);
        if (!response.ok) {
            if (response.status === 429) {
                return {
                    data: null,
                    status: { status: 'rate_limited', httpStatus: 429, message: 'Rate limit reached' }
                };
            }
            return {
                data: null,
                status: { status: 'error', httpStatus: response.status, message: `HTTP ${response.status}` }
            };
        }

        const payload = (await response.json()) as { notes?: Array<Record<string, unknown>> };
        const notes = payload.notes || [];
        if (notes.length === 0) {
            return { data: null, status: { status: 'not_found', httpStatus: response.status } };
        }

        let best: OpenReviewResult | null = null;
        let bestScore = -1;

        for (const note of notes) {
            const content = (note.content as Record<string, unknown> | undefined) || {};
            const noteTitle = (unwrapField<string>(content.title) || '').replace(/\s+/g, ' ').trim();
            if (!noteTitle) continue;

            const rawAuthors = unwrapField<string[]>(content.authors) || [];
            const authors = Array.isArray(rawAuthors)
                ? rawAuthors.map(a => String(a || '').trim()).filter(a => a.length > 0)
                : [];

            const rawVenue = (unwrapField<string>(content.venue) || '').trim();
            const venueYearMatch = rawVenue.match(/\b(19|20)\d{2}\b/);
            const timestamp = (typeof note.pdate === 'number' ? note.pdate : undefined) ??
                (typeof note.cdate === 'number' ? note.cdate : undefined);
            const fallbackYear = timestamp ? new Date(timestamp).getUTCFullYear() : null;
            const year = venueYearMatch ? parseInt(venueYearMatch[0], 10) : fallbackYear;

            let score = titleSimilarity(title, noteTitle);
            if (authors.length > 0) score += 5;
            if (expectedYear && year) {
                if (String(year) === expectedYear) score += 20;
                else if (Math.abs(year - parseInt(expectedYear, 10)) === 1) score += 5;
            }

            const forumId = String(note.forum || note.id || '').trim();
            if (!forumId) continue;

            const rawPdf = unwrapField<string>(content.pdf);
            const pdfUrl = rawPdf
                ? (rawPdf.startsWith('http') ? rawPdf : `https://openreview.net${rawPdf}`)
                : undefined;

            if (score > bestScore) {
                bestScore = score;
                best = {
                    id: forumId,
                    title: noteTitle,
                    authors,
                    year,
                    venue: rawVenue || 'OpenReview',
                    url: `https://openreview.net/forum?id=${encodeURIComponent(forumId)}`,
                    pdfUrl,
                    rawBibtex: unwrapField<string>(content._bibtex)
                };
            }
        }

        if (!best) {
            return { data: null, status: { status: 'not_found', httpStatus: response.status } };
        }

        return { data: best, status: { status: 'ok', httpStatus: response.status } };
    } catch (error) {
        const isTimeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
        return {
            data: null,
            status: {
                status: 'error',
                message: isTimeout ? 'Request timed out' : (error instanceof Error ? error.message : 'Network error')
            }
        };
    }
};

export const formatOpenReviewAPA = (paper: OpenReviewResult): string => {
    const authors = paper.authors.map((name, idx) => {
        const parts = name.trim().split(/\s+/);
        const lastName = parts.pop() || '';
        const initials = parts.map(p => (p[0] ? `${p[0]}.` : '')).filter(Boolean).join(' ');
        const formatted = initials ? `${lastName}, ${initials}` : lastName;
        return idx === paper.authors.length - 1 && paper.authors.length > 1 ? `& ${formatted}` : formatted;
    }).join(', ');

    const year = paper.year || 'n.d.';
    let citation = authors ? `${authors} (${year}). ${paper.title}.` : `${paper.title} (${year}).`;
    if (paper.venue) citation += ` ${paper.venue}.`;
    citation += ` ${paper.url}`;
    return citation;
};

export const formatOpenReviewMLA = (paper: OpenReviewResult): string => {
    let authorsStr = '';
    if (paper.authors.length === 1) authorsStr = paper.authors[0];
    else if (paper.authors.length === 2) authorsStr = `${paper.authors[0]} and ${paper.authors[1]}`;
    else if (paper.authors.length > 2) authorsStr = `${paper.authors[0]}, et al`;
    if (authorsStr && !authorsStr.endsWith('.')) authorsStr += '.';

    const year = paper.year || 'n.d.';
    let citation = authorsStr ? `${authorsStr} ` : '';
    citation += `"${paper.title}."`;
    if (paper.venue) citation += ` ${paper.venue},`;
    citation += ` ${year}, ${paper.url}.`;
    return citation;
};

export const formatOpenReviewISO690 = (paper: OpenReviewResult): string => {
    const authors = paper.authors.map(a => a.toUpperCase()).join('; ');
    const year = paper.year || 'n.d.';
    let citation = authors ? `${authors}. ` : '';
    citation += `${paper.title}.`;
    if (paper.venue) citation += ` ${paper.venue},`;
    citation += ` ${year}. Available from: ${paper.url}`;
    return citation;
};

export const generateOpenReviewBibTeX = (paper: OpenReviewResult): string => {
    if (paper.rawBibtex && paper.rawBibtex.trim().startsWith('@')) {
        return paper.rawBibtex.trim();
    }
    const authors = paper.authors.join(' and ');
    const year = paper.year || 'n.d.';
    const firstAuthor = paper.authors[0]?.split(/\s+/).pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'OpenReview';
    const cleanWord = paper.title.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9]/g, '') || 'Paper';
    const key = `${firstAuthor}${year}${cleanWord}`;

    return `@inproceedings{${key},
  title={${paper.title}},
  author={${authors}},
  booktitle={${paper.venue || 'OpenReview'}},
  year={${year}},
  url={${paper.url}}
}`;
};
