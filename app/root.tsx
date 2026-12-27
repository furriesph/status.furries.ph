import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from "react-router";
import { ExternalLink } from "lucide-react";
import { statusDownloadUrl } from "./lib/status";
import { themeHeadScript } from "./lib/theme";
import { ThemeSwitcher } from "./components/theme-switcher";
import { PrefetchManager } from "./components/prefetch-manager";

// Status has a single route today; the manager keeps any future same-origin
// links prefetched and learned the same way as the other Furries PH apps.
const prefetchPatterns = ["/"];
import "./styles.css";

// A local server without a configured API loads no report widget.
const reportApi = (import.meta.env.VITE_PARTNERS_API_URL?.trim() || (import.meta.env.DEV ? "" : "https://api.furries.ph")).replace(/\/$/u, "");

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeHeadScript }} />{reportApi ? <script defer data-cfasync="false" data-fph-issue-reporter="" data-site="status" data-api-base={reportApi} src={`${reportApi}/public/site-reports/widget.js`} /> : null}
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#FF4522" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/site.webmanifest" />
        <link rel="preload" href="/fonts/rethink-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <Meta />
        <Links />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to status
        </a>
        <header className="topbar">
          <div className="shell topbar-inner">
            <a href="/" className="brand">
              <img src="/brand/furriesph-mark.svg" alt="Furries PH" width={28} height={28} />
              <strong>furries.ph</strong>
              <span>/ status</span>
            </a>
            <div className="topbar-end">
              <nav aria-label="External resources">
                <a href="https://furries.ph">
                  Platform <ExternalLink size={13} />
                </a>
                <a href={statusDownloadUrl}>Status JSON</a>
              </nav>
              <ThemeSwitcher />
            </div>
          </div>
        </header>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
export default function App() {
  return (
    <>
      <Outlet />
      <PrefetchManager patterns={prefetchPatterns} />
    </>
  );
}
export function HydrateFallback() {
  return (
    <main id="main" className="shell">
      <h1>Platform status</h1>
      <p>Loading status information…</p>
      <p>
        <a href={statusDownloadUrl}>View the status JSON feed</a>
      </p>
    </main>
  );
}
export function ErrorBoundary() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <main id="main" className="shell">
        <title>Page not found - Furries PH Platform status</title>
        <h1>Page not found</h1>
        <p>There is no page at this address. The status of all services is on the start page.</p>
        <a href="/">Go to the platform status</a>
      </main>
    );
  }
  return (
    <main id="main" className="shell">
      <h1>Status page unavailable</h1>
      <p>
        Monitoring failure: we could not display status information. Service health is unknown until fresh checks are available.
      </p>
      <a href={statusDownloadUrl}>View the status JSON feed</a>
    </main>
  );
}
