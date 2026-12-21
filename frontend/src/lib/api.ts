import { API_URL, UPLOAD_URL } from "./config";
import { auth } from "./auth-store";

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
  }
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function fetchApi(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch((init.body instanceof FormData ? UPLOAD_URL : API_URL) + path, { credentials: "include", ...init });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection, and that the backend is running.", 0);
  }
}

/**
 * Trade the refresh cookie for a new access token. Refresh tokens work once, so only one request may do this at a time:
 * one promise per tab, and a browser lock so two open tabs don't use the same cookie.
 */
let refreshing: Promise<boolean> | null = null;
function refreshToken(stale: string | null): Promise<boolean> {
  refreshing ??= (async () => {
    const run = async () => {
      // Another tab may have renewed it while this one waited for the lock.
      if (auth.token() && auth.token() !== stale) return true;
      const res = await fetchApi("/auth/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!res.ok) return false;
      auth.renew(((await res.json()) as { accessToken: string }).accessToken);
      return true;
    };
    return navigator.locks ? navigator.locks.request("dk_refresh", run) : run();
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Send a request with the session, renewing the access token once if it has expired. */
async function send(method: Method, path: string, body?: unknown, retried = false): Promise<Response> {
  const token = auth.token();
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = { "x-workspace-id": auth.workspaceId() ?? "" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined && !isForm) headers["content-type"] = "application/json";
  const res = await fetchApi(path, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
  if (res.status === 401 && !retried) {
    if (await refreshToken(token)) return send(method, path, body, true);
    auth.clear();
    throw new ApiError("Your session has ended. Sign in again.", 401);
  }
  return res;
}

async function errorFrom(res: Response, fallback = "Request failed"): Promise<ApiError> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return new ApiError(typeof data.message === "string" ? data.message : `${fallback} (${res.status})`, res.status, data);
}

async function call<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  if (!res.ok) throw await errorFrom(res);
  if (res.status === 204) return {} as T;
  return (await res.json().catch(() => ({}))) as T;
}

/** Keep object URLs alive long enough for the new tab or the download to read them. */
const release = (url: string) => setTimeout(() => URL.revokeObjectURL(url), 60_000);

export const api = {
  get: <T>(path: string) => call<T>("GET", path),
  post: <T = unknown>(path: string, body: unknown = {}) => call<T>("POST", path, body),
  patch: <T = unknown>(path: string, body: unknown) => call<T>("PATCH", path, body),
  put: <T = unknown>(path: string, body: unknown) => call<T>("PUT", path, body),
  del: <T = unknown>(path: string) => call<T>("DELETE", path),

  /** Signing in, signing up and resetting a password: no session yet, so a 401 is the answer, not an expired login. */
  async open<T = unknown>(path: string, body: unknown): Promise<T> {
    const res = await fetchApi(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw await errorFrom(res);
    return (await res.json()) as T;
  },

  /** multipart/form-data upload. */
  upload<T = unknown>(path: string, file: File, field = "file") {
    const form = new FormData();
    form.append(field, file);
    return call<T>("POST", path, form);
  },

  /** The raw body, for recordings and HTML previews. */
  async blob(path: string, method: Method = "GET", body?: unknown): Promise<Blob> {
    const res = await send(method, path, body);
    if (!res.ok) throw await errorFrom(res, "Download failed");
    return res.blob();
  },
  async text(path: string, method: Method = "GET", body?: unknown): Promise<string> {
    return (await api.blob(path, method, body)).text();
  },

  async download(path: string, fileName: string) {
    const url = URL.createObjectURL(await api.blob(path));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    release(url);
  },
  /** Open a page the API draws (invoice, label, receipt) in a new tab, ready to print. */
  async openHtml(path: string) {
    // Open first, while the click still counts, or the browser blocks the new tab.
    const tab = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await api.blob(path));
      if (tab) tab.location.href = url;
      else window.open(url, "_blank");
      release(url);
    } catch (err) {
      tab?.close();
      throw err;
    }
  },
};

/** Build "/path?a=1&b=2", leaving out empty values. */
export function withQuery(path: string, query: Record<string, string | number | boolean | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}
