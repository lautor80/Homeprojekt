import { wochenNr, type Erfolge, type Kategorie } from './regeln';

/**
 * Club-Tour – Vereinskollektion und Sammelstücke, ohne Oberfläche und ohne Datenbank (läuft im Browser und auf dem Server).
 *  - Outfits: Artikel nach dem Vorbild des Fanshops (Name, Schnitt, Farben, nachgezeichneter Druck) mit der Bedingung,
 *    unter der man sie sich auf der Tour verdient. Die Figur zeichnet sie in `szene/` (figurLader.ts, druck.ts).
 *  - Kopfbedeckungen und die lange Hose (Sweatpants) als eigene Auswahl.
 *  - Tassen: Sammelstücke, die es nur für einen Turniersieg gibt – jede Tasse folgt fest aus Woche und Kategorie des Turniers.
 * Der Server prüft jede Wahl gegen die Erfolge (`gesperrt`) und liefert die Tassen aus den gewerteten Turniersiegen.
 */

// ---------- Bedingungen ----------
export type Mass = 'siege' | 'turniere' | 'halbfinale' | 'finale' | 'titel' | 'echt' | 'dezember';
/** `frei`: von Anfang an; `rang`: Platz in der Rangliste höchstens `n`; sonst: mindestens `n` vom Maß */
export interface Bedingung { mass: Mass | 'rang' | 'frei'; n: number }
/** Erfolge samt Ranglistenplatz – daran hängt jede Freischaltung */
export interface KollektionStand extends Erfolge { rang?: number | null }
export const KEIN_STAND: KollektionStand = { siege: 0, turniere: 0, halbfinale: 0, titel: 0, finale: 0, echt: 0, dezember: 0, rang: null };

const FREI: Bedingung = { mass: 'frei', n: 0 };
const ab = (mass: Mass | 'rang', n: number): Bedingung => ({ mass, n });
const TEXT: Record<Mass, (n: number) => string> = {
  siege: (n) => (n === 1 ? 'Gewinne dein erstes Spiel' : `Gewinne ${n} Spiele`),
  turniere: (n) => (n === 1 ? 'Spiele dein erstes Turnier' : `Spiele ${n} Turniere`),
  halbfinale: (n) => (n === 1 ? 'Erreiche ein Halbfinale' : `Erreiche ${n}-mal ein Halbfinale`),
  finale: (n) => (n === 1 ? 'Erreiche ein Finale' : `Erreiche ${n}-mal ein Finale`),
  titel: (n) => (n === 1 ? 'Gewinne ein Turnier' : `Gewinne ${n} Turniere`),
  echt: (n) => (n === 1 ? 'Hol dir eine Gutschrift aus echtem Tennis' : `Sammle ${n} Gutschriften aus echtem Tennis`),
  dezember: () => 'Spiele ein Turnier im Dezember',
};
const EINHEIT: Record<Mass, [string, string]> = {
  siege: ['Sieg', 'Siege'], turniere: ['Turnier', 'Turniere'], halbfinale: ['Halbfinale', 'Halbfinals'], finale: ['Finale', 'Finals'], titel: ['Turniersieg', 'Turniersiege'],
  echt: ['Gutschrift', 'Gutschriften'], dezember: ['Turnier im Dezember', 'Turniere im Dezember'],
};
/** Bedingung in Worten (Du-Form) */
export const bedingungText = (b: Bedingung): string => (b.mass === 'frei' ? 'Von Anfang an frei' : b.mass === 'rang' ? `Stehe unter den besten ${b.n} der Rangliste` : TEXT[b.mass](b.n));
export const erfuellt = (b: Bedingung, e: KollektionStand): boolean =>
  (b.mass === 'frei' ? true : b.mass === 'rang' ? e.rang !== null && e.rang !== undefined && e.rang <= b.n : (e[b.mass] ?? 0) >= b.n);
/** Was noch fehlt, z. B. „noch 2 Turniere“; null, wenn die Bedingung erfüllt ist */
export function fortschritt(b: Bedingung, e: KollektionStand): string | null {
  if (erfuellt(b, e)) return null;
  if (b.mass === 'frei') return null;
  if (b.mass === 'rang') return e.rang ? `du stehst auf Platz ${e.rang}` : 'du stehst noch nicht in der Rangliste';
  const fehlt = b.n - (e[b.mass] ?? 0);
  return `noch ${fehlt} ${EINHEIT[b.mass][fehlt === 1 ? 0 : 1]}`;
}

