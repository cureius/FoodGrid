import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

interface Options<T> {
  /** "session" survives refresh/navigation in this tab; "local" survives closing the browser. */
  storage?: "session" | "local";
  serialize?: (value: T) => unknown;
  deserialize?: (raw: unknown) => T;
}

/**
 * useState that is restored from web storage after mount (so SSR markup never mismatches) and saved on change.
 * Every storage access is wrapped: private windows / blocked storage just fall back to plain state.
 */
export function usePersistedState<T>(key: string, initial: T, opts: Options<T> = {}): [T, Dispatch<SetStateAction<T>>] {
  const { storage = "session", serialize, deserialize } = opts;
  const [value, setValue] = useState<T>(initial);
  const hydrated = useRef(false);

  const store = () => (storage === "local" ? window.localStorage : window.sessionStorage);

  useEffect(() => {
    try {
      const raw = store().getItem(key);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        setValue(deserialize ? deserialize(parsed) : (parsed as T));
      }
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    // The first run happens in the same commit as the restore above and still holds the default value:
    // skip it, otherwise the default would overwrite what is stored.
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    try {
      store().setItem(key, JSON.stringify(serialize ? serialize(value) : value));
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);

  return [value, setValue];
}
