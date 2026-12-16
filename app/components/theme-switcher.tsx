import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Monitor, Moon, MoonStar, Sun } from "lucide-react";
import { THEME_CHANGED_EVENT, readThemePref, resolveTheme, setThemePref, watchSystemTheme, type ResolvedTheme, type ThemePref } from "../lib/theme";

const OPTIONS: { pref: ThemePref; label: string; Icon: typeof Sun }[] = [
  { pref: "system", label: "System", Icon: Monitor },
  { pref: "light", label: "Light", Icon: Sun },
  { pref: "midnight", label: "Midnight", Icon: Moon },
  { pref: "amoled", label: "AMOLED", Icon: MoonStar },
];

const TRIGGER_ICON: Record<ResolvedTheme, typeof Sun> = { light: Sun, midnight: Moon, amoled: MoonStar };

export function ThemeSwitcher({ className = "" }: { className?: string }) {
  const [pref, setPref] = useState<ThemePref>("system");
  const [theme, setTheme] = useState<ResolvedTheme>("light");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  useEffect(() => {
    watchSystemTheme();
    const sync = () => { const next = readThemePref(); setPref(next); setTheme(resolveTheme(next)); };
    sync();
    window.addEventListener(THEME_CHANGED_EVENT, sync);
    return () => window.removeEventListener(THEME_CHANGED_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const index = Math.max(0, OPTIONS.findIndex((option) => option.pref === pref));
    itemRefs.current[index]?.focus();
    const onPointerDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // Focus the checked item only when the menu opens.
  }, [open]);

  const close = (returnFocus: boolean) => { setOpen(false); if (returnFocus) triggerRef.current?.focus(); };
  const choose = (next: ThemePref) => { setThemePref(next); close(true); };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (event.key === "ArrowDown") next = (current + 1) % items.length;
    else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "Escape") { event.preventDefault(); close(true); return; }
    else if (event.key === "Tab") { setOpen(false); return; }
    if (next >= 0) { event.preventDefault(); items[next]?.focus(); }
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
  };

  const TriggerIcon = TRIGGER_ICON[theme];
  return <div ref={rootRef} className={`fph-theme-switcher ${className}`}>
    <button ref={triggerRef} type="button" className="fph-theme-trigger" aria-label="Theme" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} title="Theme" onClick={() => setOpen((value) => !value)} onKeyDown={onTriggerKeyDown}><TriggerIcon size={16} aria-hidden="true" /></button>
    {open ? <div id={menuId} role="menu" aria-label="Theme" className="fph-theme-menu" onKeyDown={onMenuKeyDown}>
      {OPTIONS.map(({ pref: option, label, Icon }, index) => <button key={option} ref={(node) => { itemRefs.current[index] = node; }} type="button" role="menuitemradio" aria-checked={pref === option} tabIndex={-1} className="fph-theme-item" onClick={() => choose(option)}><Icon size={15} aria-hidden="true" /><span>{label}</span>{pref === option ? <Check size={15} aria-hidden="true" className="fph-theme-check" /> : null}</button>)}
    </div> : null}
  </div>;
}
