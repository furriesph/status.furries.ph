# TASK004 - Midnight and AMOLED dark themes

**Status:** In review (local commit, not pushed)
**Created:** 2026-12-17

## Request

Add the platform-wide Midnight (deep navy) and AMOLED (pure black) dark themes beside Light, with a header switcher whose choice is shared across every furries.ph subdomain.

## Acceptance criteria

- Preference `system | light | midnight | amoled` in the `fph-theme` cookie (`Domain=.furries.ph` on production hosts), mirrored to localStorage; missing or invalid means `system`, which follows the device (dark resolves to Midnight).
- A blocking inline head script in `app/root.tsx` sets `data-theme`, the `dark` class and `color-scheme` before first paint; runtime helpers live in `app/lib/theme.ts`.
- Switcher in the top bar (desktop and mobile) with `aria-label="Theme"`, a `menuitemradio` menu (System, Light, Midnight, AMOLED) and keyboard support.
- Status colours stay distinguishable and readable on every dark surface and remain paired with text labels.

## Decisions

- All theme colours come from `--fph-*` tokens and `--status-*` tokens in `app/styles.css`. Light values are unchanged.
- Dark status colours: operational `#4ADE80`, degraded `#FBBF24`, outage `#FF7A85`, maintenance `#8AA8FF`. Each is at least 5:1 against the Midnight and AMOLED surfaces, tints and soft summary banners; history bars and metric fills use the same hues.
- Blue used as text, focus rings and the active tab uses the lighter link token on dark; the pressed filter chip keeps the brand blue fill with white text.
- Stays the same in every theme: the red mark tile, favicons, `theme-color` and the third-party issue reporter widget.

## Progress log

### 2026-12-17

- Added tokens, dark variant, head script, runtime and top bar switcher; converted summary banners, status text, history bars, metric fills, the notice, search field, metric cards and skip link to tokens.
- `pnpm typecheck`, `pnpm test`, `pnpm validate:data`, `pnpm build` and `git diff --check` pass locally. Rendered desktop and mobile screenshots are left to the visual review.
