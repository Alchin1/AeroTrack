"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, type QueryValue } from "@/lib/api";

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Fetches a JSON API resource on the client. Optionally re-fetches every
 * `refreshMs` (paused while the tab is hidden). Previous data is kept on errors.
 */
export function useApi<T>(
  path: string | null,
  params?: Record<string, QueryValue>,
  refreshMs?: number,
): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const key = path ? `${path}?${JSON.stringify(params ?? {})}` : null;
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!path || !key) return;
    const controller = new AbortController();
    apiGet<T>(path, params, { signal: controller.signal })
      .then((value) => {
        setData(value);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Request failed.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(key);
      });
    return () => controller.abort();
    // `params` is captured through `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce]);

  useEffect(() => {
    if (!refreshMs) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setNonce((n) => n + 1);
    }, refreshMs);
    return () => clearInterval(id);
  }, [refreshMs]);

  return { data, error, loading: key !== null && loadedKey !== key, reload };
}