// ---------- Outfits ----------
/** Schnitt des Oberteils: Shirt (kurzer Arm), Sweatshirt, Hoodie (mit Kapuze), Jacke (mit Reißverschluss) */
export type Schnitt = 'shirt' | 'sweat' | 'hoodie' | 'jacke';
export type GruppeId = 'shirts' | 'sweat' | 'jacken' | 'kopf';
export const KOLLEKTION_GRUPPEN: Record<GruppeId, string> = { shirts: 'Shirts', sweat: 'Hoodies & Sweatshirts', jacken: 'Jacken', kopf: 'Kopfbedeckung' };
/**
 * Motive, nachgezeichnet (keine Bilder aus dem Shop): `logo` = Vereinslogo mit Bogenschrift, `emblem` = rundes Emblem
 * mittig, `emblemKlein` = Emblem auf der Brust, `oval` = Oval mit Schriftzug, `jahr` = „1971“, `tennisclub` = „TENNIS CLUB“
 * groß, `platz` = Sandplatz von oben, `welle` = Schriftzug in Wellen, `since` = „Since 1971“, `kreis` = Schrift im Kreis um
 * das Emblem, `streifen` = Querstreifen, `zahl71` = große „71“, `sunday` = „Sunday Tennis Club“, `liebe` = „Oberthal Liebe“,
 * `strick` = Strickmuster, `meister` = Pokal.
 */
export type Motiv = 'logo' | 'emblem' | 'emblemKlein' | 'oval' | 'jahr' | 'tennisclub' | 'platz' | 'welle' | 'since' | 'kreis' | 'streifen' | 'zahl71' | 'sunday' | 'liebe' | 'strick' | 'meister';
export interface Druck { motiv: Motiv; farbe: number; /** zweite Farbe des Motivs */ farbe2?: number }
export interface Artikel {
  /** wie im Fanshop */ name: string; gruppe: Exclude<GruppeId, 'kopf'>; schnitt: Schnitt;
  hemd: number; /** kurze Hose bzw. Rock dazu */ hose: number; /** Kragen und Bündchen */ akzent: number;
  /** immer mit langer Hose (Trainingsanzug) */ hoseLang?: boolean; vorn?: Druck; hinten?: Druck; /** Kurzbeschreibung des Drucks für die Auswahl */ druck: string;
  bedingung: Bedingung;
}
const ROT = 0xc8102e, WEISS = 0xf4f4f0, SCHWARZ = 0x17191d, HELLGRAU = 0xd9dadc, DUNKELGRAU = 0x4a4d52, GRAU = 0x9a9da1, CREME = 0xeee3c9, NEON = 0xd7f23c, GOLD = 0xd9a514;
export const FARBEN = { ROT, WEISS, SCHWARZ, HELLGRAU, DUNKELGRAU, GRAU, CREME, NEON, GOLD };
/**
 * Die Kollektion. Reihenfolge = Reihenfolge in der Umkleide (je Gruppe von leicht nach schwer). Die Kennungen
 * `vereinsshirt`, `training`, `polo`, `trainingsjacke`, `hoodie` und `meister` gab es schon vor der Kollektion – wer eines
 * davon trägt, trägt jetzt den Artikel mit derselben Bedingung.
 */
