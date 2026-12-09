/**
 * Glocke „Was ist neu“ (09.12.2026): Solange es ungelesene Neuigkeiten gibt, leuchtet die Glocke der Kopfzeile rot (Wunsch Torsten).
 * Der Knopf liegt im Shadow DOM der UI5-ShellBar ohne „part“ – daher ein eigenes Stylesheet dort, geschaltet über data-neu am ui5-shellbar.
 */
const CSS = `
:host([data-neu]) .ui5-shellbar-bell-button {
  color: var(--sapNegativeColor) !important;
  --sapButton_Lite_TextColor: var(--sapNegativeColor);
  --sapContent_IconColor: var(--sapNegativeColor);
  --sapContent_BadgeBackground: var(--sapNegativeColor);
  --sapContent_BadgeTextColor: var(--sapContent_ContrastTextColor);
  border-radius: 50%;
  animation: portal-glocke 2s ease-in-out infinite;
}
@keyframes portal-glocke {
  0%, 100% { box-shadow: 0 0 0 0 transparent; }
  50% { box-shadow: 0 0 0.6rem 0.15rem color-mix(in srgb, var(--sapNegativeColor) 55%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
  :host([data-neu]) .ui5-shellbar-bell-button { animation: none; box-shadow: 0 0 0.5rem 0.1rem color-mix(in srgb, var(--sapNegativeColor) 45%, transparent); }
}`;

let blatt: CSSStyleSheet | null = null;

/** Glocke rot (neu = true) oder normal; legt das Stylesheet beim ersten Aufruf in die ShellBar */
export function glockeMarkieren(shellbar: HTMLElement | null, neu: boolean) {
  const root = shellbar?.shadowRoot;
  if (!shellbar || !root) return;
  if (!blatt) { blatt = new CSSStyleSheet(); blatt.replaceSync(CSS); }
  if (!root.adoptedStyleSheets.includes(blatt)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, blatt];
  shellbar.toggleAttribute('data-neu', neu);
}
