/**
 * Preprint -> Peer-Reviewed Published Version Detector
 *
 * When a reference points to a preprint (arXiv, bioRxiv, medRxiv, chemRxiv, SSRN, CoRR),
 * scans OpenAlex works results (skipping preprint repository versions) to detect if a formal
 * peer-reviewed journal or conference version has been published, offering a 1-click upgrade.
 */

import {
    getOpenAlexApiKey,
    getPoliteMailto,
    matchOpenAlexAuthors,
    computeOpenAlexTitleSimilarity,
    formatOpenAlexAPA,
    formatOpenAlexMLA,
    formatOpenAlexISO690,
    generateOpenAlexBibTeX,
    type OpenAlexResult
} from './OpenAlexService';
import type { CheckResult } from './SearchService';

export interface PublishedVersionUpgrade {
    title: string;
    authors: string;
    year: string;
    venue: string;
    doi?: string;
    url?: string;
    apa: string;
    mla: string;
    iso690: string;
    bibtex: string;
}

const PREPRINT_VENUE_REGEX =
    /\b(arxiv|biorxiv|medrxiv|chemrxiv|ssrn|preprints?|research\s*square|osf\s*preprints|techrxiv|psyarxiv|socarxiv|hal|corr|cornell\s+university)\b/i;

const PREPRINT_DOI_REGEX =
    /^(10\.48550\/arxiv\.|10\.1101\/|10\.2139\/ssrn\.|10\.21203\/rs\.|10\.26434\/chemrxiv|10\.31234\/osf\.io)/i;

export const isPreprintResult = (result: CheckResult, rawQuery?: string): boolean => {
    if (!result.exists) return false;
    if (result.source === 'Arxiv') return true;
    if (result.doi && PREPRINT_DOI_REGEX.test(result.doi.trim())) return true;
    if (result.journal && PREPRINT_VENUE_REGEX.test(result.journal)) return true;
    if (
        rawQuery &&
        (/\barxiv\s*[:.]?\s*\d{4}\.\d{4,5}/i.test(rawQuery) ||
            /archiveprefix\s*=\s*[{"]?\s*arxiv/i.test(rawQuery) ||
            /\beprint\s*=\s*[{"]?\s*\d{4}\.\d{4,5}/i.test(rawQuery))
    ) {
        if (!result.journal || PREPRINT_VENUE_REGEX.test(result.journal) || !rawQuery.toLowerCase().includes(result.journal.toLowerCase())) {
            return true;
        }
    }
    return false;
};

const isGenuinePublishedVenue = (venue?: string, sourceType?: string, doi?: string | null): boolean => {
    if (!venue || venue.trim().length < 2) return false;
    if (sourceType === 'repository') return false;
    if (PREPRINT_VENUE_REGEX.test(venue)) return false;
    if (doi) {
        const cleanDoi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim();
        if (PREPRINT_DOI_REGEX.test(cleanDoi)) return false;
    }
    return true;
};

interface OpenAlexWorkHit {
    id?: string;
    doi?: string | null;
    title?: string;
    display_name?: string;
    publication_year?: number | null;
    cited_by_count?: number;
    is_retracted?: boolean;
    authorships?: Array<{ author?: { display_name?: string } }>;
    primary_location?: {
        source?: {
            display_name?: string;
            type?: string;
        } | null;
    } | null;
    locations?: Array<{
        source?: {
            display_name?: string;
            type?: string;
        } | null;
        landing_page_url?: string | null;
    }>;
}

export const detectPublishedVersionUpgrade = async (
    result: CheckResult,
    rawQuery?: string
): Promise<PublishedVersionUpgrade | undefined> => {
    try {
        if (!isPreprintResult(result, rawQuery) || !result.title) {
            return undefined;
        }

        const cleanSearch = result.title.replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
        if (cleanSearch.length < 6) return undefined;

        const apiKey = getOpenAlexApiKey();
        const authParam = apiKey
            ? `api_key=${encodeURIComponent(apiKey)}`
            : `mailto=${encodeURIComponent(getPoliteMailto())}`;
        const url = `https://api.openalex.org/works?search=${encodeURIComponent(cleanSearch)}&per-page=8&select=id,doi,title,display_name,publication_year,authorships,primary_location,locations,cited_by_count,is_retracted&${authParam}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        let resp: Response;
        try {
            resp = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
        if (!resp.ok) return undefined;

        const data = (await resp.json()) as { results?: OpenAlexWorkHit[] };
        const hits = data.results || [];
        const expectedAuthorStr = result.authorList?.join(', ') || result.authors || '';

        for (const hit of hits) {
            const hitTitle = (hit.title || hit.display_name || '').trim();
            if (!hitTitle) continue;

            const titleSim = computeOpenAlexTitleSimilarity(result.title, hitTitle);
            if (titleSim < 88) continue;

            const hitAuthors = (hit.authorships || [])
                .map(a => a.author?.display_name?.trim() || '')
                .filter(Boolean);
            if (expectedAuthorStr && hitAuthors.length > 0) {
                const authorCheck = matchOpenAlexAuthors(expectedAuthorStr, hitAuthors);
                if (!authorCheck.hasAuthorMatch) continue;
            }

            const cleanDoi = hit.doi ? hit.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim() : undefined;

            // Check primary_location first, then secondary locations (OpenAlex groups arXiv + published venues in locations[])
            let venueName = hit.primary_location?.source?.display_name?.trim();
            let venueType = hit.primary_location?.source?.type;

            if (!isGenuinePublishedVenue(venueName, venueType, cleanDoi) && Array.isArray(hit.locations)) {
                const pubLoc = hit.locations.find(loc =>
                    isGenuinePublishedVenue(loc.source?.display_name?.trim(), loc.source?.type, undefined)
                );
                if (pubLoc?.source?.display_name) {
                    venueName = pubLoc.source.display_name.trim();
                    venueType = pubLoc.source.type;
                }
            }

            const nonPreprintDoi = cleanDoi && !PREPRINT_DOI_REGEX.test(cleanDoi) ? cleanDoi : undefined;
            if (!venueName || !isGenuinePublishedVenue(venueName, venueType, nonPreprintDoi)) {
                continue;
            }

            const oaRecord: OpenAlexResult = {
                id: hit.id || '',
                title: hitTitle,
                authors: hitAuthors,
                year: hit.publication_year ?? null,
                journal: venueName,
                doi: nonPreprintDoi || null,
                url: nonPreprintDoi ? `https://doi.org/${nonPreprintDoi}` : (hit.id || ''),
                citations: hit.cited_by_count,
                isRetracted: hit.is_retracted
            };

            return {
                title: oaRecord.title,
                authors: oaRecord.authors.join(', '),
                year: oaRecord.year ? String(oaRecord.year) : (result.year || ''),
                venue: venueName,
                doi: nonPreprintDoi,
                url: oaRecord.url,
                apa: formatOpenAlexAPA(oaRecord),
                mla: formatOpenAlexMLA(oaRecord),
                iso690: formatOpenAlexISO690(oaRecord),
                bibtex: generateOpenAlexBibTeX(oaRecord)
            };
        }

        return undefined;
    } catch {
        return undefined;
    }
};
