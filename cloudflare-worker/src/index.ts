/**
 * Dedicated CORS proxy Worker for CheckIfExist (References-Validation).
 *
 * Strictly proxies read-only GET queries to three fixed academic endpoints that lack
 * complete browser CORS headers:
 *   - /arxiv            -> https://export.arxiv.org/api/query
 *   - /s2/paper/search  -> https://api.semanticscholar.org/graph/v1/paper/search
 *   - /dblp             -> https://dblp.org/search/publ/api
 *   - /openreview       -> https://api2.openreview.net/notes/search
 *
 * Security & runtime guarantees:
 *   - Strict Origin allowlist (no open proxy behavior)
 *   - Strict route + query parameter allowlist
 *   - Streams upstream response bodies directly without buffering into Worker memory
 *   - Preserves real HTTP status codes (including 429 and 202) with CORS headers so
 *     browsers receive structured status codes instead of opaque CORS NetworkErrors
 */

interface UpstreamTarget {
  source: "arxiv" | "semanticscholar" | "dblp" | "openreview";
  upstreamUrl: string;
  acceptHeader: string;
  forwardApiKey: boolean;
  cacheTtlSeconds: number;
}

const ARXIV_PARAMS = ["search_query", "id_list", "start", "max_results", "sortBy", "sortOrder"] as const;
const S2_SEARCH_PARAMS = ["query", "limit", "fields", "offset", "year"] as const;
const DBLP_PARAMS = ["q", "format", "h", "f"] as const;
const OPENREVIEW_PARAMS = ["term", "terms", "content", "source", "limit", "offset", "group"] as const;

function parseAllowedOrigins(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
  );
}

function buildCorsHeaders(allowedOrigin: string): Headers {
  const headers = new Headers();
  headers.set("Access-Control-Allow-Origin", allowedOrigin);
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Accept, Content-Type, x-api-key");
  headers.set("Access-Control-Expose-Headers", "Retry-After, Content-Type, X-Proxy-Upstream-Status");
  headers.set("Access-Control-Max-Age", "86400");
  headers.set("Vary", "Origin");
  return headers;
}

function copyAllowedParams(sourceParams: URLSearchParams, targetParams: URLSearchParams, allowlist: readonly string[]): void {
  for (const key of allowlist) {
    const val = sourceParams.get(key);
    if (val !== null) {
      targetParams.set(key, val);
    }
  }
}

