/**
 * PubMed (NCBI E-utilities) Biomedical Reference Service
 * Queries NIH/NCBI PubMed (37M+ biomedical & life-sciences citations) with native browser CORS (*).
 * Provides official editorial notice detection: Retraction, Expression of Concern, and Erratum.
 */

import type { ServiceSearchOutcome } from './SourceStatus';

export interface PubMedResult {
    pmid: string;
    pmcid?: string;
    doi?: string;
    title: string;
    authors: string[];
    year: number | null;
    journal: string;
    volume?: string;
    issue?: string;
    pages?: string;
    url: string;
    isRetracted: boolean;
    hasExpressionOfConcern: boolean;
    hasErratum: boolean;
    editorialNotices: string[];
}

interface ESearchResponse {
    esearchresult?: {
        idlist?: string[];
    };
}

interface ESummaryArticleId {
    idtype?: string;
    value?: string;
}

interface ESummaryReference {
    refsource?: string;
    reftype?: string;
    pmid?: number | string;
}

interface ESummaryDoc {
    uid?: string;
    title?: string;
    source?: string;
    fulljournalname?: string;
    pubdate?: string;
    volume?: string;
    issue?: string;
    pages?: string;
    authors?: Array<{ name?: string }>;
    pubtype?: string[];
    references?: ESummaryReference[];
    articleids?: ESummaryArticleId[];
}

const PUBMED_TIMEOUT_MS = 8000;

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
 * Convert PubMed "Obokata H" or "Vacanti MP" into "H. Obokata" / "M. P. Vacanti"
 * so standard First Last / Last, First author matchers work consistently.
 */
const normalizePubMedAuthor = (raw: string): string => {
    const trimmed = raw.trim();
    const m = trimmed.match(/^(.+?)\s+([A-Z]{1,4})$/);
    if (!m) return trimmed;
    const surname = m[1].trim();
    const initials = m[2].split('').map(ch => `${ch}.`).join(' ');
    return `${initials} ${surname}`;
};

const parseESummaryDoc = (doc: ESummaryDoc): PubMedResult | null => {
    const pmid = String(doc.uid || '').trim();
    const cleanTitle = String(doc.title || '').replace(/^\[|\]\.?$/g, '').replace(/\.\s*$/, '').trim();
    if (!pmid || !cleanTitle) return null;

    const authors = (doc.authors || [])
        .map(a => normalizePubMedAuthor(String(a.name || '')))
        .filter(a => a.length > 0);

    const yearMatch = String(doc.pubdate || '').match(/\b(18|19|20)\d{2}\b/);
    const year = yearMatch ? parseInt(yearMatch[0], 10) : null;

    const ids = doc.articleids || [];
    const doi = ids.find(i => i.idtype === 'doi')?.value?.trim();
    const pmcid = ids.find(i => i.idtype === 'pmc')?.value?.trim();

    const pubtypes = (doc.pubtype || []).map(p => p.toLowerCase());
    const refs = doc.references || [];

    const isRetracted =
        pubtypes.some(p => p.includes('retracted publication') || p.includes('retraction of publication')) ||
        refs.some(r => /retraction in/i.test(String(r.reftype || '')));

    const hasExpressionOfConcern =
        pubtypes.some(p => p.includes('expression of concern')) ||
        refs.some(r => /expression of concern/i.test(String(r.reftype || '')));

    const hasErratum =
        pubtypes.some(p => p.includes('published erratum') || p.includes('corrected and republished')) ||
        refs.some(r => /erratum in/i.test(String(r.reftype || '')));

    const editorialNotices: string[] = [];
    for (const r of refs) {
        const rt = String(r.reftype || '');
        if (/retraction in|expression of concern|erratum in/i.test(rt)) {
            editorialNotices.push(`${rt}: ${r.refsource || `PMID ${r.pmid || ''}`}`.trim());
        }
    }

    return {
        pmid,
        pmcid,
        doi,
        title: cleanTitle,
        authors,
        year,
        journal: (doc.fulljournalname || doc.source || '').trim(),
        volume: doc.volume || undefined,
        issue: doc.issue || undefined,
        pages: doc.pages || undefined,
        url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
        isRetracted,
        hasExpressionOfConcern,
        hasErratum,
        editorialNotices
    };
};

export const extractPmid = (text: string): string | null => {
    const match = text.match(/\bPMID\s*[:#]?\s*(\d{5,9})\b/i) ||
        text.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d{5,9})/i) ||
        text.match(/ncbi\.nlm\.nih\.gov\/pubmed\/(\d{5,9})/i);
    return match ? match[1] : null;
};

