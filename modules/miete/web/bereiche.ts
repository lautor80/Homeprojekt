import type { NavEntry } from '@core/platform';

/**
 * Haus als Einstieg (26.12.2026, Torsten): Man wählt zuerst das Haus, darin stehen vier Reiter und das Zahnrad. Die bisherigen
 * Apps sind die Bereiche des Hauses: /miete/h/<Haus>/<Bereich>. Hier stehen die Regeln ohne Oberfläche – welche Bereiche jemand
 * sieht, wohin die alten Adressen (Push-Nachrichten, Arbeitsvorrat, Lesezeichen) führen und wie das Menü aussieht.
 */
export interface HausKurz {
  id: number; bezeichnung: string; nutzung: 'vermietet' | 'eigen'; sort: number;
  /** Balkonkraftwerk vorhanden (Einstellungen des Hauses) */
  pv: boolean;
  /** eigener Zugriff im Haus: beschränkt überhaupt, ganzes Haus oder nur einzelne Wohnungen */
  zugriff: { eingeschraenkt: boolean; ganzesHaus: boolean; einheiten: number[] };
}
type Darf = (p?: string) => boolean;

interface Teil { key: string; text: string; recht: string; /** App im Menü (Rechte, Hilfe, Statistik) */ app: string; ganzesHaus?: boolean; nur?: (h: HausKurz) => boolean }
export interface Reiter { key: string; text: string; teile: Teil[] }

const vermietet = (h: HausKurz) => h.nutzung !== 'eigen';
const STAMM = 'miete.stammdaten:display';
export const REITER: Reiter[] = [
  { key: 'ueberblick', text: 'Überblick', teile: [
    { key: 'ueberblick', text: 'Aktuell', recht: 'miete.uebersicht:display', app: '/miete/uebersicht', ganzesHaus: true },
    { key: 'zahlen', text: 'Jahr in Zahlen', recht: 'miete.uebersicht:display', app: '/miete/uebersicht', ganzesHaus: true },
  ] },
  { key: 'zaehler', text: 'Zähler', teile: [
    { key: 'zaehler', text: 'Zähler', recht: 'miete.zaehler:display', app: '/miete/zaehler' },
    { key: 'auswertung', text: 'Auswertung', recht: 'miete.zaehler:display', app: '/miete/zaehler' },
    { key: 'balkonkraftwerk', text: 'Balkonkraftwerk', recht: 'miete.pv:display', app: '/miete/balkonkraftwerk', ganzesHaus: true, nur: (h) => h.pv },
  ] },
  { key: 'kosten', text: 'Kosten', teile: [
    { key: 'kosten', text: 'Rechnungen', recht: 'miete.kosten:display', app: '/miete/kosten', ganzesHaus: true },
    { key: 'wiederkehrend', text: 'Wiederkehrend', recht: 'miete.kosten:display', app: '/miete/kosten', ganzesHaus: true },
    { key: 'versorgung', text: 'Verträge', recht: 'miete.versorgung:display', app: '/miete/versorgung' },
  ] },
  { key: 'mieter', text: 'Mieter', teile: [
    { key: 'mieter', text: 'Mieter', recht: STAMM, app: '/miete/haus', nur: vermietet },
    { key: 'einnahmen', text: 'Mieteingänge', recht: 'miete.zahlungen:display', app: '/miete/einnahmen', nur: vermietet },
    { key: 'abrechnung', text: 'Abrechnung', recht: 'miete.abrechnung:display', app: '/miete/abrechnung', nur: vermietet },
  ] },
];
/** hinter dem Zahnrad neben dem Hausnamen */
export const EINSTELLUNGEN: Reiter = { key: 'einstellungen', text: 'Einstellungen', teile: [
  { key: 'haus', text: 'Haus', recht: STAMM, app: '/miete/haus' },
  { key: 'wohnungen', text: 'Wohnungen', recht: STAMM, app: '/miete/haus' },
  { key: 'kostenarten', text: 'Kostenarten', recht: STAMM, app: '/miete/haus' },
] };
const ALLE = [...REITER, EINSTELLUNGEN];

/** eines davon genügt, um ein Haus zu öffnen */
export const HAUS_RECHTE = [...new Set(ALLE.flatMap((r) => r.teile.map((t) => t.recht)))].join('|');

const sichtbar = (r: Reiter, can: Darf, h: HausKurz): Reiter =>
  ({ ...r, teile: r.teile.filter((t) => can(t.recht) && (!t.ganzesHaus || h.zugriff.ganzesHaus) && (!t.nur || t.nur(h))) });
/** Reiter des Hauses für den Benutzer; leere entfallen */
export const reiterFuer = (can: Darf, h: HausKurz): Reiter[] => REITER.map((r) => sichtbar(r, can, h)).filter((r) => r.teile.length);
export const einstellungenFuer = (can: Darf, h: HausKurz): Reiter | null => { const e = sichtbar(EINSTELLUNGEN, can, h); return e.teile.length ? e : null; };

/**
 * Bereich, der wirklich geöffnet wird: Den gewünschten gibt es im anderen Haus vielleicht nicht (selbst bewohnt, kein
 * Balkonkraftwerk) – dann der erste Teil seines Reiters, sonst der erste Reiter.
 */