export const KOLLEKTION = {
  // Shirts
  vereinsshirt: { name: 'Shirt Glory', gruppe: 'shirts', schnitt: 'shirt', hemd: ROT, hose: SCHWARZ, akzent: ROT, vorn: { motiv: 'logo', farbe: WEISS }, druck: 'Vereinslogo in Weiß', bedingung: FREI },
  training: { name: 'Trainingsshirt', gruppe: 'shirts', schnitt: 'shirt', hemd: WEISS, hose: WEISS, akzent: NEON, vorn: { motiv: 'emblemKlein', farbe: ROT }, druck: 'Emblem in Rot, Kragen neongelb', bedingung: FREI },
  light: { name: 'T-Shirt Oversized Light', gruppe: 'shirts', schnitt: 'shirt', hemd: WEISS, hose: SCHWARZ, akzent: WEISS, vorn: { motiv: 'emblemKlein', farbe: SCHWARZ }, druck: 'kleines Emblem in Schwarz', bedingung: ab('turniere', 1) },
  polo: { name: 'Poloshirt Regular Basic', gruppe: 'shirts', schnitt: 'shirt', hemd: ROT, hose: WEISS, akzent: WEISS, vorn: { motiv: 'emblemKlein', farbe: WEISS }, druck: 'Emblem in Weiß, weißer Kragen', bedingung: ab('siege', 1) },
  established: { name: 'T-Shirt Regular Established', gruppe: 'shirts', schnitt: 'shirt', hemd: GRAU, hose: SCHWARZ, akzent: GRAU, vorn: { motiv: 'jahr', farbe: WEISS, farbe2: ROT }, druck: '„1971“ in Weiß und Rot', bedingung: ab('turniere', 2) },
  hype: { name: 'T-Shirt Boxy Hype', gruppe: 'shirts', schnitt: 'shirt', hemd: HELLGRAU, hose: SCHWARZ, akzent: HELLGRAU, vorn: { motiv: 'oval', farbe: ROT, farbe2: WEISS }, druck: 'rotes Oval mit Schriftzug', bedingung: ab('siege', 3) },
  classic: { name: 'T-Shirt Regular Classic', gruppe: 'shirts', schnitt: 'shirt', hemd: SCHWARZ, hose: SCHWARZ, akzent: SCHWARZ, vorn: { motiv: 'emblem', farbe: WEISS }, druck: 'großes Emblem in Weiß', bedingung: ab('siege', 5) },
  urban: { name: 'T-Shirt Regular Urban', gruppe: 'shirts', schnitt: 'shirt', hemd: SCHWARZ, hose: HELLGRAU, akzent: SCHWARZ, vorn: { motiv: 'emblemKlein', farbe: WEISS }, hinten: { motiv: 'tennisclub', farbe: ROT }, druck: '„TENNIS CLUB“ in Rot auf dem Rücken', bedingung: ab('turniere', 6) },
  pitch: { name: 'T-Shirt Oversized Pitch', gruppe: 'shirts', schnitt: 'shirt', hemd: CREME, hose: SCHWARZ, akzent: CREME, vorn: { motiv: 'emblemKlein', farbe: SCHWARZ }, hinten: { motiv: 'platz', farbe: 0xc4622d, farbe2: 0x1f6b45 }, druck: 'Sandplatz auf dem Rücken', bedingung: ab('turniere', 9) },
  joachim: { name: 'T-Shirt Regular Joachim', gruppe: 'shirts', schnitt: 'shirt', hemd: WEISS, hose: SCHWARZ, akzent: WEISS, vorn: { motiv: 'streifen', farbe: ROT, farbe2: SCHWARZ }, druck: 'rote Querstreifen', bedingung: ab('siege', 12) },
  adrian: { name: 'T-Shirt Regular Adrian', gruppe: 'shirts', schnitt: 'shirt', hemd: SCHWARZ, hose: WEISS, akzent: SCHWARZ, vorn: { motiv: 'zahl71', farbe: WEISS }, druck: 'große „71“ in Weiß', bedingung: ab('siege', 20) },
  club: { name: 'T-Shirt Oversized Club', gruppe: 'shirts', schnitt: 'shirt', hemd: WEISS, hose: HELLGRAU, akzent: WEISS, vorn: { motiv: 'emblemKlein', farbe: ROT }, hinten: { motiv: 'sunday', farbe: ROT, farbe2: SCHWARZ }, druck: '„Sunday Tennis Club“ auf dem Rücken', bedingung: ab('echt', 1) },
  liebe: { name: 'Shirt Liebe', gruppe: 'shirts', schnitt: 'shirt', hemd: ROT, hose: WEISS, akzent: ROT, vorn: { motiv: 'liebe', farbe: WEISS }, druck: '„Oberthal Liebe“ in Weiß', bedingung: ab('echt', 10) },
  meister: { name: 'Meister-Trikot', gruppe: 'shirts', schnitt: 'shirt', hemd: GOLD, hose: SCHWARZ, akzent: 0xfff3c4, vorn: { motiv: 'meister', farbe: SCHWARZ }, druck: 'Gold mit Pokal – nur auf der Tour', bedingung: ab('titel', 1) },
  // Hoodies & Sweatshirts
  origin: { name: 'Sweatshirt Regular Origin', gruppe: 'sweat', schnitt: 'sweat', hemd: DUNKELGRAU, hose: SCHWARZ, akzent: DUNKELGRAU, vorn: { motiv: 'emblemKlein', farbe: WEISS }, druck: 'kleines Emblem in Weiß', bedingung: ab('turniere', 3) },
  hypehoodie: { name: 'Hoodie Regular Hype', gruppe: 'sweat', schnitt: 'hoodie', hemd: HELLGRAU, hose: SCHWARZ, akzent: HELLGRAU, vorn: { motiv: 'oval', farbe: ROT, farbe2: WEISS }, druck: 'rotes Oval mit Schriftzug', bedingung: ab('siege', 8) },
  hoodie: { name: 'Hoodie Heavyweight Signature', gruppe: 'sweat', schnitt: 'hoodie', hemd: SCHWARZ, hose: SCHWARZ, akzent: SCHWARZ, vorn: { motiv: 'emblemKlein', farbe: WEISS }, hinten: { motiv: 'since', farbe: ROT, farbe2: WEISS }, druck: '„Since 1971“ auf dem Rücken', bedingung: ab('halbfinale', 1) },
  wavy: { name: 'Sweatshirt Oversized Wavy', gruppe: 'sweat', schnitt: 'sweat', hemd: CREME, hose: SCHWARZ, akzent: CREME, vorn: { motiv: 'emblemKlein', farbe: ROT }, hinten: { motiv: 'welle', farbe: ROT }, druck: 'Schriftzug in Wellen auf dem Rücken', bedingung: ab('halbfinale', 3) },
  glory: { name: 'Hoodie Glory', gruppe: 'sweat', schnitt: 'hoodie', hemd: ROT, hose: SCHWARZ, akzent: ROT, vorn: { motiv: 'logo', farbe: WEISS }, druck: 'Vereinslogo in Weiß', bedingung: ab('finale', 1) },
  classichoodie: { name: 'Hoodie Regular Classic', gruppe: 'sweat', schnitt: 'hoodie', hemd: SCHWARZ, hose: SCHWARZ, akzent: SCHWARZ, vorn: { motiv: 'emblem', farbe: WEISS }, druck: 'großes Emblem in Weiß', bedingung: ab('titel', 1) },
  core: { name: 'Hoodie Regular Core', gruppe: 'sweat', schnitt: 'hoodie', hemd: ROT, hose: SCHWARZ, akzent: ROT, vorn: { motiv: 'emblemKlein', farbe: WEISS }, hinten: { motiv: 'kreis', farbe: WEISS }, druck: 'Schrift im Kreis auf dem Rücken', bedingung: ab('titel', 3) },
  christmas: { name: 'Sweatshirt Christmas', gruppe: 'sweat', schnitt: 'sweat', hemd: ROT, hose: SCHWARZ, akzent: WEISS, vorn: { motiv: 'strick', farbe: WEISS }, druck: 'Strickmuster in Weiß', bedingung: ab('dezember', 1) },
  // Jacken
  trainingsjacke: { name: 'Zipper Basic', gruppe: 'jacken', schnitt: 'jacke', hemd: ROT, hose: SCHWARZ, akzent: WEISS, hoseLang: true, vorn: { motiv: 'emblemKlein', farbe: WEISS }, druck: 'Emblem in Weiß, mit langer Hose', bedingung: ab('turniere', 5) },
  fleece: { name: 'Fleecejacke Explore', gruppe: 'jacken', schnitt: 'jacke', hemd: SCHWARZ, hose: SCHWARZ, akzent: DUNKELGRAU, vorn: { motiv: 'emblemKlein', farbe: WEISS }, druck: 'Emblem in Weiß', bedingung: ab('turniere', 12) },
  softshell: { name: 'Softshelljacke Regular Basic', gruppe: 'jacken', schnitt: 'jacke', hemd: 0x24262b, hose: SCHWARZ, akzent: ROT, vorn: { motiv: 'emblemKlein', farbe: WEISS }, druck: 'Emblem in Weiß, roter Reißverschluss', bedingung: ab('rang', 10) },
  windbreaker: { name: 'Windbreaker', gruppe: 'jacken', schnitt: 'jacke', hemd: 0x33363b, hose: SCHWARZ, akzent: SCHWARZ, hinten: { motiv: 'emblem', farbe: 0x5d6168 }, druck: 'großes Emblem Ton in Ton auf dem Rücken', bedingung: ab('rang', 3) },
} as const satisfies Record<string, Artikel>;
export type OutfitId = keyof typeof KOLLEKTION;
export const OUTFIT_IDS = Object.keys(KOLLEKTION) as OutfitId[];
export const artikel = (id: string): Artikel | undefined => (KOLLEKTION as Record<string, Artikel>)[id];
/** Bedingung je Outfit: Text für die Umkleide und Prüfung gegen die Erfolge */
export const OUTFIT_BEDINGUNG: Record<string, { text: string; frei: (e: KollektionStand) => boolean }> =
  Object.fromEntries(OUTFIT_IDS.map((id) => [id, { text: bedingungText(KOLLEKTION[id].bedingung), frei: (e: KollektionStand) => erfuellt(KOLLEKTION[id].bedingung, e) }]));

