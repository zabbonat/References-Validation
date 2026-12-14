/**
 * Browser CORS Proxy configuration for CheckIfExist (References-Validation).
 *
 * When running inside a web browser (e.g., https://zabbonat.github.io/References-Validation/),
 * three academic APIs trigger browser CORS blocks:
 *   1. export.arxiv.org — never emits Access-Control-Allow-Origin headers
 *   2. api.semanticscholar.org — omits Access-Control-Allow-Origin on HTTP 429 error responses
 *   3. dblp.org — omits Access-Control-Allow-Origin on API / HTTP 202 responses
 *
 * Node.js runtimes (MCP server, Electron main process, CLI/replication evaluation scripts)
 * are unaffected by browser CORS and continue calling upstream APIs directly.
 */

export const CORS_PROXY_STORAGE_KEY = 'checkifexist_cors_proxy_url';

export const DEFAULT_CORS_PROXY_URL = 'https://references-validation-proxy.didiabbo.workers.dev';

/**
 * True only when executing inside a real browser DOM environment.
 */
export const isBrowserRuntime = (): boolean =>
    typeof window !== 'undefined' && typeof document !== 'undefined';

/**
 * Resolve the base URL of the dedicated Cloudflare Worker CORS proxy (without trailing slash),
 * or undefined when running outside a browser.
 */
export const getBrowserCorsProxyUrl = (): string | undefined => {
    if (!isBrowserRuntime()) {
        return undefined;
    }

    try {
        if (typeof localStorage !== 'undefined') {
            const customUrl = localStorage.getItem(CORS_PROXY_STORAGE_KEY)?.trim();
            if (customUrl) {
                return customUrl.replace(/\/+$/, '');
            }
        }
    } catch {
        // Ignore localStorage security errors in sandboxed iframes
    }

    const viteEnvUrl: string | undefined =
        typeof import.meta !== 'undefined'
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ? (import.meta as any).env?.VITE_CORS_PROXY_URL
            : undefined;

    if (viteEnvUrl?.trim()) {
        return viteEnvUrl.trim().replace(/\/+$/, '');
    }

    return DEFAULT_CORS_PROXY_URL.replace(/\/+$/, '');
};
