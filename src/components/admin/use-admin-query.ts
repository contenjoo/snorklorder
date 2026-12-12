"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Snapshot<T> = { url: string; data: T | null; loadedAt: number };

// 목록 조회만 공유한다. 탭 이동·새로고침 시 늦게 도착한 응답이 현재 화면을 덮지 않도록 한다.
export function useAdminQuery<T>(
  url: string,
  fallback: string,
  onError: (message: string) => void,
  options?: { showServerError?: boolean },
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const showServerError = options?.showServerError;

  const read = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;

    return fetch(url, { cache: "no-store", signal })
      .then(async (response) => {
        const data = await response.json();
        if (signal.aborted) return;
        if (!response.ok) {
          onError(showServerError && typeof data?.error === "string" ? data.error : fallback);
        }
        setSnapshot({ url, data: response.ok ? data : null, loadedAt: Date.now() });
      })
      .catch(() => {
        if (signal.aborted) return;
        onError(fallback);
        setSnapshot({ url, data: null, loadedAt: Date.now() });
      })
      .finally(() => { if (!signal.aborted) setRefreshing(false); });
  }, [url, fallback, onError, showServerError]);

  useEffect(() => {
    void read();
    return () => pending.current?.abort();
  }, [read]);

  const current = snapshot?.url === url ? snapshot : null;
  return {
    data: current?.data ?? null,
    loadedAt: current?.loadedAt ?? 0,
    loading: !current || refreshing,
    refresh() {
      setRefreshing(true);
      return read();
    },
  };
}