// ---------- Kopfbedeckung, lange Hose ----------
export interface KopfArtikel { name: string; art: 'beanie' | 'bommel'; farbe: number; /** Umschlag bzw. Bommel */ farbe2: number; /** Emblem vorn */ patch?: number; druck: string; bedingung: Bedingung }
export const KOPF = {
  'beanie-schwarz': { name: 'Beanie All Black', art: 'beanie', farbe: SCHWARZ, farbe2: 0x202328, druck: 'schwarz', bedingung: ab('turniere', 2) },
  'beanie-grau': { name: 'Beanie Grau', art: 'beanie', farbe: 0x6d7177, farbe2: 0x7c8086, druck: 'grau', bedingung: ab('siege', 6) },
  'beanie-rot': { name: 'Beanie Sticklogo', art: 'beanie', farbe: ROT, farbe2: 0xb50e29, patch: WEISS, druck: 'rot mit Emblem', bedingung: ab('halbfinale', 2) },
  bommel: { name: 'Bommelmütze Patch', art: 'bommel', farbe: ROT, farbe2: WEISS, patch: WEISS, druck: 'rot-weiß mit Bommel', bedingung: ab('turniere', 15) },
} as const satisfies Record<string, KopfArtikel>;
export type KopfId = keyof typeof KOPF;
export const KOPF_IDS = Object.keys(KOPF) as KopfId[];
export const kopfArtikel = (id: string | undefined | null): KopfArtikel | undefined => (id ? (KOPF as Record<string, KopfArtikel>)[id] : undefined);
/** Lange Hose zu jedem Outfit (`Aussehen.unterteil = 'lang'`) */
export const SWEATPANTS = { name: 'Sweatpants Slim', farbe: SCHWARZ, bedingung: ab('turniere', 4) } as const;

