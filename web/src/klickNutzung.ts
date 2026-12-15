import { api } from './api';

/**
 * Nutzungsstatistik je Funktion (Administration → Statistik): jeder Klick auf einen Knopf, Menüeintrag, Reiter
 * oder eine Umschaltfläche wird mit seinem sichtbaren Text und der geöffneten App gemeldet, z. B.
 * „/tco/halle“ + „Als Einzelabrechnung“. Ein zentraler Klick-Lauscher – keine App muss etwas dafür tun.
 * Ziffern im Text werden durch „#“ ersetzt (keine Rechnungs- oder Mitgliedsnummern in der Statistik), Texte über
 * 80 Zeichen gekürzt. Gesammelt wird im Browser und alle paar Sekunden in einem Aufruf gesendet.
 */
const ZIELE: Record<string, string> = {
  'UI5-BUTTON': 'Knopf', 'UI5-TOGGLE-BUTTON': 'Knopf', 'UI5-SPLIT-BUTTON': 'Knopf', 'UI5-MENU-ITEM': 'Menü',
  'UI5-TAB': 'Reiter', 'UI5-SEGMENTED-BUTTON-ITEM': 'Umschalter', 'UI5-TOOLBAR-BUTTON': 'Knopf',
};

/** Meldung an die Nutzungsstatistik – ein Fehlschlag betrifft niemanden und bleibt still (fehler_melden.test.ts) */
export function nutzungMelden(url: string, body: unknown) {
  api.post(url, body).catch(() => undefined);
}

let app = '';
/** Shell: welche App gerade offen ist (Route wie im Menü, z. B. /tco/vorstand/:id) */
export function klickApp(pfad: string) { app = pfad; }

/** Text eines Ziels: sichtbarer Text, sonst Attribut text, Tooltip oder Accessible Name (Symbol-Knöpfe) */
export function klickText(el: Element): string {
  const roh = (el.getAttribute('text') || (el.textContent ?? '').trim() || el.getAttribute('tooltip')
    || el.getAttribute('accessible-name') || el.getAttribute('title') || el.getAttribute('icon') || '').replace(/\s+/g, ' ').trim();
  return roh.replace(/\d+/g, '#').slice(0, 80);
}

let puffer: { pfad: string; art: string; text: string }[] = [];
let uhr: ReturnType<typeof setTimeout> | null = null;
function senden() {
  uhr = null;
  if (!puffer.length) return;
  const teil = puffer.splice(0, 50);
  nutzungMelden('/api/nutzung/aktionen', { aktionen: teil });
  if (puffer.length) uhr = setTimeout(senden, 1000);
}

function klick(e: Event) {
  if (!app) return;
  for (const t of e.composedPath()) {
    if (!(t instanceof Element)) continue;
    const art = ZIELE[t.tagName];
    if (!art) continue;
    const text = klickText(t);
    if (text && !/^[#.,:\-\s€]*$/.test(text)) puffer.push({ pfad: app, art, text });
    break;
  }
  if (puffer.length && !uhr) uhr = setTimeout(senden, 5000);
}

let an = false;
export function klickNutzungStarten() {
  if (an || typeof document === 'undefined') return;
  an = true;
  document.addEventListener('click', klick, true);
  // beim Verlassen der Seite den Rest noch senden
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') senden(); });
}
