/**
 * Per-source API query status tracking.
 * Distinguishes between "no matching record found" and "API unavailable / rate-limited / error"
 * so reports never silently conflate an API failure with a non-existent reference.
 */

export type SourceName =
    | 'CrossRef'
    | 'SemanticScholar'
    | 'OpenAlex'
    | 'Arxiv'
    | 'OpenReview'
    | 'PubMed'
    | 'OpenLibrary'
    | 'DBLP';

export type SourceOutcome = 'ok' | 'not_found' | 'rate_limited' | 'error' | 'skipped';

export interface SourceQueryStatus {
    status: SourceOutcome;
    httpStatus?: number;
    message?: string;
}

export type SourceStatusMap = Partial<Record<SourceName, SourceQueryStatus>>;

export interface ServiceSearchOutcome<T> {
    data: T | null;
    status: SourceQueryStatus;
}

export const SOURCE_ORDER: readonly SourceName[] = [
    'CrossRef',
    'SemanticScholar',
    'OpenAlex',
    'Arxiv',
    'OpenReview',
    'PubMed',
    'OpenLibrary',
    'DBLP'
];

export const isSourceUnavailable = (status?: SourceQueryStatus): boolean =>
    status?.status === 'rate_limited' || status?.status === 'error';

export const getUnavailableSources = (
    statuses?: SourceStatusMap
): Array<{ source: SourceName; status: SourceQueryStatus }> => {
    if (!statuses) return [];
    const unavailable: Array<{ source: SourceName; status: SourceQueryStatus }> = [];
    for (const source of SOURCE_ORDER) {
        const s = statuses[source];
        if (s && isSourceUnavailable(s)) {
            unavailable.push({ source, status: s });
        }
    }
    return unavailable;
};

export const getUnavailableSourceNames = (statuses?: SourceStatusMap): SourceName[] =>
    getUnavailableSources(statuses).map(item => item.source);

export const areAllQueriedSourcesUnavailable = (statuses?: SourceStatusMap): boolean => {
    if (!statuses) return false;
    const queried = SOURCE_ORDER.map(source => statuses[source]).filter(
        (s): s is SourceQueryStatus => s !== undefined && s.status !== 'skipped'
    );
    return queried.length > 0 && queried.every(s => isSourceUnavailable(s));
};

export const formatUnavailableSourceLabel = (source: SourceName, status: SourceQueryStatus): string => {
    if (status.status === 'rate_limited') {
        return `${source} (rate-limited${status.httpStatus ? `, HTTP ${status.httpStatus}` : ''})`;
    }
    if (status.httpStatus) {
        if (status.message && status.message !== `HTTP ${status.httpStatus}`) {
            return `${source} (${status.message}, HTTP ${status.httpStatus})`;
        }
        return `${source} (HTTP ${status.httpStatus})`;
    }
    return `${source} (${status.message || 'unavailable'})`;
};

export const formatUnavailableSourcesSummary = (statuses?: SourceStatusMap): string => {
    const unavailable = getUnavailableSources(statuses);
    return unavailable.map(({ source, status }) => formatUnavailableSourceLabel(source, status)).join(', ');
};
