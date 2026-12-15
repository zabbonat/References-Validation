/**
 * Open Library Book & Monograph Fallback Service
 * Resolves books, monographs, manuals, and non-DOI textbooks by ISBN or Title + Author
 * via the Open Library Search API (https://openlibrary.org/search.json, native CORS *).
 */

import type { ServiceSearchOutcome } from './SourceStatus';

export interface BookResult {
    key: string;
    title: string;
    authors: string[];
    year: number | null;
    publisher: string;
    isbn?: string;
    url: string;
}

interface OpenLibraryDoc {
    key?: string;
    title?: string;
    subtitle?: string;
    author_name?: string[];
    first_publish_year?: number;
    publish_year?: number[];
    isbn?: string[];
    publisher?: string[];
}

const BOOK_TIMEOUT_MS = 8000;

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

/**
 * Extract an explicit ISBN-13 or ISBN-10 from a citation string.
 */
export const extractIsbn = (text: string): string | null => {
    const explicitMatch = text.match(/\bISBN(?:-1[03])?\s*[:#]?\s*([0-9Xx -]{10,20})/i);
    const rawCandidate = explicitMatch
        ? explicitMatch[1]
        : (text.match(/\b(97[89][-\s]?\d{1,5}[-\s]?\d{1,7}[-\s]?\d{1,6}[-\s]?\d)\b/)?.[1] || null);
    if (!rawCandidate) return null;

    const cleaned = rawCandidate.replace(/[-\s]/g, '').toUpperCase();
    if (/^97[89]\d{10}$/.test(cleaned)) return cleaned;
    if (/^\d{9}[\dX]$/.test(cleaned)) return cleaned;
    return null;
};

const mapOpenLibraryDoc = (doc: OpenLibraryDoc, expectedYear?: string, queryTitle?: string): BookResult | null => {
    const rawBaseTitle = (doc.title || '').trim();
    if (!rawBaseTitle) return null;
    const strippedSeriesTitle = rawBaseTitle
        .replace(/\s*\([^)]*(?:series|statistics|edition|texts|monographs|library|collection|vol\.?|volume)[^)]*\)\s*$/i, '')
        .trim();
    const baseTitle =
        queryTitle && strippedSeriesTitle && titleSimilarity(queryTitle, strippedSeriesTitle) > titleSimilarity(queryTitle, rawBaseTitle)
            ? strippedSeriesTitle
            : rawBaseTitle;
    const fullTitle = doc.subtitle ? `${baseTitle}: ${doc.subtitle.trim()}` : baseTitle;
    const chosenTitle =
        queryTitle && doc.subtitle && titleSimilarity(queryTitle, fullTitle) > titleSimilarity(queryTitle, baseTitle)
            ? fullTitle
            : baseTitle;

    const authors = (doc.author_name || []).map(a => a.trim()).filter(Boolean);
    const years = doc.publish_year || [];
    let year: number | null = doc.first_publish_year ?? (years[0] || null);

    if (expectedYear) {
        const expNum = parseInt(expectedYear, 10);
        if (!isNaN(expNum)) {
            if (years.includes(expNum)) {
                year = expNum;
            } else {
                const closeYear = years.find(y => Math.abs(y - expNum) <= 1);
                if (closeYear) year = closeYear;
            }
        }
    }

    const publisher = (doc.publisher || []).find(p => p && p.trim().length > 0)?.trim() || 'Book / Monograph';
    const isbn = (doc.isbn || []).find(i => /^97[89]\d{10}$/.test(i)) || doc.isbn?.[0];
    const key = (doc.key || '').trim();
    const url = key
        ? `https://openlibrary.org${key.startsWith('/') ? key : `/${key}`}`
        : (isbn ? `https://openlibrary.org/isbn/${isbn}` : 'https://openlibrary.org');

    return {
        key: key || isbn || baseTitle,
        title: chosenTitle,
        authors,
        year,
        publisher,
        isbn,
        url
    };
};

export const resolveBookByIsbn = async (isbn: string, expectedYear?: string): Promise<BookResult | null> => {
    try {
        const clean = isbn.replace(/[-\s]/g, '').toUpperCase();
        const apiUrl = `https://openlibrary.org/search.json?isbn=${encodeURIComponent(clean)}&limit=3&fields=key,title,subtitle,author_name,first_publish_year,publish_year,isbn,publisher`;
        const response = await fetchWithTimeout(apiUrl, BOOK_TIMEOUT_MS);
        if (!response.ok) return null;
        const data = (await response.json()) as { docs?: OpenLibraryDoc[] };
        const first = data.docs?.[0];
        if (!first) return null;
        return mapOpenLibraryDoc(first, expectedYear, undefined);
    } catch {
        return null;
    }
};