function resolveUpstreamTarget(requestUrl: URL): UpstreamTarget | null {
  const path = requestUrl.pathname.replace(/\/+$/, "") || "/";

  if (path === "/arxiv") {
    const upstream = new URL("https://export.arxiv.org/api/query");
    copyAllowedParams(requestUrl.searchParams, upstream.searchParams, ARXIV_PARAMS);
    if (!upstream.searchParams.has("search_query") && !upstream.searchParams.has("id_list")) {
      return null;
    }
    return {
      source: "arxiv",
      upstreamUrl: upstream.toString(),
      acceptHeader: "application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      forwardApiKey: false,
      cacheTtlSeconds: 3600,
    };
  }

  if (path === "/s2/paper/search") {
    const upstream = new URL("https://api.semanticscholar.org/graph/v1/paper/search");
    copyAllowedParams(requestUrl.searchParams, upstream.searchParams, S2_SEARCH_PARAMS);
    if (!upstream.searchParams.has("query")) {
      return null;
    }
    return {
      source: "semanticscholar",
      upstreamUrl: upstream.toString(),
      acceptHeader: "application/json",
      forwardApiKey: true,
      cacheTtlSeconds: 900,
    };
  }

  if (path === "/dblp") {
    const upstream = new URL("https://dblp.org/search/publ/api");
    copyAllowedParams(requestUrl.searchParams, upstream.searchParams, DBLP_PARAMS);
    if (!upstream.searchParams.has("format")) {
      upstream.searchParams.set("format", "json");
    }
    if (!upstream.searchParams.has("q")) {
      return null;
    }
    return {
      source: "dblp",
      upstreamUrl: upstream.toString(),
      acceptHeader: "application/json",
      forwardApiKey: false,
      cacheTtlSeconds: 900,
    };
  }

  if (path === "/openreview") {
    const upstream = new URL("https://api2.openreview.net/notes/search");
    copyAllowedParams(requestUrl.searchParams, upstream.searchParams, OPENREVIEW_PARAMS);
    if (!upstream.searchParams.has("term") && !upstream.searchParams.has("terms")) {
      return null;
    }
    return {
      source: "openreview",
      upstreamUrl: upstream.toString(),
      acceptHeader: "application/json",
      forwardApiKey: false,
      cacheTtlSeconds: 900,
    };
  }

  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestUrl = new URL(request.url);
    const originHeader = request.headers.get("Origin");
    const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS || "https://zabbonat.github.io");

    if (originHeader && !allowedOrigins.has(originHeader)) {
      console.error(
        JSON.stringify({
          message: "blocked disallowed origin",
          origin: originHeader,
          path: requestUrl.pathname,
        })
      );
      return Response.json({ error: "Origin not allowed" }, { status: 403 });
    }

    const corsOrigin = originHeader && allowedOrigins.has(originHeader) ? originHeader : "https://zabbonat.github.io";
    const corsHeaders = buildCorsHeaders(corsOrigin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return Response.json(
        { error: "Method not allowed" },
        { status: 405, headers: corsHeaders }
      );
    }

    const normalizedPath = requestUrl.pathname.replace(/\/+$/, "") || "/";
    if (normalizedPath === "/" || normalizedPath === "/health") {
      return Response.json(
        {
          status: "ok",
          service: "references-validation-proxy",
          endpoints: ["/arxiv", "/s2/paper/search", "/dblp", "/openreview"],
        },
        { status: 200, headers: corsHeaders }
      );
    }

    const target = resolveUpstreamTarget(requestUrl);
    if (!target) {
      return Response.json(
        { error: "Unknown route or missing required query parameter" },
        { status: 400, headers: corsHeaders }
      );
    }

    const upstreamHeaders = new Headers({
      Accept: target.acceptHeader,
      "User-Agent": env.POLITE_USER_AGENT || "CheckIfExist/2.0 (+https://zabbonat.github.io/References-Validation/)",
    });

    if (target.forwardApiKey) {
      const clientApiKey = request.headers.get("x-api-key");
      if (clientApiKey && clientApiKey.trim().length > 0) {
        upstreamHeaders.set("x-api-key", clientApiKey.trim());
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const upstreamResponse = await fetch(target.upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders,
        signal: controller.signal,
        cf: {
          cacheEverything: !upstreamHeaders.has("x-api-key"),
          cacheTtlByStatus: {
            "200": target.cacheTtlSeconds,
            "201-299": 0,
            "400-499": 0,
            "500-599": 0,
          },
        },
      });

      const responseHeaders = buildCorsHeaders(corsOrigin);
      const contentType = upstreamResponse.headers.get("content-type");
      if (contentType) {
        responseHeaders.set("Content-Type", contentType);
      }
      const retryAfter = upstreamResponse.headers.get("retry-after");
      if (retryAfter) {
        responseHeaders.set("Retry-After", retryAfter);
      }
      responseHeaders.set("X-Proxy-Upstream-Status", String(upstreamResponse.status));

      console.log(
        JSON.stringify({
          message: "proxied academic query",
          source: target.source,
          upstreamStatus: upstreamResponse.status,
          origin: originHeader || "direct",
        })
      );

      // Stream response body directly without buffering into Worker memory
      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      const errorMessage = isTimeout
        ? "Upstream request timed out"
        : err instanceof Error
          ? err.message
          : "Upstream network error";

      console.error(
        JSON.stringify({
          message: "upstream fetch error",
          source: target.source,
          isTimeout,
          error: errorMessage,
        })
      );

      return Response.json(
        { error: errorMessage, source: target.source },
        { status: isTimeout ? 504 : 502, headers: corsHeaders }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  },
} satisfies ExportedHandler<Env>;
