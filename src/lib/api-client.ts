export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = "API_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

const AUTH_TOKEN_KEY = "jobpilot_auth_token";
const GET_CACHE_TTL_MS = 15_000;

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const getResponseCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function clearApiCache(): void {
  getResponseCache.clear();
}

export function getStoredAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  clearApiCache();
  try {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const token = getStoredAuthToken();
  const cacheKey = `${token ?? "anon"}::${path}`;

  if (method === "GET") {
    const cached = getResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existing = inFlightGets.get(cacheKey);
    if (existing) {
      return existing as Promise<T>;
    }
  } else {
    clearApiCache();
  }

  const execute = async (): Promise<T> => {
    const headers = new Headers(options.headers);
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`/api${path}`, {
      ...options,
      credentials: "include",
      headers,
    });

    const json = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

    if (!response.ok || !json?.success) {
      if (response.status === 401 && path === "/auth/me") {
        setStoredAuthToken(null);
      }
      throw new ApiError(
        json?.error?.message ?? `Request failed with status ${response.status}`,
        response.status,
        json?.error?.code ?? "API_ERROR"
      );
    }

    if (method === "GET") {
      getResponseCache.set(cacheKey, {
        data: json.data,
        expiresAt: Date.now() + GET_CACHE_TTL_MS,
      });
    }

    return json.data as T;
  };

  if (method === "GET") {
    const promise = execute().finally(() => {
      inFlightGets.delete(cacheKey);
    });
    inFlightGets.set(cacheKey, promise);
    return promise;
  }

  return execute();
}

export async function apiUpload<T>(
  path: string,
  formData: FormData
): Promise<T> {
  clearApiCache();
  const token = getStoredAuthToken();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`/api${path}`, {
    method: "POST",
    credentials: "include",
    headers,
    body: formData,
  });

  const json = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

  if (!response.ok || !json?.success) {
    throw new ApiError(
      json?.error?.message ?? `Upload failed with status ${response.status}`,
      response.status,
      json?.error?.code ?? "UPLOAD_ERROR"
    );
  }

  return json.data as T;
}
