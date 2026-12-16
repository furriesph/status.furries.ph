// Shared Furries PH theme runtime. The preference is stored in the `fph-theme`
// cookie (shared across every furries.ph subdomain) and mirrored to localStorage.

export type ThemePref = "system" | "light" | "midnight" | "amoled";
export type ResolvedTheme = Exclude<ThemePref, "system">;

export const THEME_KEY = "fph-theme";
export const THEME_PREFS: readonly ThemePref[] = ["system", "light", "midnight", "amoled"];
export const THEME_CHANGED_EVENT = "fph:theme-changed";

/** Inline, blocking head script that applies the theme before first paint. */
export const themeHeadScript = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)fph-theme=(system|light|midnight|amoled)/);var p=m?m[1]:(localStorage.getItem("fph-theme")||"system");if(!/^(system|light|midnight|amoled)$/.test(p))p="system";var t=p==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"midnight":"light"):p;var d=document.documentElement;d.dataset.theme=t;d.dataset.themePref=p;d.classList.toggle("dark",t!=="light");d.style.colorScheme=t==="light"?"light":"dark";}catch(e){}})();`;

function isThemePref(value: unknown): value is ThemePref {
  return typeof value === "string" && (THEME_PREFS as readonly string[]).includes(value);
}

export function readThemePref(): ThemePref {
  const match = document.cookie.match(/(?:^|;\s*)fph-theme=(system|light|midnight|amoled)/);
  let value: string | null = match ? match[1] : null;
  if (!value) {
    try { value = localStorage.getItem(THEME_KEY); } catch { value = null; }
  }
  return isThemePref(value) ? value : "system";
}

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref !== "system") return pref;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "midnight" : "light";
}

export function applyTheme(pref: ThemePref): ResolvedTheme {
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePref = pref;
  root.classList.toggle("dark", theme !== "light");
  root.style.colorScheme = theme === "light" ? "light" : "dark";
  window.dispatchEvent(new CustomEvent(THEME_CHANGED_EVENT, { detail: { pref, theme } }));
  return theme;
}

export function setThemePref(pref: ThemePref): ResolvedTheme {
  const onFph = /(^|\.)furries\.ph$/.test(location.hostname);
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${THEME_KEY}=${pref}; Path=/; Max-Age=31536000; SameSite=Lax${onFph ? "; Domain=.furries.ph" : ""}${secure}`;
  try { localStorage.setItem(THEME_KEY, pref); } catch { /* storage unavailable */ }
  return applyTheme(pref);
}

let systemListenerInstalled = false;

/** Keeps a `system` preference in step with the device setting. Safe to call repeatedly. */
export function watchSystemTheme() {
  if (systemListenerInstalled || typeof window === "undefined") return;
  systemListenerInstalled = true;
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (readThemePref() === "system") applyTheme("system");
  });
}
