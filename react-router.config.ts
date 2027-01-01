// These are the settings for React Router, the tool that builds the pages of status.furries.ph.
// They make it a site of ready-made files that needs no server of its own.

// Brings in the description of which settings are allowed, so mistakes are caught before the site is built.
import type { Config } from "@react-router/dev/config";
// Runs the pages only in the visitor's browser, and puts the finished files in a folder called "build".
export default { ssr: false, buildDirectory: "build" } satisfies Config;
