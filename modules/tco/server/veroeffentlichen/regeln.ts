/**
 * Veröffentlichen – Regeln ohne Datenbank (auch von der Oberfläche genutzt): Status und Übergänge, Vier-Augen-Prinzip,
 * Bildrechte-Prüfung, Vorlagen-Texte und die Umwandlung des Beitrags in einen WordPress-Beitrag bzw. den Text für Facebook.
 */
import { gliederungVon, textLesen, type Stueck } from '../vorstand/format.js';

export const STATUS = ['ENTWURF', 'ZUR_FREIGABE', 'GEPLANT', 'VEROEFFENTLICHT'] as const;
export type Status = typeof STATUS[number];
export const STATUS_TEXT: Record<Status, string> = {
  ENTWURF: 'Entwurf', ZUR_FREIGABE: 'zur Freigabe', GEPLANT: 'geplant', VEROEFFENTLICHT: 'veröffentlicht',
};

export const KANAELE = ['WORDPRESS', 'FACEBOOK', 'INSTAGRAM'] as const;
export type Kanal = typeof KANAELE[number];
export const KANAL_TEXT: Record<Kanal, string> = { WORDPRESS: 'Homepage', FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram' };
/** Kanäle, die das Portal bedienen kann */
export const KANAELE_FERTIG: readonly Kanal[] = ['WORDPRESS', 'FACEBOOK', 'INSTAGRAM'];
/** Wo der Kanal eingerichtet wird (Administration → Schnittstellen → …) – Instagram läuft über den Zugang der Facebook-Seite */
export const KANAL_REITER: Record<Kanal, string> = { WORDPRESS: 'Homepage', FACEBOOK: 'Facebook', INSTAGRAM: 'Facebook' };
/** höchste Länge des eigenen Textes je Kanal */
export const KANAL_TEXT_MAX = 2200;

export const KANAL_STATUS = ['OFFEN', 'OK', 'FEHLER', 'ZURUECKGENOMMEN'] as const;
export type KanalStatus = typeof KANAL_STATUS[number];
export const KANAL_STATUS_TEXT: Record<KanalStatus, string> = { OFFEN: 'offen', OK: 'übertragen', FEHLER: 'Fehler', ZURUECKGENOMMEN: 'zurückgenommen' };

export const BILDER_MAX = 10;
export const BILD_MAX_BYTES = 4 * 1024 * 1024;
export const TITEL_MAX = 200;
export const TEXT_MAX = 20_000;

export const P_PUB = {
  display: 'tco.veroeffentlichen:display',
  edit: 'tco.veroeffentlichen:edit',
  freigeben: 'tco.veroeffentlichen:freigeben',
};
export const PUB_SEITE = '/tco/veroeffentlichen';

// ---------------------------------------------------------------- Vier-Augen-Prinzip

export interface Beteiligte { erstellt_user: string | null; geaendert_user: string | null }

/** Grund, warum dieser Benutzer den Beitrag nicht freigeben darf – null = darf */
export function vierAugen(b: Beteiligte, benutzer: string | null | undefined): string | null {
  if (!benutzer) return 'Freigeben kann nur ein angemeldeter Benutzer.';
  if (b.erstellt_user === benutzer) return 'Vier-Augen-Prinzip: Den eigenen Beitrag gibt jemand anderes frei.';
  if (b.geaendert_user === benutzer) return 'Vier-Augen-Prinzip: Wer den Beitrag zuletzt bearbeitet hat, gibt ihn nicht selbst frei.';
  return null;
}

// ---------------------------------------------------------------- Bildrechte

export interface PersonInfo {
  adrnr: string; name: string;
  /** Einwilligung „Verwendung Bild/Name“ im Mitgliedsstamm (checkbox2 = J) */
  einwilligung: boolean;
  /** Alter am Stichtag, null = Geburtsdatum unbekannt */
  alter: number | null;
}
export interface BildInfo { id: number; pos: number; dateiname: string; personen: boolean | null; extern_ok: boolean; markiert: PersonInfo[] }
export interface BildPruefung {
  bild_id: number; nr: number;
  /** blockiert das Einreichen und die Freigabe */
  fehler: string[];
  hinweise: string[];
}
export interface Bildrechte { ok: boolean; bilder: BildPruefung[]; fehler: string[]; hinweise: string[] }

export function alterAm(geburtsdatum: string | null | undefined, stichtag: string): number | null {
  if (!geburtsdatum || !/^\d{4}-\d{2}-\d{2}/.test(geburtsdatum)) return null;
  const [gj, gm, gt] = geburtsdatum.slice(0, 10).split('-').map(Number);
  const [sj, sm, st] = stichtag.slice(0, 10).split('-').map(Number);
  return sj - gj - (sm < gm || (sm === gm && st < gt) ? 1 : 0);
}

const nachname = (name: string) => name.trim().split(/\s+/).pop() ?? '';

/**
 * Bildrechte eines Beitrags: Je Bild muss beantwortet sein, ob Personen erkennbar sind. Sind sie es, braucht jede
 * markierte Person die Einwilligung „Verwendung Bild/Name“; nicht markierte Gäste bestätigt der Verfasser (extern_ok).
 * Hinweise blockieren nicht: Minderjährige, Nachnamen Minderjähriger im Text.
 */
export function bildrechtePruefen(bilder: BildInfo[], text = ''): Bildrechte {
  const out: BildPruefung[] = [];
  const alle: string[] = [], hinweise: string[] = [];
  const geordnet = [...bilder].sort((a, b) => a.pos - b.pos || a.id - b.id);
  geordnet.forEach((b, i) => {
    const p: BildPruefung = { bild_id: b.id, nr: i + 1, fehler: [], hinweise: [] };
    if (b.personen === null) p.fehler.push('Bitte angeben, ob auf dem Bild Personen erkennbar sind.');
    else if (b.personen) {
      if (!b.markiert.length && !b.extern_ok) p.fehler.push('Personen erkennbar: bitte die Mitglieder markieren oder bestätigen, dass die Einwilligung der Gäste vorliegt.');
      for (const m of b.markiert) {
        if (!m.einwilligung) {
          p.fehler.push(`Für ${m.name}${m.alter !== null && m.alter < 18 ? ' (minderjährig)' : ''} liegt keine Einwilligung zur Verwendung von Bild und Name vor.`);
        } else if (m.alter !== null && m.alter < 18) {
          p.hinweise.push(`${m.name} ist minderjährig – im Text besser ohne Nachnamen.`);
        }
      }
    }
    out.push(p);
    alle.push(...p.fehler.map((f) => `Bild ${p.nr}: ${f}`));
  });
  const minderjaehrig = new Map<string, PersonInfo>();
  for (const b of bilder) for (const m of b.markiert) if (m.alter !== null && m.alter < 18) minderjaehrig.set(m.adrnr, m);
  const klein = text.toLowerCase();
  for (const m of minderjaehrig.values()) {
    const n = nachname(m.name);
    if (n.length >= 3 && new RegExp(`(^|[^\\p{L}])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(klein)) {
      hinweise.push(`Im Text steht der Nachname von ${m.name} (minderjährig).`);
    }
  }
  return { ok: alle.length === 0, bilder: out, fehler: alle, hinweise };
}

// ---------------------------------------------------------------- Einreichen

export interface Kern { titel: string; text: string; kanaele: { kanal: Kanal; aktiv: boolean }[] }

/** Was fehlt, bevor der Beitrag zur Freigabe gehen kann (leer = nichts) */
export function einreichenFehler(k: Kern, rechte: Bildrechte, nichtEingerichtet: readonly Kanal[] = [], kanalFehler: string[] = []): string[] {
  const f: string[] = [];
  if (!k.titel.trim()) f.push('Bitte einen Titel angeben.');
  if (!k.text.trim()) f.push('Bitte einen Text schreiben.');
  const aktiv = k.kanaele.filter((x) => x.aktiv);
  if (!aktiv.length) f.push('Bitte mindestens einen Kanal wählen.');
  for (const x of aktiv) {
    if (!KANAELE_FERTIG.includes(x.kanal)) f.push(`${KANAL_TEXT[x.kanal]} ist noch nicht angebunden – bitte das Häkchen entfernen.`);
    else if (nichtEingerichtet.includes(x.kanal)) {
      f.push(`${KANAL_TEXT[x.kanal]} ist nicht eingerichtet (Administration → Schnittstellen → ${KANAL_REITER[x.kanal]}) – bitte einrichten oder das Häkchen entfernen.`);
    }
  }
  return [...f, ...kanalFehler, ...rechte.fehler];
}

// ---------------------------------------------------------------- Vorlagen

export interface TerminVorlage { titel: string; beschreibung: string | null; ort: string | null; beginn: string; ganztags: boolean }

const DATUM = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });
const UHR = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

export function ausTermin(t: TerminVorlage): { titel: string; text: string } {
  const d = new Date(t.beginn);
  const wann = `${DATUM.format(d)}${t.ganztags ? '' : `, ${UHR.format(d)} Uhr`}`;
  const zeilen = [`**${wann}**${t.ort ? ` · ${t.ort}` : ''}`, ''];
  if (t.beschreibung?.trim()) zeilen.push(t.beschreibung.trim(), '');
  zeilen.push('Wir freuen uns auf euch!');
  return { titel: t.titel.trim(), text: zeilen.join('\n') };
}

export interface ErgebnisVorlage { liga: string; heim: string; gast: string; datum: string; punkte: [number, number]; verein: string }

/** Mannschaftsergebnis ohne Spielernamen (Datenschutz – Einzelergebnisse stehen in nuLiga) */
export function ausSpielergebnis(e: ErgebnisVorlage): { titel: string; text: string } {
  const [h, g] = e.punkte;
  const wir = e.verein.trim().toLowerCase();
  const heimWir = !!wir && e.heim.toLowerCase().startsWith(wir);
  const gastWir = !!wir && !heimWir && e.gast.toLowerCase().startsWith(wir);
  const unser = heimWir ? h : gastWir ? g : null;
  const ihr = heimWir ? g : gastWir ? h : null;
  const gegner = heimWir ? e.gast : e.heim;
  const datum = DATUM.format(new Date(`${e.datum.slice(0, 10)}T12:00:00Z`));
  let titel = `${e.liga}: ${e.heim} – ${e.gast} ${h}:${g}`;
  let satz = `Ergebnis vom ${datum}: ${e.heim} – ${e.gast} ${h}:${g}.`;
  if (unser !== null && ihr !== null) {
    const art = unser > ihr ? 'gewinnt' : unser < ihr ? 'verliert' : 'spielt unentschieden';
    titel = `${e.liga} ${art} ${unser}:${ihr} gegen ${gegner}`;
    satz = `Unsere Mannschaft (${e.liga}) ${art} am ${datum} ${heimWir ? 'zu Hause' : 'auswärts'} gegen ${gegner} mit ${unser}:${ihr}.`;
  }
  return { titel, text: `${satz}\n\nAlle Einzelergebnisse stehen in nuLiga.` };
}

// ---------------------------------------------------------------- WordPress

export interface WpBild { url: string; alt: string }

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Inhalt des WordPress-Beitrags: der formatierte Text als HTML (Absätze, Listen, Verknüpfungen), dahinter der Link und
 * die weiteren Bilder (das erste ist das Beitragsbild und steht nicht noch einmal im Text).
 */
export function wpInhalt(textHtml: string, link: string | null, weitere: WpBild[]): string {
  const teile = [textHtml];
  if (link) teile.push(`<p><a href="${escHtml(link)}">Mehr erfahren</a></p>`);
  for (const b of weitere) teile.push(`<figure class="wp-block-image"><img src="${escHtml(b.url)}" alt="${escHtml(b.alt)}"/></figure>`);
  return teile.filter(Boolean).join('\n');
}

// ---------------------------------------------------------------- Facebook

/** Bildzeilen des Editors ({Bild:12}) gehören nicht in den Text eines Kanals */
const BILDZEILE = /^\{Bild:\d+(\|\w+)?\}$/;

/** Stücke einer Zeile als reiner Text: Verknüpfungen mit Bezeichnung als „Bezeichnung (Adresse)“, Durchgestrichenes entfällt */
function zeileSchlicht(z: Stueck[]): string {
  let out = '';
  z.forEach((s, i) => {
    if (s.durch) return;
    out += s.text;
    const href = s.href && !s.href.startsWith('mailto:') ? s.href : null;
    if (!href || z[i + 1]?.href === s.href) return;
    // Bezeichnung über alle Stücke derselben Verknüpfung
    let j = i, name = '';
    while (j >= 0 && z[j].href === s.href) name = z[j--].text + name;
    const kurz = (x: string) => x.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
    if (kurz(name) !== kurz(href)) out += ` (${href})`;
  });
  return out;
}

/**
 * Text des Facebook-Beitrags. Facebook kennt keine Formatierung: Titel, Leerzeile, der Text ohne Formatzeichen
 * (Listen mit „•“ bzw. Nummern, Verknüpfungen ausgeschrieben). Ein eigener Text für Facebook ersetzt Titel und Text.
 * Die Verknüpfung „Mehr erfahren“ steht am Ende, wenn Bilder dabei sind – ohne Bilder zeigt Facebook sie als Vorschau.
 */
/** Text des Editor-Formats als reiner Text ohne Formatzeichen (Listen mit „•“ bzw. Nummern, Verknüpfungen ausgeschrieben) */
export function schlicht(t: string): string {
  return textLesen(t.split('\n').filter((z) => !BILDZEILE.test(z.trim())).join('\n')).map((x) => (x.art === 'absatz'
    ? x.zeilen.map(zeileSchlicht).join('\n')
    : x.punkte.map((z, i) => {
      const g = gliederungVon(x, i);
      return `${'  '.repeat(g.ebene)}${g.nummeriert ? `${g.nr}.` : '•'} ${zeileSchlicht(z)}`;
    }).join('\n'))).join('\n\n').trim();
}

export function fbText(b: { titel: string; text: string; link: string | null }, eigen: string | null | undefined, mitBildern: boolean): string {
  const teile = eigen?.trim() ? [schlicht(eigen)] : [b.titel.trim(), schlicht(b.text)];
  if (b.link && mitBildern) teile.push(`Mehr erfahren: ${b.link}`);
  return teile.filter(Boolean).join('\n\n');
}

// ---------------------------------------------------------------- Instagram

/** Grenzen von Instagram: Bildunterschrift, Hashtags, Seitenverhältnis (Breite : Höhe) und Breite der übertragenen Bilder */
export const IG_TEXT_MAX = 2200;
export const IG_HASHTAGS_MAX = 30;
export const IG_VERHAELTNIS_MIN = 0.8;    // 4:5 hoch
export const IG_VERHAELTNIS_MAX = 1.91;   // 1,91:1 quer
export const IG_BREITE_MAX = 1440;
export const IG_LINK_HINWEIS = 'Mehr dazu: Link in der Bio.';

/**
 * Bildunterschrift für Instagram: wie bei Facebook Titel und Text ohne Formatierung (oder der eigene Text).
 * Verknüpfungen sind auf Instagram nicht anklickbar – statt des Links steht der Hinweis auf den Link in der Bio.
 */
export function igText(b: { titel: string; text: string; link: string | null }, eigen: string | null | undefined): string {
  const teile = eigen?.trim() ? [schlicht(eigen)] : [b.titel.trim(), schlicht(b.text)];
  if (b.link) teile.push(IG_LINK_HINWEIS);
  return teile.filter(Boolean).join('\n\n');
}

export const igHashtags = (text: string) => (text.match(/(^|[^\p{L}\p{N}_&])#[\p{L}\p{N}_]+/gu) ?? []).length;

/** Was Instagram am Beitrag nicht annimmt (leer = in Ordnung) – blockiert das Einreichen, solange Instagram angehakt ist */
export function igFehler(text: string, bilder: { mime: string }[]): string[] {
  const f: string[] = [];
  if (!bilder.length) f.push('Instagram braucht mindestens ein Bild.');
  bilder.forEach((b, i) => {
    if (b.mime !== 'image/jpeg' && b.mime !== 'image/png') f.push(`Bild ${i + 1}: Instagram nimmt nur JPG oder PNG – bitte das Bild neu hochladen (dabei wird es zu JPG).`);
  });
  if (text.length > IG_TEXT_MAX) f.push(`Der Text für Instagram ist ${text.length} Zeichen lang, erlaubt sind ${IG_TEXT_MAX} – bitte einen kürzeren eigenen Text für Instagram schreiben.`);
  const tags = igHashtags(text);
  if (tags > IG_HASHTAGS_MAX) f.push(`Instagram erlaubt höchstens ${IG_HASHTAGS_MAX} Hashtags, im Text stehen ${tags}.`);
  return f;
}

export interface Zuschnitt { x: number; y: number; breite: number; hoehe: number; verhaeltnis: number }

/**
 * Zuschnitt eines Bildes für Instagram: aus der Mitte auf das Seitenverhältnis `ziel` (beim Karussell das des ersten
 * Bildes), sonst auf das eigene, begrenzt auf 4:5 (hoch) bis 1,91:1 (quer). Bilder dazwischen bleiben ganz.
 */
export function igZuschnitt(breite: number, hoehe: number, ziel?: number): Zuschnitt {
  const eigen = breite / hoehe;
  const r = Math.min(IG_VERHAELTNIS_MAX, Math.max(IG_VERHAELTNIS_MIN, ziel ?? eigen));
  if (Math.abs(eigen - r) < 0.005) return { x: 0, y: 0, breite, hoehe, verhaeltnis: r };
  if (eigen > r) {
    const b = Math.max(1, Math.round(hoehe * r));
    return { x: Math.floor((breite - b) / 2), y: 0, breite: b, hoehe, verhaeltnis: r };
  }
  const h = Math.max(1, Math.round(breite / r));
  return { x: 0, y: Math.floor((hoehe - h) / 2), breite, hoehe: h, verhaeltnis: r };
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/**
 * Kennung des Fotos aus einem Immich-Link: …/photos/<Kennung> (auch aus einem Album, einer Person oder einer Freigabe:
 * …/albums/<Album>/photos/<Kennung>, …/share/<Schlüssel>/photos/<Kennung>) oder die Kennung allein.
 * Der Link auf ein ganzes Album oder eine Freigabe ohne einzelnes Foto ergibt null.
 */
export function immichFotoId(link: string): string | null {
  const t = link.trim().toLowerCase();
  if (new RegExp(`^${UUID}$`).test(t)) return t;
  return new RegExp(`/photos/(${UUID})(?:[/?#]|$)`).exec(t)?.[1] ?? null;
}

/** Basisadresse der WordPress-REST-Schnittstelle aus der Adresse der Homepage */
export function wpApi(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  return /\/wp-json$/.test(u) ? u : `${u}/wp-json`;
}
