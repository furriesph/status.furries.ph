// The small button and drop-down menu that let a visitor choose how the status page looks: match my device, light, midnight or AMOLED black.
// It is part of status.furries.ph, and it relies on the shared theme code in app/lib/theme.ts to remember the choice across Furries PH sites.

// Brings in React's tools for remembering values, reacting to changes and pointing at items on the page.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
// Brings in the small pictures used here: a tick, a screen, two moons and a sun.
import { Check, Monitor, Moon, MoonStar, Sun } from "lucide-react";
// Brings in the shared theme tools used here: reading the saved choice, working out the actual look, saving a new choice, and noticing when either the choice or the device setting changes.
import { THEME_CHANGED_EVENT, readThemePref, resolveTheme, setThemePref, watchSystemTheme, type ResolvedTheme, type ThemePref } from "../lib/theme";

// The list of looks offered in the menu, each with its saved name, its visible label and its picture.
const OPTIONS: { pref: ThemePref; label: string; Icon: typeof Sun }[] = [
  // The choice that follows whatever the person's phone or computer is set to, shown with a screen.
  { pref: "system", label: "System", Icon: Monitor },
  // The light look, shown with a sun.
  { pref: "light", label: "Light", Icon: Sun },
  // The midnight dark look, shown with a moon.
  { pref: "midnight", label: "Midnight", Icon: Moon },
  // The AMOLED dark look, shown with a moon and star.
  { pref: "amoled", label: "AMOLED", Icon: MoonStar },
];

// Matches each look with the picture shown on the button, so the button reflects what is on screen now.
const TRIGGER_ICON: Record<ResolvedTheme, typeof Sun> = { light: Sun, midnight: Moon, amoled: MoonStar };

// Builds the theme button and its menu. The page may pass extra style names to adjust its placement.
// What comes out is the visible control, and using it changes the look of the site.
export function ThemeSwitcher({ className = "" }: { className?: string }) {
  // Remembers which choice the person picked, starting with "System" until the saved one is read.
  const [pref, setPref] = useState<ThemePref>("system");
  // Remembers which look is really showing, since "System" can turn into light or dark. It starts as light.
  const [theme, setTheme] = useState<ResolvedTheme>("light");
  // Remembers whether the menu is open. It starts closed.
  const [open, setOpen] = useState(false);
  // Keeps hold of the whole control, so a press outside it can be recognised.
  const rootRef = useRef<HTMLDivElement>(null);
  // Keeps hold of the button, so the keyboard position can return to it when the menu closes.
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Keeps hold of each menu choice, so the arrow keys can move between them.
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Makes a unique name for the menu, so screen readers can link the button to it.
  const menuId = useId();

  // Runs once when the control first appears on the page.
  useEffect(() => {
    // Starts watching the device's own light or dark setting.
    watchSystemTheme();
    // A small task that reads the saved choice, then updates both the picked option and the look being shown.
    const sync = () => { const next = readThemePref(); setPref(next); setTheme(resolveTheme(next)); };
    // Does that task straight away, so the button is right from the start.
    sync();
    // Does it again whenever any part of the site announces that the theme changed.
    window.addEventListener(THEME_CHANGED_EVENT, sync);
    // Stops listening when the control leaves the page.
    return () => window.removeEventListener(THEME_CHANGED_EVENT, sync);
  }, []);

  // Runs each time the menu opens or closes.
  useEffect(() => {
    // Does nothing more if the menu is closed.
    if (!open) return;
    // Finds the position of the current choice in the list, using the first one if it is not found.
    const index = Math.max(0, OPTIONS.findIndex((option) => option.pref === pref));
    // Moves the keyboard position to that choice, so keyboard users start there.
    itemRefs.current[index]?.focus();
    // A small task that closes the menu when the person presses anywhere outside it.
    const onPointerDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    // Starts watching for presses anywhere on the page.
    document.addEventListener("pointerdown", onPointerDown);
    // Stops watching once the menu closes or the control leaves the page.
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // Focus the checked item only when the menu opens.
  // Makes this happen only when the menu's open or closed state changes.
  }, [open]);

  // Closes the menu and, when asked, puts the keyboard position back on the button.
  const close = (returnFocus: boolean) => { setOpen(false); if (returnFocus) triggerRef.current?.focus(); };
  // Saves the look the person picked, then closes the menu and returns to the button.
  const choose = (next: ThemePref) => { setThemePref(next); close(true); };

  // Handles key presses inside the open menu, so it can be used without a mouse.
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Gathers the menu choices that are on the page now.
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
    // Finds which choice the keyboard is on.
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    // Starts with "nowhere to move yet".
    let next = -1;
    // Down arrow goes to the next choice, and from the last one back to the first.
    if (event.key === "ArrowDown") next = (current + 1) % items.length;
    // Up arrow goes to the previous choice, and from the first one round to the last.
    else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    // The Home key goes to the first choice.
    else if (event.key === "Home") next = 0;
    // The End key goes to the last choice.
    else if (event.key === "End") next = items.length - 1;
    // The Escape key closes the menu without changing anything and returns to the button.
    else if (event.key === "Escape") { event.preventDefault(); close(true); return; }
    // The Tab key closes the menu and lets the person move on through the page as usual.
    else if (event.key === "Tab") { setOpen(false); return; }
    // If there is somewhere to move, stops the page from scrolling and moves to that choice.
    if (next >= 0) { event.preventDefault(); items[next]?.focus(); }
  };

  // Handles key presses on the button while the person is on it.
  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    // Up or down arrow opens the menu, without scrolling the page.
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
  };

  // Picks the picture for the button from the look showing now.
  const TriggerIcon = TRIGGER_ICON[theme];
  // Draws the outer box that holds the button and the menu, with any extra styles the page asked for.
  return <div ref={rootRef} className={`fph-theme-switcher ${className}`}>
    {/* Draws the button. A click opens or closes the menu, and screen readers are told it is called "Theme" and whether its menu is open. */}
    <button ref={triggerRef} type="button" className="fph-theme-trigger" aria-label="Theme" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} title="Theme" onClick={() => setOpen((value) => !value)} onKeyDown={onTriggerKeyDown}><TriggerIcon size={16} aria-hidden="true" /></button>
    {/* Draws the menu only while it is open, and sends its key presses to the handler above. */}
    {open ? <div id={menuId} role="menu" aria-label="Theme" className="fph-theme-menu" onKeyDown={onMenuKeyDown}>
      {/* Draws one row for each look, with its picture and name. Clicking it saves that look, and a tick marks the current choice. */}
      {OPTIONS.map(({ pref: option, label, Icon }, index) => <button key={option} ref={(node) => { itemRefs.current[index] = node; }} type="button" role="menuitemradio" aria-checked={pref === option} tabIndex={-1} className="fph-theme-item" onClick={() => choose(option)}><Icon size={15} aria-hidden="true" /><span>{label}</span>{pref === option ? <Check size={15} aria-hidden="true" className="fph-theme-check" /> : null}</button>)}
    {/* Shows nothing here when the menu is closed. */}
    </div> : null}
  </div>;
}
