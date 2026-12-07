/**
 * Freitext in Textstücke und Links zerlegen, damit Adressen in Beschreibungen (z. B. „Anfahrt: https://…“ bei
 * Auswärtsspielen) anklickbar sind statt nur als Text dazustehen. Satzzeichen am Ende („…/route).“) gehören nicht zum Link.
 */
export type TextTeil = { text: string } | { text: string; href: string };

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
const ENDE_RE = /[.,;:!?)\]}'"»“”]+$/;

/** Kurze, lesbare Beschriftung: Google-Maps-Links als „Google Maps“, sonst die Adresse selbst */
export function linkBeschriftung(href: string): string {
  try {
    const u = new URL(href);
    if (/(^|\.)google\.[a-z.]+$/i.test(u.hostname) && u.pathname.startsWith('/maps')) return 'Google Maps';
    if (/^maps\.(google|app\.goo)\./i.test(u.hostname) || u.hostname === 'goo.gl' && u.pathname.startsWith('/maps')) return 'Google Maps';
  } catch { /* keine gültige URL – Text unverändert */ }
  return '';
}

export function textMitLinks(text: string): TextTeil[] {
  const teile: TextTeil[] = [];
  let pos = 0;
  for (const m of text.matchAll(URL_RE)) {
    let roh = m[0];
    const rest = roh.match(ENDE_RE)?.[0] ?? '';
    // schließende Klammer behalten, wenn sie im Link selbst geöffnet wurde (Wikipedia-Stil)
    let abschneiden = rest.length;
    if (rest.startsWith(')') && (roh.slice(0, -rest.length).match(/\(/g)?.length ?? 0) > (roh.slice(0, -rest.length).match(/\)/g)?.length ?? 0)) abschneiden -= 1;
    roh = roh.slice(0, roh.length - abschneiden);
    const start = m.index ?? 0;
    if (start > pos) teile.push({ text: text.slice(pos, start) });
    const href = /^www\./i.test(roh) ? `https://${roh}` : roh;
    teile.push({ text: linkBeschriftung(href) || roh, href });
    pos = start + roh.length;
  }
  if (pos < text.length) teile.push({ text: text.slice(pos) });
  return teile;
}
