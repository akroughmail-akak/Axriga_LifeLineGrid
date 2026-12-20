const authTokenKey = "lifelink.auth.token";
const backendRequestTimeoutMs = 15_000;

export class BackendError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "BackendError";
  }
}

export function getAuthToken(): string | null {
  return typeof window === "undefined" ? null : window.sessionStorage.getItem(authTokenKey);
}

export function setAuthToken(token: string): void {
  window.sessionStorage.setItem(authTokenKey, token);
}

export function clearAuthToken(): void {
  window.sessionStorage.removeItem(authTokenKey);
}

function requestHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = getAuthToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

export async function backendRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), backendRequestTimeoutMs);
  const signal = init?.signal
    ? AbortSignal.any([init.signal, timeoutController.signal])
    : timeoutController.signal;
  let response: Response;
  try {
    response = await fetch(path, { ...init, signal, headers: requestHeaders(init) });
  } catch (error) {
    if (timeoutController.signal.aborted && !init?.signal?.aborted) {
      throw new BackendError(
        "The API did not respond within 15 seconds. The operation may still have completed; check the request list and API terminal before retrying.",
        504,
      );
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
  if (!response.ok) {
    let message = `Backend request failed (${response.status}).`;
    try {
      const body: unknown = await response.json();
      if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") {
        message = body.error;
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    throw new BackendError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function subscribeToBackend(onChange: () => void, onUnauthorized: () => void): AbortController {
  const controller = new AbortController();
  void (async () => {
    while (!controller.signal.aborted) {
      try {
        const response = await fetch("/api/events", {
          headers: requestHeaders(),
          signal: controller.signal,
        });
        if (response.status === 401) {
          onUnauthorized();
          return;
        }
        if (!response.ok || !response.body) {
          throw new BackendError(`Realtime connection failed (${response.status}).`, response.status);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop() ?? "";
          for (const message of messages) {
            if (message.split(/\r?\n/).some(line => line === "event: change")) onChange();
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Could not receive backend realtime updates:", error);
      }
      if (!controller.signal.aborted) {
        await new Promise<void>(resolve => setTimeout(resolve, 1_500));
      }
    }
  })();
  return controller;
}