export const searchBookWithStatus = async (
    title: string,
    expectedYear?: string,
    expectedAuthor?: string
): Promise<ServiceSearchOutcome<BookResult>> => {
    try {
        const cleanTitle = title.replace(/["'()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
        if (cleanTitle.length < 5) {
            return { data: null, status: { status: 'not_found' } };
        }

        const params = new URLSearchParams({
            title: cleanTitle,
            limit: '5',
            fields: 'key,title,subtitle,author_name,first_publish_year,publish_year,isbn,publisher'
        });
        if (expectedAuthor && expectedAuthor.trim().length > 1) {
            params.set('author', expectedAuthor.trim());
        }

        const apiUrl = `https://openlibrary.org/search.json?${params.toString()}`;
        const response = await fetchWithTimeout(apiUrl, BOOK_TIMEOUT_MS);

        if (!response.ok) {
            if (response.status === 429) {
                return { data: null, status: { status: 'rate_limited', httpStatus: 429, message: 'Rate limit reached' } };
            }
            return { data: null, status: { status: 'error', httpStatus: response.status, message: `HTTP ${response.status}` } };
        }

        const data = (await response.json()) as { docs?: OpenLibraryDoc[] };
        const docs = data.docs || [];
        if (docs.length === 0) {
            return { data: null, status: { status: 'not_found', httpStatus: response.status } };
        }

        let best: BookResult | null = null;
        let bestScore = -1;
        for (const doc of docs) {
            const mapped = mapOpenLibraryDoc(doc, expectedYear, title);
            if (!mapped) continue;
            let score = titleSimilarity(title, mapped.title);
            if (expectedYear && mapped.year) {
                if (String(mapped.year) === expectedYear) score += 20;
                else if (Math.abs(mapped.year - parseInt(expectedYear, 10)) <= 2) score += 8;
            }
            if (score > bestScore) {
                bestScore = score;
                best = mapped;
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

export const formatBookAPA = (book: BookResult): string => {
    const authors = book.authors.map((name, idx) => {
        const parts = name.trim().split(/\s+/);
        const lastName = parts.pop() || '';
        const initials = parts.map(p => (p[0] ? `${p[0]}.` : '')).filter(Boolean).join(' ');
        const formatted = initials ? `${lastName}, ${initials}` : lastName;
        return idx === book.authors.length - 1 && book.authors.length > 1 ? `& ${formatted}` : formatted;
    }).join(', ');

    const year = book.year || 'n.d.';
    let citation = authors ? `${authors} (${year}). ${book.title}.` : `${book.title} (${year}).`;
    if (book.publisher) citation += ` ${book.publisher}.`;
    if (book.isbn) citation += ` ISBN: ${book.isbn}.`;
    return citation;
};

export const formatBookMLA = (book: BookResult): string => {
    let authorsStr = '';
    if (book.authors.length === 1) authorsStr = book.authors[0];
    else if (book.authors.length === 2) authorsStr = `${book.authors[0]} and ${book.authors[1]}`;
    else if (book.authors.length > 2) authorsStr = `${book.authors[0]}, et al`;
    if (authorsStr && !authorsStr.endsWith('.')) authorsStr += '.';

    const year = book.year || 'n.d.';
    let citation = authorsStr ? `${authorsStr} ` : '';
    citation += `${book.title}.`;
    if (book.publisher) citation += ` ${book.publisher},`;
    citation += ` ${year}.`;
    return citation;
};

export const formatBookISO690 = (book: BookResult): string => {
    const authors = book.authors.map(a => a.toUpperCase()).join('; ');
    const year = book.year || 'n.d.';
    let citation = authors ? `${authors}. ` : '';
    citation += `${book.title}.`;
    if (book.publisher) citation += ` ${book.publisher},`;
    citation += ` ${year}.`;
    if (book.isbn) citation += ` ISBN ${book.isbn}.`;
    return citation;
};

export const generateBookBibTeX = (book: BookResult): string => {
    const authors = book.authors.join(' and ');
    const year = book.year || 'n.d.';
    const firstAuthor = book.authors[0]?.split(/\s+/).pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'Book';
    const cleanWord = book.title.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9]/g, '') || 'Edition';
    const key = `${firstAuthor}${year}${cleanWord}`;

    let bib = `@book{${key},
  title={${book.title}},
  author={${authors}},
  publisher={${book.publisher}},
  year={${year}}`;
    if (book.isbn) bib += `,\n  isbn={${book.isbn}}`;
    bib += `,\n  url={${book.url}}\n}`;
    return bib;
};
