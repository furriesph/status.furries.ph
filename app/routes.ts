// The list of pages on status.furries.ph. There is only one: the platform status page.
// The site's framework reads this list to know which file to show for each web address.

// Brings in the tool for listing pages.
import { index, type RouteConfig } from "@react-router/dev/routes";
// Opens the status page at the site's start address.
export default [index("routes/status.tsx")] satisfies RouteConfig;
