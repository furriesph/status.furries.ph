// Fetches the latest health of Furries PH services for status.furries.ph and keeps it up to date while the page is open.
// The status page uses it to know what to show: the services' state, whether it is loading, any error, and the current time.

// Brings in the tools a page needs to remember things and to act when it opens or closes.
import { useCallback, useEffect, useRef, useState } from "react";
// Brings in helpers for reading status information.
import {
  // A blank status report, used until the first real one arrives.
  emptySnapshot,
  // The step that turns a downloaded report into a form the page can use.
  parseSnapshot,
  // The second address to get the report from.
  statusDownloadUrl,
  // The first address to get the report from.
  statusUrl,
} from "./status";
// Brings in the step that downloads the report from the addresses it is given.
import { loadSnapshot } from "./status-feed";
// Brings in the description of a service, such as its name.
import type { Service } from "./types";

// Keeps the status information current. It takes the list of services to show and gives back the latest report plus a way to refresh it.
export function useStatus(services: Service[]) {
  // Remembers the latest report, starting blank.
  const [snapshot, setSnapshot] = useState(emptySnapshot);
  // Remembers whether a download is in progress, which is true at the start.
  const [loading, setLoading] = useState(true);
  // Remembers an error message, if the last download failed.
  const [error, setError] = useState<string | null>(null);
  // Remembers the current time, so the page can say how old a check is.
  const [now, setNow] = useState(Date.now());
  // Remembers the download in progress, so it can be cancelled.
  const request = useRef<AbortController | null>(null);
  // Downloads the newest report. It runs when the page opens, every ten minutes, and whenever the page asks for it.
  const refresh = useCallback(async () => {
    // Cancels any download still running.
    request.current?.abort();
    // Creates a way to cancel this new download.
    const controller = new AbortController();
    // Records this as the current download.
    request.current = controller;
    // Shows that loading has started.
    setLoading(true);
    // Tries the download, so that a failure can be handled.
    try {
      // Asks for the report and waits for it.
      const next = await loadSnapshot(
        // Gives the addresses where the report can be found.
        [statusUrl, statusDownloadUrl],
        // Says how to turn the download into usable information about these services.
        (value) => parseSnapshot(value, services),
        // Lets the download be cancelled.
        controller.signal,
      );
      // Uses the result only if no newer download has started.
      if (request.current === controller) {
        // The second source can be older than what the page already shows.
        // Decides which report to keep.
        setSnapshot((shown) =>
          // Compares when the two reports were made.
          Date.parse(next.generatedAt ?? "") < Date.parse(shown.generatedAt ?? "")
            // Keeps the one already on screen if the new one is older.
            ? shown
            // Otherwise shows the new one.
            : next,
        );
        // Clears any earlier error.
        setError(null);
      }
    // Runs if the report could not be downloaded.
    } catch {
      // Shows an error only if this is still the current download.
      if (request.current === controller)
        // Sets the message for visitors.
        setError(
          // Says honestly that the health of the services is unknown, rather than claiming that all is well.
          "Monitoring failure: the latest status could not be loaded. Service health is unknown until fresh checks are available.",
        );
    // Runs whether the download worked or not.
    } finally {
      // Does this only if it is still the current download.
      if (request.current === controller) {
        // Shows that loading has finished.
        setLoading(false);
        // Updates the current time.
        setNow(Date.now());
      }
    }
  // Uses the same refresh step until the list of services changes.
  }, [services]);
  // Runs when the page opens.
  useEffect(() => {
    // Downloads the report straight away.
    void refresh();
    // Sets up a repeating timer.
    const poll = setInterval(() => {
      // Downloads the report again each time the timer goes off.
      void refresh();
    // Repeats every ten minutes.
    }, 600_000);
    // Updates the current time every 15 seconds, so that "how long ago" stays right.
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    // Says what to tidy up when the page closes.
    return () => {
      // Stops the ten-minute timer.
      clearInterval(poll);
      // Stops the 15-second timer.
      clearInterval(tick);
      // Cancels any download still running.
      request.current?.abort();
      // Forgets that download.
      request.current = null;
    };
  // Starts all this again only if the refresh step changes.
  }, [refresh]);
  // Hands the page everything it needs to show.
  return { snapshot, loading, error, now, refresh };
}
