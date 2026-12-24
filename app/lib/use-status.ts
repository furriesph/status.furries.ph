import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptySnapshot,
  parseSnapshot,
  statusDownloadUrl,
  statusUrl,
} from "./status";
import { loadSnapshot } from "./status-feed";
import type { Service } from "./types";

export function useStatus(services: Service[]) {
  const [snapshot, setSnapshot] = useState(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const request = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const next = await loadSnapshot(
        [statusUrl, statusDownloadUrl],
        (value) => parseSnapshot(value, services),
        controller.signal,
      );
      if (request.current === controller) {
        // The second source can be older than what the page already shows.
        setSnapshot((shown) =>
          Date.parse(next.generatedAt ?? "") < Date.parse(shown.generatedAt ?? "")
            ? shown
            : next,
        );
        setError(null);
      }
    } catch {
      if (request.current === controller)
        setError(
          "Monitoring failure: the latest status could not be loaded. Service health is unknown until fresh checks are available.",
        );
    } finally {
      if (request.current === controller) {
        setLoading(false);
        setNow(Date.now());
      }
    }
  }, [services]);
  useEffect(() => {
    void refresh();
    const poll = setInterval(() => {
      void refresh();
    }, 600_000);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      request.current?.abort();
      request.current = null;
    };
  }, [refresh]);
  return { snapshot, loading, error, now, refresh };
}
