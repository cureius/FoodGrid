/** The browser's real fetch, captured before the offline layer replaces window.fetch. */
export let rawFetch: typeof fetch = (...args) => fetch(...args);

export function captureRawFetch() {
  if (typeof window !== "undefined") rawFetch = window.fetch.bind(window);
}

export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError || (e instanceof DOMException && (e.name === "AbortError" || e.name === "TimeoutError")) || (e as any)?.__fgTimeout === true;
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject({ __fgTimeout: true }), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

/** Responses that mean "the server is unreachable right now" rather than "your request is wrong". */
export const isServerDown = (status: number) => status >= 500 || status === 429;
