import { useLayoutEffect, type RefObject } from 'react';

/**
 * Rücksprung auf der Startseite (Wunsch Torsten 15.12.2026): Wer aus dem Menü (Kacheln) eine App öffnet und zurückkommt –
 * per Zurück-Knopf des Browsers, Home in der Kopfzeile oder Seitenleiste –, landet wieder bei der Kachel, von der er kam.
 *
 * Gemerkt wird je Browser-Tab (sessionStorage), welche Kachel in welchem Bereich angeklickt wurde – „FI-Belege“ steht
 * z. B. unter Favoriten und unter Finanzen. Zusätzlich die Rollposition als Rückfall, falls die Kachel nicht mehr da ist.
 * Gesprungen wird zur Kachel, nicht auf eine Pixelposition: Kennzahlen der Kacheln werden nachgeladen und verschieben
 * die Seite. Bis die Seite zur Ruhe kommt, wird nachjustiert – es sei denn, der Benutzer rollt selbst.
 */
const SCHLUESSEL = 'portal.start.ruecksprung';
/** so lange nach dem Laden der Startseite wird bei Höhenänderungen nachjustiert */
const NACHJUSTIEREN_MS = 2500;
/** gemerkte Stelle gilt nur kurz – wer erst morgen zurückkommt, startet oben */
const GUELTIG_MS = 12 * 60 * 60 * 1000;

interface Merker { anker: string; top: number; zeit: number }

/** Kennung einer Kachel auf der Startseite: Bereich + Pfad */
export function startAnker(bereich: string, pfad: string): string {
  return `${bereich}|${pfad}`;
}

/** Rollbereich der Startseite: der Inhaltsbereich der Shell (sonst das Dokument) */
function rollbereich(el: HTMLElement | null): HTMLElement {
  return (el?.closest('.portal-content') as HTMLElement | null) ?? (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

function lesen(): Merker | null {
  try {
    const roh = sessionStorage.getItem(SCHLUESSEL);
    if (!roh) return null;
    const m = JSON.parse(roh) as Merker;
    return typeof m?.anker === 'string' && Date.now() - (m.zeit ?? 0) < GUELTIG_MS ? m : null;
  } catch { return null; }
}

/** Vor dem Öffnen einer App aufrufen: merkt Kachel und Rollposition */
export function startStelleMerken(anker: string, kachel?: HTMLElement | null) {
  try {
    const m: Merker = { anker, top: rollbereich(kachel ?? null).scrollTop, zeit: Date.now() };
    sessionStorage.setItem(SCHLUESSEL, JSON.stringify(m));
  } catch { /* privater Modus o. Ä.: dann eben ohne Rücksprung */ }
}

function kachelZu(wurzel: HTMLElement, anker: string): HTMLElement | null {
  for (const el of wurzel.querySelectorAll<HTMLElement>('[data-start-anker]')) if (el.dataset.startAnker === anker) return el;
  return null;
}

/** Auf der Startseite: springt nach dem Aufbau zur gemerkten Kachel und hebt sie kurz hervor */
export function useStartRuecksprung(wurzelRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const wurzel = wurzelRef.current;
    const m = lesen();
    if (!wurzel || !m) return;
    // nur einmal: wer danach über die Seitenleiste eine App öffnet und zurückkommt, startet wieder oben
    try { sessionStorage.removeItem(SCHLUESSEL); } catch { /* egal */ }
    const bereich = rollbereich(wurzel);

    const springen = (sanft: boolean) => {
      const k = kachelZu(wurzel, m.anker);
      if (!k) { bereich.scrollTop = m.top; return null; }
      const ziel = k.getBoundingClientRect().top - bereich.getBoundingClientRect().top + bereich.scrollTop
        - Math.max(0, (bereich.clientHeight - k.offsetHeight) / 2);
      bereich.scrollTo({ top: Math.max(0, ziel), behavior: sanft ? 'smooth' : 'auto' });
      return k;
    };

    const k = springen(false);
    if (k) {
      k.classList.add('portal-tile--zurueck');
      window.setTimeout(() => k.classList.remove('portal-tile--zurueck'), 1800);
    }

    // Kennzahlen laden nach und ändern die Höhe: nachjustieren, bis der Benutzer selbst rollt oder die Zeit um ist
    let aus = false;
    const beenden = () => {
      if (aus) return;
      aus = true;
      beobachter?.disconnect();
      for (const t of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) bereich.removeEventListener(t, beenden);
      window.clearTimeout(uhr);
    };
    const beobachter = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!aus) springen(false); });
    beobachter?.observe(wurzel);
    for (const t of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) bereich.addEventListener(t, beenden, { passive: true });
    const uhr = window.setTimeout(beenden, NACHJUSTIEREN_MS);
    return beenden;
  }, [wurzelRef]);
}
