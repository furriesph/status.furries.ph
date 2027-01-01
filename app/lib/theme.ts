// The shared code that decides, applies and remembers the colour theme for the status page.
// The choice is kept in a cookie (a small note the browser stores) that every furries.ph site can read, so picking a theme on one site carries over to the others.

// Shared Furries PH theme runtime. The preference is stored in the `fph-theme`
// cookie (shared across every furries.ph subdomain) and mirrored to localStorage.

// The choices a person can make; "system" means follow the device.
export type ThemePref = "system" | "light" | "midnight" | "amoled";
// The looks that can actually be shown, once "system" has been turned into a real one.
export type ResolvedTheme = Exclude<ThemePref, "system">;

// The name under which the choice is saved in the browser.
export const THEME_KEY = "fph-theme";
// The full list of allowed choices, used to check saved values.
export const THEME_PREFS: readonly ThemePref[] = ["system", "light", "midnight", "amoled"];
// The name of the announcement sent out on the page when the theme changes.
export const THEME_CHANGED_EVENT = "fph:theme-changed";

/** Inline, blocking head script that applies the theme before first paint. */
// A tiny program placed at the top of the page so the right colours are set before anything appears, avoiding a flash of the wrong theme.
// It looks for the choice in the shared cookie, then in the browser's own storage, and falls back to following the device if neither holds a valid choice.
// It then marks the page with the chosen look and tells the browser to use light or dark for its own parts. If anything fails, the page simply loads without it.
export const themeHeadScript = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)fph-theme=(system|light|midnight|amoled)/);var p=m?m[1]:(localStorage.getItem("fph-theme")||"system");if(!/^(system|light|midnight|amoled)$/.test(p))p="system";var t=p==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"midnight":"light"):p;var d=document.documentElement;d.dataset.theme=t;d.dataset.themePref=p;d.classList.toggle("dark",t!=="light");d.style.colorScheme=t==="light"?"light":"dark";}catch(e){}})();`;

// Checks whether a value is one of the allowed theme choices.
function isThemePref(value: unknown): value is ThemePref {
  // It must be text and must appear in the list of choices.
  return typeof value === "string" && (THEME_PREFS as readonly string[]).includes(value);
}

// Reads the saved choice.
export function readThemePref(): ThemePref {
  // Looks for a valid theme choice in the shared cookie.
  const match = document.cookie.match(/(?:^|;\s*)fph-theme=(system|light|midnight|amoled)/);
  // Uses the choice found there, or notes that there was none.
  let value: string | null = match ? match[1] : null;
  // Only if the cookie had nothing does it look elsewhere.
  if (!value) {
    // Tries the browser's own storage, and treats blocked storage as having no choice.
    try { value = localStorage.getItem(THEME_KEY); } catch { value = null; }
  }
  // Gives back the choice if it is allowed, otherwise follows the device.
  return isThemePref(value) ? value : "system";
}

// Works out the theme to show in this browser.
export function resolveTheme(pref: ThemePref): ResolvedTheme {
  // If the person picked a definite look, uses it as it is.
  if (pref !== "system") return pref;
  // Otherwise uses midnight when the device is set to dark, and light when it is not.
  return matchMedia("(prefers-color-scheme: dark)").matches ? "midnight" : "light";
}

// Applies a choice to the page.
export function applyTheme(pref: ThemePref): ResolvedTheme {
  // Works out which look to show for this choice.
  const theme = resolveTheme(pref);
  // Takes hold of the whole page, so that the marks below affect everything on it.
  const root = document.documentElement;
  // Marks the page with the look being shown, which the colour rules can follow.
  root.dataset.theme = theme;
  // Marks the page with the person's choice too, which may be "system".
  root.dataset.themePref = pref;
  // Turns the general dark styling on for midnight and amoled, and off for light.
  root.classList.toggle("dark", theme !== "light");
  // Tells the browser to draw its own parts, such as scrollbars, in light or dark to match.
  root.style.colorScheme = theme === "light" ? "light" : "dark";
  // Announces the change on the page so that other parts can react.
  window.dispatchEvent(new CustomEvent(THEME_CHANGED_EVENT, { detail: { pref, theme } }));
  // Hands back the look that was applied.
  return theme;
}

// Saves a new choice and applies it.
export function setThemePref(pref: ThemePref): ResolvedTheme {
  // Checks whether this page is on furries.ph or one of its subdomains.
  const onFph = /(^|\.)furries\.ph$/.test(location.hostname);
  // On a secure address, asks for the cookie to be sent over secure connections only.
  const secure = location.protocol === "https:" ? "; Secure" : "";
  // Saves the choice in a cookie for one year, shared with every furries.ph site when on one of them.
  document.cookie = `${THEME_KEY}=${pref}; Path=/; Max-Age=31536000; SameSite=Lax${onFph ? "; Domain=.furries.ph" : ""}${secure}`;
  // Also saves a copy in the browser's own storage, and carries on if that is blocked.
  try { localStorage.setItem(THEME_KEY, pref); } catch { /* storage unavailable */ }
  // Applies the new look straight away and hands it back.
  return applyTheme(pref);
}

// Remembers whether the page is already watching the device's light or dark setting.
let systemListenerInstalled = false;

/** Keeps a `system` preference in step with the device setting. Safe to call repeatedly. */
// Starts watching the device's light or dark setting, so the site changes along with it for people who chose "system".
export function watchSystemTheme() {
  // Does nothing if it is already watching or if the code is not running in a browser.
  if (systemListenerInstalled || typeof window === "undefined") return;
  // Notes that watching has begun, so it is only set up once.
  systemListenerInstalled = true;
  // Runs each time the device switches between light and dark.
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    // Updates the colours only if the person chose to follow the device.
    if (readThemePref() === "system") applyTheme("system");
  });
}
