// The outer frame of status.furries.ph, the public page that shows whether Furries PH services are working.
// It provides the page's top bar, fonts, theme and icons, plus what to show while loading or when something goes wrong. The status information itself is on a separate page inside this frame.

// Brings in the building blocks for page frames, links, scripts and error handling.
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from "react-router";
// Brings in the small icon that marks a link to another site.
import { ExternalLink } from "lucide-react";
// Brings in the address of the raw status report.
import { statusDownloadUrl } from "./lib/status";
// Brings in the small script that sets light or dark colours before the page shows.
import { themeHeadScript } from "./lib/theme";
// Brings in the control for choosing the colour theme.
import { ThemeSwitcher } from "./components/theme-switcher";
// Brings in the helper that prepares pages before they are opened, so they load faster.
import { PrefetchManager } from "./components/prefetch-manager";

// Status has a single route today; the manager keeps any future same-origin
// links prefetched and learned the same way as the other Furries PH apps.
// The addresses that helper may prepare. For now this is only the start page.
const prefetchPatterns = ["/"];
// Brings in the site's styling.
import "./styles.css";

// A local server without a configured API loads no report widget.
// Works out the address of partners-api, used for the "report a problem" tool. Without a setting, the live site uses the usual address and a developer's own copy uses none.
const reportApi = (import.meta.env.VITE_PARTNERS_API_URL?.trim() || (import.meta.env.DEV ? "" : "https://api.furries.ph")).replace(/\/$/u, "");

// The HTML around every page.
export function Layout({ children }: { children: React.ReactNode }) {
  // Returns the frame of the page.
  return (
    // Says that the page is in English, and allows for the theme script changing the page early.
    <html lang="en" suppressHydrationWarning>
      {/* Sets the theme straight away, then loads the "report a problem" tool from partners-api if there is an address for it. */}
      <head><script dangerouslySetInnerHTML={{ __html: themeHeadScript }} />{reportApi ? <script defer data-cfasync="false" data-fph-issue-reporter="" data-site="status" data-api-base={reportApi} src={`${reportApi}/public/site-reports/widget.js`} /> : null}
        {/* Lets the page show all kinds of letters and symbols correctly. */}
        <meta charSet="utf-8" />
        {/* Fits the page to the width of the phone or computer screen. */}
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* Colours the browser's own bar in Furries PH orange on devices that support it. */}
        <meta name="theme-color" content="#FF4522" />
        {/* Sets the small icon shown on the browser tab, for browsers that use the older format. */}
        <link rel="icon" href="/favicon.ico" sizes="any" />
        {/* Sets the same tab icon in a sharp format that works at any size. */}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        {/* Sets the icon used when someone saves the site to an iPhone or iPad home screen. */}
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* Points to the file that describes the site's name and icons for when it is saved to a device. */}
        <link rel="manifest" href="/site.webmanifest" />
        {/* Downloads the main font early, so text appears in the right style sooner. */}
        <link rel="preload" href="/fonts/rethink-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        {/* Adds the title and description of the current page. */}
        <Meta />
        {/* Adds the styling files the page needs. */}
        <Links />
      </head>
      {/* Starts the visible part of the page. */}
      <body>
        {/* A shortcut link that lets keyboard and screen reader users jump over the top bar. */}
        <a className="skip-link" href="#main">
          {/* The words on that link. */}
          Skip to status
        </a>
        {/* The bar at the top of the page. */}
        <header className="topbar">
          {/* Keeps the bar's contents in line with the rest of the page. */}
          <div className="shell topbar-inner">
            {/* The logo and name, which link to the start page. */}
            <a href="/" className="brand">
              {/* The Furries PH logo. */}
              <img src="/brand/furriesph-mark.svg" alt="Furries PH" width={28} height={28} />
              {/* The site's name. */}
              <strong>furries.ph</strong>
              {/* Says that this is the status part. */}
              <span>/ status</span>
            </a>
            {/* Holds the items at the right-hand end of the bar. */}
            <div className="topbar-end">
              {/* A group of links to other places. */}
              <nav aria-label="External resources">
                {/* A link to the main Furries PH website. */}
                <a href="https://furries.ph">
                  {/* The link's name and icon. */}
                  Platform <ExternalLink size={13} />
                </a>
                {/* A link to the raw status report, for people who want the data itself. */}
                <a href={statusDownloadUrl}>Status JSON</a>
              </nav>
              {/* The control for changing the colour theme. */}
              <ThemeSwitcher />
            </div>
          </div>
        </header>
        {/* The place where the current page appears. */}
        {children}
        {/* Remembers how far down the visitor had scrolled when they go back. */}
        <ScrollRestoration />
        {/* Loads the program that makes the page work. */}
        <Scripts />
      </body>
    </html>
  );
}
// The app itself, shown inside the frame above.
export default function App() {
  // Returns what to show.
  return (
    <>
      {/* The current page. */}
      <Outlet />
      {/* The helper that prepares pages in advance, limited to the addresses listed above. */}
      <PrefetchManager patterns={prefetchPatterns} />
    </>
  );
}
// Shows a waiting message while the site's code is still starting up, so people do not see a blank page.
export function HydrateFallback() {
  // Returns the message shown while the page starts up.
  return (
    // The main area of the page.
    <main id="main" className="shell">
      {/* The page heading. */}
      <h1>Platform status</h1>
      {/* Tells the visitor that information is on its way. */}
      <p>Loading status information…</p>
      {/* Offers something useful in the meantime. */}
      <p>
        {/* A link to the raw status report. */}
        <a href={statusDownloadUrl}>View the status JSON feed</a>
      </p>
    </main>
  );
}
// Shown when a page fails or does not exist.
export function ErrorBoundary() {
  // Finds out what went wrong.
  const error = useRouteError();
  // Checks whether the visitor asked for a page that does not exist.
  if (isRouteErrorResponse(error) && error.status === 404) {
    // Returns the "not found" message.
    return (
      // The main area of the page.
      <main id="main" className="shell">
        {/* The title in the browser tab. */}
        <title>Page not found - Furries PH Platform status</title>
        {/* The heading. */}
        <h1>Page not found</h1>
        {/* Explains the problem and where to find the status information. */}
        <p>There is no page at this address. The status of all services is on the start page.</p>
        {/* A link back to the start page. */}
        <a href="/">Go to the platform status</a>
      </main>
    );
  }
  // For any other problem, returns a general message.
  return (
    // The main area of the page.
    <main id="main" className="shell">
      {/* The heading. */}
      <h1>Status page unavailable</h1>
      {/* A paragraph of explanation. */}
      <p>
        {/* Says honestly that the health of the services is unknown until new checks arrive. */}
        Monitoring failure: we could not display status information. Service health is unknown until fresh checks are available.
      </p>
      {/* A link to the raw status report, which may still work. */}
      <a href={statusDownloadUrl}>View the status JSON feed</a>
    </main>
  );
}