export function bereichWaehlen(wunsch: string | undefined, can: Darf, h: HausKurz): string | null {
  const da = [...reiterFuer(can, h), ...[einstellungenFuer(can, h)].filter((x): x is Reiter => !!x)];
  // „Wer liest ab“ steht bei den Mietern, im selbst bewohnten Haus in den Einstellungen
  const w = wunsch === 'zugriff' ? (vermietet(h) ? 'mieter' : 'haus') : wunsch;
  if (da.some((r) => r.teile.some((t) => t.key === w))) return w!;
  const reiter = ALLE.find((r) => r.key === w || r.teile.some((t) => t.key === w));
  return (da.find((r) => r.key === reiter?.key) ?? da[0])?.teile[0].key ?? null;
}

export const hausPfad = (haus: number, bereich?: string) => `/miete/h/${haus}${bereich && bereich !== 'ueberblick' ? `/${bereich}` : ''}`;

/** App zu einer Adresse im Haus – Hilfe, Handbuch und Nutzungsstatistik zählen weiter je App */
export function appPfad(adresse: string): string | null {
  const m = /^\/miete\/h\/[^/]+(?:\/([^/]+))?$/.exec(adresse);
  if (!m) return null;
  return ALLE.flatMap((r) => r.teile).find((t) => t.key === (m[1] ?? 'ueberblick'))?.app ?? '/miete/uebersicht';
}

/** Bereich einer bisherigen Adresse; `rest` = übrige Angaben (Jahr, Eintrag, Mieterwechsel …). null = kein Bereich eines Hauses */
export function alteAdresse(pfad: string, suche: string): { haus: number | null; bereich: string; rest: string } | null {
  const p = new URLSearchParams(suche);
  const haus = Number(p.get('haus')) || null;
  const tab = p.get('tab'), reiter = p.get('reiter');
  let bereich: string | null = null;
  switch (pfad) {
    case '/miete/uebersicht': bereich = tab === 'zahlen' ? 'zahlen' : 'ueberblick'; break;
    case '/miete/haus': bereich = p.get('wechsel') ? 'mieter' : tab ?? 'mieter'; break;
    case '/miete/kosten': bereich = reiter === 'wiederkehrend' ? 'wiederkehrend' : reiter === 'versorgung' ? 'versorgung' : 'kosten'; break;
    case '/miete/zaehler': bereich = tab === 'auswertung' ? 'auswertung' : 'zaehler'; break;
    case '/miete/balkonkraftwerk': case '/miete/versorgung': case '/miete/einnahmen': case '/miete/abrechnung': bereich = pfad.slice(7); break;
    default: return null;
  }
  for (const k of ['haus', 'tab', 'reiter']) p.delete(k);
  return { haus, bereich, rest: p.size ? `?${p}` : '' };
}

/** Mieter („Meine Wohnung“, ohne Pflege der Stammdaten) und wer nur Zählerstände erfasst, behalten ihre festen Seiten */
export const hausEinstieg = (can: Darf) => !(can('miete.meine:display') && !can('miete.stammdaten:edit')) && ALLE.some((r) => r.teile.some((t) => can(t.recht)));

const ALLE_HAEUSER = '/miete/uebersicht';
/**
 * Menü der Vermietung: „Alle Häuser“ und je Haus ein Eintrag statt der einzelnen Apps. Mit nur einem Haus steht es allein da.
 * undefined = Häuser noch nicht geladen, null oder leer = nicht lesbar bzw. noch keins: dann die festen Apps.
 */
export function menueBauen(eintraege: NavEntry[], haeuser: HausKurz[] | null | undefined, can: Darf, kennzahl?: (haus: number | null) => NonNullable<NavEntry['kachel']>['kpi']): NavEntry[] {
  if (!hausEinstieg(can) || (haeuser !== undefined && !haeuser?.length)) return eintraege;
  return eintraege.map((g) => {
    const apps = g.children ?? [];
    // Reiter braucht das Haus für mindestens einen der sichtbaren Teile
    const hs = (haeuser ?? []).filter((h) => bereichWaehlen(undefined, can, h));
    const alle = apps.find((e) => e.path === ALLE_HAEUSER);
    const zahl = (h: number | null) => (alle && kennzahl ? { kpi: kennzahl(h) } : {});
    return { ...g, children: [
      ...(alle && hs.length !== 1 ? [{ ...alle, text: 'Alle Häuser', icon: 'bar-chart', kachel: { subtitle: 'Was in allen Häusern zu tun ist', ...zahl(null) } }] : []),
      ...hs.map((h) => ({ text: h.bezeichnung, icon: h.nutzung === 'eigen' ? 'home' : 'building', path: hausPfad(h.id),
        kachel: { subtitle: h.nutzung === 'eigen' ? 'Selbst bewohnt: Zähler, Kosten' : 'Zähler, Kosten, Mieter', ...(h.zugriff.ganzesHaus ? zahl(h.id) : {}) } })),
      // Stände erfassen, ohne die Zähler zu sehen (Hausmeister): seine Handy-Erfassung bleibt ein eigener Eintrag
      ...(can('miete.zaehler:display') ? [] : apps.filter((e) => e.path === '/miete/zaehler')),
    ] };
  });
}
/** Offene Punkte eines Hauses: Mit mehreren Häusern nennt jeder Link sein Haus */
export const imHaus = <T extends { pfad: string }>(aufgaben: T[], haus: number, anzahlHaeuser: number): T[] =>
  (anzahlHaeuser < 2 ? aufgaben : aufgaben.filter((a) => Number(new URLSearchParams(a.pfad.split('?')[1] ?? '').get('haus')) === haus));
