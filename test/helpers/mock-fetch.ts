/**
 * Mock-fetch harness mirroring the SDK's own test approach: it captures every
 * request (method, url, headers, body) and returns canned responses matched by
 * method + path. No network is ever touched.
 */
export interface MockCall {
  method: string;
  url: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  /** Raw body passed to fetch (string for JSON, FormData for uploads). */
  body: BodyInit | null | undefined;
  /** Body decoded as text when it was a string. */
  bodyText?: string;
}

export interface MockResponseSpec {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
}

export interface RouteSpec {
  method?: string;
  /** Substring or regex matched against the request path (+query). */
  match: string | RegExp;
  respond: MockResponseSpec | ((call: MockCall) => MockResponseSpec);
}

export interface MockFetch {
  fetch: typeof fetch;
  calls: MockCall[];
  /** Convenience: the last captured call. */
  last(): MockCall | undefined;
}

export function mockFetch(routes: RouteSpec[]): MockFetch {
  const calls: MockCall[] = [];

  const fn = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const u = new URL(url);
    const headers = headersToObject(init?.headers);
    const body = init?.body;
    const call: MockCall = {
      method,
      url,
      path: u.pathname,
      query: u.searchParams,
      headers,
      body,
      ...(typeof body === 'string' ? { bodyText: body } : {}),
    };
    calls.push(call);

    const route = routes.find((r) => {
      if (r.method && r.method.toUpperCase() !== method) return false;
      const target = u.pathname + u.search;
      return typeof r.match === 'string' ? target.includes(r.match) : r.match.test(target);
    });

    if (!route) {
      return jsonResponse(
        { type: 'about:blank', title: 'no mock route', detail: `${method} ${u.pathname}` },
        404,
      );
    }
    const spec = typeof route.respond === 'function' ? route.respond(call) : route.respond;
    const status = spec.status ?? 200;
    if (spec.text !== undefined) {
      return new Response(spec.text, {
        status,
        headers: { 'content-type': 'text/plain', ...(spec.headers ?? {}) },
      });
    }
    return jsonResponse(spec.json ?? {}, status, spec.headers);
  }) as typeof fetch;

  return { fetch: fn, calls, last: () => calls[calls.length - 1] };
}

function jsonResponse(body: unknown, status: number, extra?: Record<string, string>): Response {
  const isError = status >= 400;
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': isError ? 'application/problem+json' : 'application/json',
      ...(extra ?? {}),
    },
  });
}

function headersToObject(h: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  if (h instanceof Headers) {
    h.forEach((v, k) => (out[k.toLowerCase()] = v));
  } else if (Array.isArray(h)) {
    for (const [k, v] of h) out[k.toLowerCase()] = v;
  } else {
    for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = String(v);
  }
  return out;
}
