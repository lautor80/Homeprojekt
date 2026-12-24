import '@ui5/webcomponents/dist/Button.js';
import '@ui5/webcomponents-icons/dist/decline.js';

/**
 * WhatsApp öffnen – ein Weg für alle Apps (24.12.2026). Der Server liefert immer https://wa.me/… (server: `whatsappLink`):
 *
 *   Rechner       die installierte WhatsApp-App (whatsapp://send…), ohne Browserfenster. Ob eine App aufgeht, verrät der Browser
 *                 nicht. Deshalb bietet eine Hinweisleiste „Im Browser öffnen“ an; wer das wählt, bekommt auf diesem Gerät
 *                 künftig gleich den Browser (umkehrbar über dieselbe Leiste).
 *   Handy/Tablet  unverändert wa.me – das Betriebssystem übergibt selbst an die App.
 *
 * Gesendet wird immer von Hand in WhatsApp.
 */
export type WhatsAppWeg = 'app' | 'browser';

const SCHLUESSEL = 'portal.whatsapp.weg';
/** Chrome und Edge starten unter Windows keine App mit einer Adresse über 2048 Zeichen (ohne Meldung) – mit Abstand darunter bleiben */
export const APP_LAENGE = 1900;

/** https://wa.me/<nummer>?text=… → whatsapp://send?phone=…&text=…; null = keine solche Adresse oder zu lang für die App */
export function appAdresse(url: string): string | null {
  const m = /^https:\/\/wa\.me\/(\d+)(?:\?text=([^&#]*))?$/.exec(url);
  if (!m) return null;
  const app = `whatsapp://send?phone=${m[1]}${m[2] ? `&text=${m[2]}` : ''}`;
  return app.length <= APP_LAENGE ? app : null;
}

/** Handy oder Tablet? iPads melden sich als Mac, haben aber einen Touchscreen */
export const istMobilgeraet = (n: { userAgent: string; maxTouchPoints?: number }): boolean =>
  /Android|iPhone|iPad|iPod/i.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && (n.maxTouchPoints ?? 0) > 1);

/** Lässt sich hier zwischen App und Browser wählen? (nur am Rechner) */
export const whatsappWaehlbar = (): boolean => !istMobilgeraet(navigator);

function weg(): WhatsAppWeg {
  if (!whatsappWaehlbar()) return 'browser';
  try { return localStorage.getItem(SCHLUESSEL) === 'browser' ? 'browser' : 'app'; } catch { return 'app'; }
}

function merken(w: WhatsAppWeg) {
  try { if (w === 'browser') localStorage.setItem(SCHLUESSEL, w); else localStorage.removeItem(SCHLUESSEL); } catch { /* privater Modus: gilt nur für diesen Klick */ }
}

interface Optionen {
  /** false: keine Hinweisleiste, weil der Dialog den anderen Weg selbst anbietet */
  hinweis?: boolean;
}

/**
 * Für Knöpfe, die die Adresse erst beim Server holen: sofort im Klick aufrufen (der Browser blockiert ein Fenster, das erst nach
 * der Wartezeit aufgeht), danach `oeffnen(url)` oder bei einem Fehler `abbrechen()`. `oeffnen` nennt den benutzten Weg.
 */
export function whatsappStarten({ hinweis = true }: Optionen = {}) {
  const ziel = weg();
  const fenster = ziel === 'browser' ? window.open('about:blank', '_blank') : null;
  return {
    abbrechen: () => { fenster?.close(); },
    oeffnen: (url: string): WhatsAppWeg => {
      if (ziel === 'browser') {
        if (fenster) fenster.location.href = url; else window.open(url, '_blank');
        if (hinweis && whatsappWaehlbar()) browserHinweis(url);
        return 'browser';
      }
      const app = appAdresse(url);
      if (!app) {
        const offen = window.open(url, '_blank');
        if (!offen) leiste('Die Nachricht ist zu lang für die WhatsApp-App.', 'Im Browser öffnen', () => window.open(url, '_blank'));
        return 'browser';
      }
      appStarten(app);
      if (hinweis) leiste('WhatsApp-App wird geöffnet. Passiert nichts?', 'Im Browser öffnen', () => { whatsappUeber('browser', url); browserHinweis(url); });
      return 'app';
    },
  };
}

/** WhatsApp mit einer bekannten Adresse öffnen (Knöpfe und Links ohne Serveraufruf) */
export const whatsappOeffnen = (url: string, o?: Optionen): WhatsAppWeg => whatsappStarten(o).oeffnen(url);

/** ausdrücklich diesen Weg nehmen und für dieses Gerät merken */
export function whatsappUeber(w: WhatsAppWeg, url: string): WhatsAppWeg {
  merken(w);
  return whatsappOeffnen(url, { hinweis: false });
}

const browserHinweis = (url: string) => leiste('WhatsApp öffnet auf diesem Gerät im Browser.', 'Wieder die App verwenden', () => whatsappUeber('app', url));

/** über einen Link statt location.href: Die Seite bleibt stehen, auch wenn es keine App gibt */
function appStarten(adresse: string) {
  const a = document.createElement('a');
  a.href = adresse;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const DAUER = 30_000;
let schliessen: (() => void) | null = null;

/** Hinweisleiste unten mit einem Knopf; als Popover, damit sie auch über einem offenen Dialog liegt */
function leiste(text: string, knopf: string, tun: () => void) {
  schliessen?.();
  const el = document.createElement('div');
  el.className = 'portal-whatsapp-leiste';
  el.setAttribute('popover', 'manual');
  el.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = text;
  const button = (eigenschaften: Record<string, unknown>, beschriftung: string, klick: () => void) => {
    const b = Object.assign(document.createElement('ui5-button'), eigenschaften);
    b.textContent = beschriftung;
    b.addEventListener('click', klick);
    return b;
  };
  const zu = () => { clearTimeout(uhr); el.remove(); if (schliessen === zu) schliessen = null; };
  const uhr = setTimeout(zu, DAUER);
  schliessen = zu;
  el.append(span, button({}, knopf, () => { zu(); tun(); }),
    button({ icon: 'decline', design: 'Transparent', tooltip: 'Hinweis schließen', accessibleName: 'Hinweis schließen' }, '', zu));
  document.body.appendChild(el);
  try { el.showPopover(); } catch { /* ältere Browser: normale Leiste */ }
}
