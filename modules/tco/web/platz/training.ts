/**
 * Training im Trainingsplaner: Daten des Dialogs und reine Rechnungen (ohne Oberfläche testbar) – Zeitraum ab einem Datum teilen,
 * Block verschieben, Blöcke im Wochenraster nebeneinander legen.
 */
export type BelegungsArt = 'TRAINING' | 'SCHNUPPER' | 'SPERRE' | 'VERANSTALTUNG';
export interface TrainerWahl { adrnr: string; name: string }
/** eingeteilter Trainer; leer = ganze Laufzeit bzw. ganze Uhrzeit des Zeitraums */
export interface Einteilung { adrnr: string; datum_von: string | null; datum_bis: string | null; zeit_von: string | null; zeit_bis: string | null }
/** Wiederholung im Dialog: wöchentlich (Vorgabe), alle zwei Wochen oder monatlich am gleichen Wochentag (z. B. jeder 2. Dienstag) */
export type Wiederholung = 'W' | '2W' | 'M';
export interface Zeitraum {
  id: number | null; datum_von: string; datum_bis: string; wochentage: string; zeit_von: string; zeit_bis: string; plaetze: number[]; trainer: Einteilung[];
  /** nur im Dialog: „2W“ und „M“ werden beim Sichern zu einzelnen Terminen (`ausgeben`), gespeichert wird das Feld nicht */
  wiederholung?: Wiederholung;
}
export interface Training {
  ids: number[]; bezeichnung: string; art: BelegungsArt; gruppe: string | null; hinweis: string | null; ferien_frei: boolean;
  status: 'AKTIV' | 'ENTWURF' | 'INAKTIV'; zeitraeume: Zeitraum[];
}
/** Zeile aus dem Server (feste Belegung) */
export interface Belegungszeile extends Omit<Zeitraum, 'id'> {
  id: number; bezeichnung: string; art: BelegungsArt; gruppe: string | null; hinweis: string | null; ferien_frei: boolean; aktiv: boolean; entwurf: boolean; training_id: number | null;
}

export const min = (z: string) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));
export const uhr = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const plusTage = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Montag der Woche, in der der Tag liegt */
export const montagVon = (iso: string) => plusTage(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));

/** Training einer Zeile samt aller Zeiträume, die dazugehören */
export function trainingAus(f: Belegungszeile, alle: Belegungszeile[]): Training {
  const zeilen = f.training_id === null ? [f] : alle.filter((x) => x.training_id === f.training_id);
  return {
    ids: zeilen.map((x) => x.id), bezeichnung: f.bezeichnung, art: f.art, gruppe: f.gruppe, hinweis: f.hinweis, ferien_frei: f.ferien_frei,
    status: f.entwurf ? 'ENTWURF' : f.aktiv ? 'AKTIV' : 'INAKTIV',
    zeitraeume: [...zeilen].sort((a, b) => a.datum_von.localeCompare(b.datum_von) || a.wochentage.localeCompare(b.wochentage) || a.zeit_von.localeCompare(b.zeit_von))
      .map((x) => ({ id: x.id, datum_von: x.datum_von, datum_bis: x.datum_bis, wochentage: x.wochentage, zeit_von: x.zeit_von, zeit_bis: x.zeit_bis, plaetze: x.plaetze, trainer: x.trainer })),
  };
}

export function neuesTraining(heute: string, v: {
  von?: string; bis: string; wochentag?: number; wochentage?: string; zeit_von?: string; zeit_bis?: string; plaetze?: number[]; status?: Training['status'];
  /** Vorgabe „Sperrzeit / Veranstaltung“ statt Training: ohne Ferienfreigabe, eigene Bezeichnung */
  art?: BelegungsArt; bezeichnung?: string; hinweis?: string | null;
}): Training {
  const art = v.art ?? 'TRAINING';
  const training = art === 'TRAINING' || art === 'SCHNUPPER';
  return {
    ids: [], bezeichnung: v.bezeichnung ?? BEZEICHNUNG[art], art, gruppe: null, hinweis: v.hinweis ?? null, ferien_frei: training, status: v.status ?? 'AKTIV',
    zeitraeume: [{ id: null, datum_von: v.von ?? heute, datum_bis: v.bis, wochentage: v.wochentage || String(v.wochentag ?? 1), zeit_von: v.zeit_von ?? '16:00', zeit_bis: v.zeit_bis ?? '18:00', plaetze: v.plaetze ?? [], trainer: [] }],
  };
}
/** Vorgabe der Bezeichnung je Art – wird mitgeführt, solange sie noch nicht überschrieben ist */
export const BEZEICHNUNG: Record<BelegungsArt, string> = { TRAINING: 'Jugendtraining', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };

const isoWt = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** n-ter Wochentag im Monat (1–4, 5 = letzter) – wie in der Serienbuchung */
function nterWochentag(jahr: number, monat: number, wt: number, n: number): string | null {
  const versatz = (wt - isoWt(new Date(Date.UTC(jahr, monat, 1, 12)).toISOString().slice(0, 10)) + 7) % 7;
  const tage = new Date(Date.UTC(jahr, monat + 1, 0, 12)).getUTCDate();
  let d = 1 + versatz + (Math.min(n, 4) - 1) * 7;
  if (n >= 5) while (d + 7 <= tage) d += 7;
  return d <= tage ? new Date(Date.UTC(jahr, monat, d, 12)).toISOString().slice(0, 10) : null;
}

/**
 * Einzelne Termine eines Zeitraums, der nicht jede Woche gilt: alle zwei Wochen ab dem ersten passenden Tag bzw. monatlich am
 * gleichen Wochentag im Monat wie der erste Termin. Feste Belegungen kennen nur „jede Woche“ – solche Zeiten werden darum als
 * einzelne Tage gespeichert (ein Zeitraum je Termin, verbunden über das Training).
 */
export function einzelTermine(z: Pick<Zeitraum, 'datum_von' | 'datum_bis' | 'wochentage'>, w: Wiederholung): string[] {
  const out = new Set<string>();
  for (const k of new Set(z.wochentage)) {
    const erster = plusTage(z.datum_von, (Number(k) - isoWt(z.datum_von) + 7) % 7);
    if (w === 'M') {
      const n = Math.ceil(Number(erster.slice(8, 10)) / 7);
      let j = Number(erster.slice(0, 4)), m = Number(erster.slice(5, 7)) - 1;
      for (let i = 0; i < 60 && `${j}-${String(m + 1).padStart(2, '0')}-01` <= z.datum_bis; i++) {
        const d = nterWochentag(j, m, Number(k), n);
        if (d && d >= erster && d <= z.datum_bis) out.add(d);
        m++; if (m > 11) { m = 0; j++; }
      }
    } else {
      for (let d = erster; d <= z.datum_bis; d = plusTage(d, w === '2W' ? 14 : 7)) out.add(d);
    }
  }
  return [...out].sort();
}

/** höchstens so viele einzelne Termine entstehen aus einem Zeitraum (der Server nimmt 60 Zeiträume je Training) */
export const MAX_EINZEL = 40;

/**
 * Training, wie es der Server bekommt: Zeiträume mit „alle zwei Wochen“ oder „monatlich“ werden zu einzelnen Terminen. `herkunft`
 * nennt zu jedem ausgegebenen Zeitraum den Index im Dialog (für die Vorschau).
 */
export function ausgeben(t: Training): { training: Training; herkunft: number[] } {
  const herkunft: number[] = [];
  const zeitraeume = t.zeitraeume.flatMap((z, i) => {
    const { wiederholung: w, ...rest } = z;
    if (!w || w === 'W' || z.datum_von === z.datum_bis) { herkunft.push(i); return [rest]; }
    return einzelTermine(z, w).slice(0, MAX_EINZEL).map((d, n) => {
      herkunft.push(i);
      return { ...rest, id: n === 0 ? rest.id : null, datum_von: d, datum_bis: d, wochentage: String(isoWt(d)), trainer: rest.trainer.map((x) => ({ ...x, datum_von: null, datum_bis: null })) };
    });
  });
  return { training: { ...t, zeitraeume }, herkunft };
}