/** Kennungen der freigeschalteten Outfits bzw. Kopfbedeckungen */
export const outfitsFrei = (e: KollektionStand): string[] => OUTFIT_IDS.filter((id) => erfuellt(KOLLEKTION[id].bedingung, e));
export const kopfFrei = (e: KollektionStand): string[] => KOPF_IDS.filter((id) => erfuellt(KOPF[id].bedingung, e));
/**
 * Fehlertext, wenn eine Auswahl noch gesperrt ist; null, wenn sie erlaubt ist. Unbekannte Outfits (aus älteren Fassungen)
 * haben keine Bedingung; eine unbekannte Kopfbedeckung gibt es nicht.
 */
export function gesperrt(teil: 'outfit' | 'kopf' | 'unterteil', wert: string | undefined, e: KollektionStand): string | null {
  if (teil === 'outfit') { const a = artikel(wert ?? ''); return a && !erfuellt(a.bedingung, e) ? `Dieses Outfit ist noch gesperrt: ${bedingungText(a.bedingung)}.` : null; }
  if (teil === 'kopf') {
    if (!wert) return null;
    const k = kopfArtikel(wert);
    return !k ? 'Diese Kopfbedeckung gibt es nicht.' : !erfuellt(k.bedingung, e) ? `${k.name} ist noch gesperrt: ${bedingungText(k.bedingung)}.` : null;
  }
  return wert === 'lang' && !erfuellt(SWEATPANTS.bedingung, e) ? `${SWEATPANTS.name} ist noch gesperrt: ${bedingungText(SWEATPANTS.bedingung)}.` : null;
}

