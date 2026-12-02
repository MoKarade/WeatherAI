export class SafeJsonError extends Error {
  status: number;
  isHtmlFallback: boolean;

  constructor(message: string, status = 0, isHtmlFallback = false) {
    super(message);
    this.name = 'SafeJsonError';
    this.status = status;
    this.isHtmlFallback = isHtmlFallback;
  }
}

export function looksLikeHtmlPayload(text: string): boolean {
  const trimmed = text.trimStart();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<?xml') ||
    /^<[a-zA-Z!]/.test(trimmed)
  );
}

/**
 * Safely parses a Fetch Response body as JSON.
 * Never throws raw `Unexpected token '<', "<!doctype "... is not valid JSON` syntax errors.
 */
export async function safeParseJson<T = unknown>(
  res: Response,
  fallbackMessage = 'Réponse serveur temporairement indisponible.'
): Promise<T> {
  const rawText = await res.text();
  if (!rawText || !rawText.trim()) {
    throw new SafeJsonError(fallbackMessage, res.status, false);
  }

  if (looksLikeHtmlPayload(rawText)) {
    throw new SafeJsonError(
      'Le service de données redémarre ou répond temporairement en HTML. Veuillez réessayer dans un instant.',
      res.status,
      true
    );
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new SafeJsonError(fallbackMessage, res.status, false);
  }
}

/**
 * Reads an error message safely from a non-OK Response without assuming valid JSON.
 */
export async function safeReadErrorMessage(
  res: Response,
  fallbackMessage = 'Une erreur réseau est survenue.'
): Promise<string> {
  try {
    const rawText = await res.text();
    if (!rawText || !rawText.trim() || looksLikeHtmlPayload(rawText)) {
      if (res.status === 429) {
        return 'Trop de requêtes simultanées. Patientez quelques secondes.';
      }
      if (res.status >= 500) {
        return 'Service météo temporairement surchargé. Veuillez réessayer.';
      }
      return fallbackMessage;
    }
    const parsed = JSON.parse(rawText) as { error?: unknown; message?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim();
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim();
    return fallbackMessage;
  } catch {
    return fallbackMessage;
  }
}

export interface FetchJsonSafeOptions extends RequestInit {
  fallbackError?: string;
  retries?: number;
}

/**
 * Fetch wrapper that enforces JSON headers, rejects HTML/proxy error pages gracefully,
 * and automatically retries once on transient HTML or 502/503/504 responses.
 */
export async function fetchJsonSafe<T = unknown>(
  input: RequestInfo | URL,
  options: FetchJsonSafeOptions = {}
): Promise<T> {
  const { fallbackError = 'Impossible de récupérer les données.', retries = 1, ...init } = options;
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(input, { ...init, headers });
      if (!res.ok) {
        const isTransient = res.status === 502 || res.status === 503 || res.status === 504;
        const errMsg = await safeReadErrorMessage(res, fallbackError);
        const err = new SafeJsonError(errMsg, res.status, false);
        if (isTransient && attempt < retries && !init.signal?.aborted) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw err;
      }

      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (!rawText.trim() || looksLikeHtmlPayload(rawText) || contentType.includes('text/html')) {
        const htmlErr = new SafeJsonError(
          'Réponse serveur inattendue (HTML au lieu de JSON). Nouvelle tentative recommandée.',
          res.status,
          true
        );
        if (attempt < retries && !init.signal?.aborted) {
          lastError = htmlErr;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw htmlErr;
      }

      try {
        return JSON.parse(rawText) as T;
      } catch {
        throw new SafeJsonError(fallbackError, res.status, false);
      }
    } catch (err) {
      if (init.signal?.aborted) throw err;
      lastError = err;
      if (err instanceof SafeJsonError && !err.isHtmlFallback && err.status >= 400 && err.status < 500) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new SafeJsonError(fallbackError);
}