export const resolvePubMedByIds = async (pmids: string[]): Promise<PubMedResult[]> => {
    if (pmids.length === 0) return [];
    const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${encodeURIComponent(pmids.join(','))}`;
    const response = await fetchWithTimeout(summaryUrl, PUBMED_TIMEOUT_MS);
    if (!response.ok) return [];
    const data = (await response.json()) as { result?: Record<string, ESummaryDoc | string[]> };
    const resultObj = data.result || {};
    const out: PubMedResult[] = [];
    for (const id of pmids) {
        const doc = resultObj[id];
        if (doc && !Array.isArray(doc)) {
            const parsed = parseESummaryDoc(doc);
            if (parsed) out.push(parsed);
        }
    }
    return out;
};

export const resolvePubMedByPmid = async (pmid: string): Promise<PubMedResult | null> => {
    try {
        const results = await resolvePubMedByIds([pmid.trim()]);
        return results[0] || null;
    } catch {
        return null;
    }
};

export const searchPubMedWithStatus = async (
    title: string,
    expectedYear?: string
): Promise<ServiceSearchOutcome<PubMedResult>> => {
    try {
        const cleanTitle = title.replace(/["'()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
        if (cleanTitle.length < 6) {
            return { data: null, status: { status: 'not_found' } };
        }

        const searchTerm = `${cleanTitle}[Title]`;
        const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&term=${encodeURIComponent(searchTerm)}`;
        const searchResp = await fetchWithTimeout(searchUrl, PUBMED_TIMEOUT_MS);

        if (!searchResp.ok) {
            if (searchResp.status === 429) {
                return { data: null, status: { status: 'rate_limited', httpStatus: 429, message: 'Rate limit reached' } };
            }
            return { data: null, status: { status: 'error', httpStatus: searchResp.status, message: `HTTP ${searchResp.status}` } };
        }

        const searchData = (await searchResp.json()) as ESearchResponse;
        const idList = searchData.esearchresult?.idlist || [];
        if (idList.length === 0) {
            return { data: null, status: { status: 'not_found', httpStatus: searchResp.status } };
        }

        const docs = await resolvePubMedByIds(idList);
        if (docs.length === 0) {
            return { data: null, status: { status: 'not_found', httpStatus: searchResp.status } };
        }

        let best = docs[0];
        let bestScore = -1;
        for (const doc of docs) {
            let score = titleSimilarity(title, doc.title);
            if (expectedYear && doc.year) {
                if (String(doc.year) === expectedYear) score += 20;
                else if (Math.abs(doc.year - parseInt(expectedYear, 10)) === 1) score += 5;
            }
            if (score > bestScore) {
                bestScore = score;
                best = doc;
            }
        }

        return { data: best, status: { status: 'ok', httpStatus: 200 } };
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

export const formatPubMedAPA = (paper: PubMedResult): string => {
    const authors = paper.authors.map((name, idx) => {
        const parts = name.trim().split(/\s+/);
        const lastName = parts.pop() || '';
        const initials = parts.map(p => (p[0] ? `${p[0]}.` : '')).filter(Boolean).join(' ');
        const formatted = initials ? `${lastName}, ${initials}` : lastName;
        return idx === paper.authors.length - 1 && paper.authors.length > 1 ? `& ${formatted}` : formatted;
    }).join(', ');

    const year = paper.year || 'n.d.';
    let citation = authors ? `${authors} (${year}). ${paper.title}.` : `${paper.title} (${year}).`;
    if (paper.journal) {
        citation += ` ${paper.journal}`;
        if (paper.volume) citation += `, ${paper.volume}`;
        if (paper.issue) citation += `(${paper.issue})`;
        if (paper.pages) citation += `, ${paper.pages}`;
        citation += '.';
    }
    if (paper.doi) citation += ` https://doi.org/${paper.doi}`;
    else citation += ` ${paper.url}`;
    return citation;
};

export const formatPubMedMLA = (paper: PubMedResult): string => {
    let authorsStr = '';
    if (paper.authors.length === 1) authorsStr = paper.authors[0];
    else if (paper.authors.length === 2) authorsStr = `${paper.authors[0]} and ${paper.authors[1]}`;
    else if (paper.authors.length > 2) authorsStr = `${paper.authors[0]}, et al`;
    if (authorsStr && !authorsStr.endsWith('.')) authorsStr += '.';

    const year = paper.year || 'n.d.';
    let citation = authorsStr ? `${authorsStr} ` : '';
    citation += `"${paper.title}."`;
    if (paper.journal) citation += ` ${paper.journal},`;
    if (paper.volume) citation += ` vol. ${paper.volume},`;
    if (paper.issue) citation += ` no. ${paper.issue},`;
    citation += ` ${year}`;
    if (paper.pages) citation += `, pp. ${paper.pages}`;
    citation += '.';
    if (paper.doi) citation += ` https://doi.org/${paper.doi}.`;
    return citation;
};

export const formatPubMedISO690 = (paper: PubMedResult): string => {
    const authors = paper.authors.map(a => a.toUpperCase()).join('; ');
    const year = paper.year || 'n.d.';
    let citation = authors ? `${authors}. ` : '';
    citation += `${paper.title}.`;
    if (paper.journal) citation += ` ${paper.journal},`;
    citation += ` ${year}`;
    if (paper.volume) citation += `, ${paper.volume}`;
    if (paper.pages) citation += `: ${paper.pages}`;
    citation += '.';
    if (paper.doi) citation += ` https://doi.org/${paper.doi}`;
    else citation += ` PMID: ${paper.pmid}`;
    return citation;
};

export const generatePubMedBibTeX = (paper: PubMedResult): string => {
    const authors = paper.authors.join(' and ');
    const year = paper.year || 'n.d.';
    const firstAuthor = paper.authors[0]?.split(/\s+/).pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'PubMed';
    const cleanWord = paper.title.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9]/g, '') || 'Article';
    const key = `${firstAuthor}${year}${cleanWord}`;

    let bib = `@article{${key},
  title={${paper.title}},
  author={${authors}},
  journal={${paper.journal}},
  year={${year}}`;
    if (paper.volume) bib += `,\n  volume={${paper.volume}}`;
    if (paper.issue) bib += `,\n  number={${paper.issue}}`;
    if (paper.pages) bib += `,\n  pages={${paper.pages}}`;
    if (paper.doi) bib += `,\n  doi={${paper.doi}}`;
    bib += `,\n  pmid={${paper.pmid}}\n}`;
    return bib;
};