// ---------- Tassen (Sammelstücke) ----------
/** Ausgabe: Turniertasse je Kategorie, Sammlertasse (Sieg bei einem 2000er-Turnier), Weihnachtstasse (Sieg in der Weihnachtswoche) */
export type TassenAusgabe = 'weihnacht' | 'sammler' | 't1000' | 't500' | 't250';
export type TassenMotiv = 'schlaeger' | 'ball' | 'platz' | 'zahl71' | 'pokal' | 'stern';
export interface Tasse {
  ausgabe: TassenAusgabe; /** z. B. „Weihnachtstasse 2026“, „Tasse Oberthal-Cup“ */ name: string; motiv: TassenMotiv;
  /** Farbe der Tasse, des Motivs und des Henkels */ farbe: number; druck: number; henkel: number;
}
/** Weihnachtswoche: die Turnierwoche (Montag bis Sonntag), in der der 24. Dezember liegt */
export function weihnachtswoche(woche: string): boolean {
  const tag = Number(woche.slice(8, 10));
  return woche.slice(5, 7) === '12' && tag >= 18 && tag <= 24;
}
const TASSEN_MOTIVE: TassenMotiv[] = ['schlaeger', 'ball', 'platz', 'zahl71'];
/**
 * Die Tasse zu einem Turniersieg – fest aus Woche (Montag, JJJJ-MM-TT), Kategorie und Turniername:
 * Weihnachtswoche → Weihnachtstasse des Jahres; 2000er → Sammlertasse des Jahres; sonst die Tasse des Turniers, Farbe nach
 * Kategorie (250 weiß, 500 rot, 1000 schwarz), Motiv im Wechsel der Wochen.
 */
export function tasseFuer(woche: string, kategorie: Kategorie, turnier: string): Tasse {
  const jahr = woche.slice(0, 4);
  if (weihnachtswoche(woche)) return { ausgabe: 'weihnacht', name: `Weihnachtstasse ${jahr}`, motiv: 'stern', farbe: ROT, druck: WEISS, henkel: WEISS };
  if (kategorie === 2000) return { ausgabe: 'sammler', name: `Sammlertasse ${jahr}`, motiv: 'pokal', farbe: SCHWARZ, druck: GOLD, henkel: GOLD };
  const motiv = TASSEN_MOTIVE[((wochenNr(woche) % TASSEN_MOTIVE.length) + TASSEN_MOTIVE.length) % TASSEN_MOTIVE.length];
  if (kategorie === 1000) return { ausgabe: 't1000', name: `Tasse ${turnier}`, motiv, farbe: SCHWARZ, druck: ROT, henkel: ROT };
  if (kategorie === 500) return { ausgabe: 't500', name: `Tasse ${turnier}`, motiv, farbe: ROT, druck: WEISS, henkel: ROT };
  return { ausgabe: 't250', name: `Tasse ${turnier}`, motiv, farbe: WEISS, druck: ROT, henkel: WEISS };
}
/** Die Ausgaben mit dem Weg dorthin – für die leeren Plätze im Regal */
export const TASSEN_AUSGABEN: Record<TassenAusgabe, { name: string; weg: string }> = {
  t250: { name: 'Turniertasse 250', weg: 'Gewinne ein 250er-Turnier' },
  t500: { name: 'Turniertasse 500', weg: 'Gewinne ein 500er-Turnier' },
  t1000: { name: 'Turniertasse 1000', weg: 'Gewinne ein 1000er-Turnier' },
  sammler: { name: 'Sammlertasse', weg: 'Gewinne ein 2000er-Turnier' },
  weihnacht: { name: 'Weihnachtstasse', weg: 'Gewinne das Turnier in der Weihnachtswoche' },
};
/** Platzhalter-Tasse einer Ausgabe (leerer Platz im Regal) */
export const tassenMuster = (a: TassenAusgabe): Tasse => tasseFuer(a === 'weihnacht' ? '2026-12-21' : '2026-01-05', a === 'sammler' ? 2000 : a === 't1000' ? 1000 : a === 't500' ? 500 : 250, '');
