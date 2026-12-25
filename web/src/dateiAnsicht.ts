import { alsAppGeoeffnet } from './push';

/**
 * Dateien im Portal ansehen (25.12.2026): Ein neues Fenster hat in der installierten App (Home-Bildschirm) weder Zurück noch
 * Schließen – wer dort ein Foto oder PDF öffnete, musste die App beenden. `dateiAnsehen` zeigt die Datei stattdessen in einem
 * Dialog mit „Schließen“ (components/DateiAnsicht.tsx, einmal in main.tsx eingebunden).
 *
 * In der installierten App lenkt `neueFensterAbfangen` zusätzlich alles um, was Portal-Dateien (/api/… oder blob:) in einem
 * neuen Fenster öffnen will – Links mit target="_blank" und window.open. Im Browser-Tab bleibt es dort beim neuen Tab.
 */
export interface DateiWunsch { url: string; titel?: string }

let zeigen: ((w: DateiWunsch) => void) | null = null;
export const dateiAnsichtAnmelden = (f: ((w: DateiWunsch) => void) | null) => { zeigen = f; };

/** Foto, PDF oder andere Datei in einem Dialog mit „Schließen“ zeigen */
export function dateiAnsehen(url: string, titel?: string): void {
  if (zeigen) zeigen({ url, titel }); else window.location.assign(url);
}

/** Datei des Portals? Nur die gehören in die Dateiansicht, fremde Seiten zeigt das Gerät mit eigenem „Fertig“ */
export function istPortalDatei(url: string, portal: string): boolean {
  try {
    const u = new URL(url, portal);
    return u.origin === new URL(portal).origin && (u.protocol === 'blob:' || u.pathname.startsWith('/api/'));
  } catch { return false; }
}

/** Name aus dem Kopf Content-Disposition (auch filename*= und prozentkodiert) */
export function dateinameAus(kopf: string | null): string | null {
  const m = /filename\*=(?:UTF-8'')?"?([^";]+)"?/i.exec(kopf ?? '') ?? /filename="?([^";]+)"?/i.exec(kopf ?? '');
  if (!m) return null;
  try { return decodeURIComponent(m[1].trim()); } catch { return m[1].trim(); }
}

export function neueFensterAbfangen(): void {
  if (!alsAppGeoeffnet()) return;
  const portal = window.location.origin;
  const original = window.open.bind(window);
  window.open = (url, ziel, merkmale) => {
    if (url && ziel !== '_self' && istPortalDatei(String(url), portal)) { dateiAnsehen(String(url)); return null; }
    return original(url, ziel, merkmale);
  };
  // composedPath: der Link eines ui5-link steckt im Shadow DOM
  window.addEventListener('click', (e) => {
    const a = e.composedPath().find((x): x is HTMLAnchorElement => x instanceof HTMLAnchorElement);
    if (!a || a.target !== '_blank' || a.hasAttribute('download') || !istPortalDatei(a.href, portal)) return;
    e.preventDefault();
    const wirt = a.getRootNode();
    dateiAnsehen(a.href, (a.textContent || (wirt instanceof ShadowRoot ? wirt.host.textContent : ''))?.trim() || a.title || undefined);
  }, true);
}

/**
 * Fenster zum Drucken eigener Inhalte (QR-Code, Notfallblatt): am Rechner ein neues Fenster, in der installierten App ein
 * unsichtbarer Rahmen, damit kein Fenster ohne Rückweg offen bleibt. null = vom Browser blockiert.
 */
export function druckFenster(merkmale: string): Window | null {
  if (!alsAppGeoeffnet()) return window.open('', '_blank', merkmale);
  document.getElementById('portal-druckrahmen')?.remove();
  const rahmen = document.createElement('iframe');
  rahmen.id = 'portal-druckrahmen';
  rahmen.title = 'Druck';
  rahmen.setAttribute('aria-hidden', 'true');
  rahmen.style.cssText = 'position:fixed;left:-200vw;top:0;width:210mm;height:297mm;border:0';
  document.body.appendChild(rahmen);
  return rahmen.contentWindow;
}