/** Trainer auf einen kürzeren Zeitraum begrenzen; wer dort nicht eingeteilt ist, fällt weg */
function zuschneiden(l: Einteilung[], von: string, bis: string): Einteilung[] {
  return l.filter((t) => (t.datum_von ?? von) <= bis && (t.datum_bis ?? bis) >= von)
    .map((t) => ({ ...t, datum_von: t.datum_von && t.datum_von > von ? t.datum_von : null, datum_bis: t.datum_bis && t.datum_bis < bis ? t.datum_bis : null }));
}

/** Zeitraum teilen: bisheriger Stand bis zum Vortag, ab `ab` ein neuer Zeitraum mit denselben Angaben */
export function teilen(z: Zeitraum, ab: string): [Zeitraum, Zeitraum] {
  const vortag = plusTage(ab, -1);
  return [
    { ...z, datum_bis: vortag, trainer: zuschneiden(z.trainer, z.datum_von, vortag) },
    { ...z, id: null, datum_von: ab, trainer: zuschneiden(z.trainer, ab, z.datum_bis) },
  ];
}

/**
 * Block im Raster verschoben oder verlängert. Läuft der Zeitraum schon, gilt die Änderung ab morgen (die Vergangenheit bleibt für
 * Abrechnung und Statistik stehen). Gilt der Zeitraum an mehreren Wochentagen, betrifft das Ziehen nur den gezogenen Tag.
 */
export function verschieben(t: Training, index: number, e: { vonTag: number; tag: number; zeit_von: string; zeit_bis: string }, heute: string): Training {
  const z = t.zeitraeume[index];
  const raus: Zeitraum[] = [];
  let ziel = z;
  if (z.datum_von <= heute && z.datum_bis > heute) { const [alt, neu] = teilen(z, plusTage(heute, 1)); raus.push(alt); ziel = neu; }
  const andere = ziel.wochentage.replace(String(e.vonTag), '');
  if (andere) { raus.push({ ...ziel, wochentage: andere }); ziel = { ...ziel, id: null }; }
  // Teilzeiten der Trainer wandern mit; beim Verkürzen werden sie an die neue Uhrzeit angepasst
  const versatz = min(e.zeit_von) - min(ziel.zeit_von);
  const trainer = ziel.trainer.flatMap((x) => {
    if (!x.zeit_von || !x.zeit_bis) return [x];
    const von = Math.max(min(e.zeit_von), min(x.zeit_von) + versatz), bis = Math.min(min(e.zeit_bis), min(x.zeit_bis) + versatz);
    return bis > von ? [{ ...x, zeit_von: uhr(von), zeit_bis: uhr(bis) }] : [];
  });
  raus.push({ ...ziel, wochentage: String(e.tag), zeit_von: e.zeit_von, zeit_bis: e.zeit_bis, trainer });
  return { ...t, zeitraeume: [...t.zeitraeume.slice(0, index), ...raus, ...t.zeitraeume.slice(index + 1)] };
}

/** Überlappende Blöcke eines Tages nebeneinander: Spur und Zahl der Spuren ihrer Gruppe */
export function spuren<T extends { von: number; bis: number }>(l: T[]): (T & { spur: number; spuren: number })[] {
  const out: (T & { spur: number; spuren: number })[] = [];
  let gruppe: (T & { spur: number; spuren: number })[] = [];
  let ende = -1;
  const fertig = () => { const n = Math.max(0, ...gruppe.map((x) => x.spur)) + 1; for (const x of gruppe) x.spuren = n; out.push(...gruppe); gruppe = []; };
  for (const x of [...l].sort((a, b) => a.von - b.von || b.bis - a.bis)) {
    if (x.von >= ende && gruppe.length) fertig();
    let s = 0;
    while (gruppe.some((g) => g.spur === s && g.bis > x.von)) s++;
    gruppe.push({ ...x, spur: s, spuren: 1 });
    ende = Math.max(gruppe.length === 1 ? 0 : ende, x.bis);
  }
  if (gruppe.length) fertig();
  return out;
}
