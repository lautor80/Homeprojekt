/**
 * Letzte Bedienung im Browser (Klick, Tippen, Wischen) – für die Abmeldung bei Inaktivität (Administration → System →
 * Sicherheit, server/src/auth.ts). Jede Anfrage an die API trägt „x-portal-aktiv: 1“, wenn in den letzten zwei Minuten
 * jemand das Portal bedient hat. Abfragen im Hintergrund (Glocke, Arbeitsvorrat, Sitzungsprüfung) halten die Sitzung so
 * nicht am Leben. Gemeinsam für alle Tabs über localStorage.
 */
const SCHLUESSEL = 'portal.zuletztAktiv';
const FRISCH_MS = 2 * 60_000;
let zuletzt = Date.now();
let geschrieben = 0;

function merken() {
  zuletzt = Date.now();
  // höchstens alle 10 Sekunden in den gemeinsamen Speicher (andere Tabs)
  if (zuletzt - geschrieben > 10_000) {
    geschrieben = zuletzt;
    try { localStorage.setItem(SCHLUESSEL, String(zuletzt)); } catch { /* privater Modus */ }
  }
}

if (typeof window !== 'undefined') {
  for (const ereignis of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) {
    window.addEventListener(ereignis, merken, { capture: true, passive: true });
  }
}

/** Wurde das Portal (in irgendeinem Tab) in den letzten zwei Minuten bedient? */
export function kuerzlichAktiv(jetzt = Date.now()): boolean {
  let anderer = 0;
  try { anderer = Number(localStorage.getItem(SCHLUESSEL) ?? 0); } catch { /* privater Modus */ }
  return jetzt - Math.max(zuletzt, anderer) < FRISCH_MS;
}
