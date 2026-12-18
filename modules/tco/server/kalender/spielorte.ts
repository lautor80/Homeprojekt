/**
 * Vereinskalender → Spielorte: Hallen und Anlagen mit Adresse und Geokoordinaten. Reine Logik ohne Datenbank (Tests ohne Datenbank).
 *
 * Regeln (Vorgabe Vorstand, Dezember 2026):
 *  - Winterhallenrunde (1. Oktober bis 30. April): immer in einer auswärtigen Halle – unabhängig davon, ob der TCO Heim- oder
 *    Gastmannschaft ist. Die Halle kommt aus dem Spielplan des STB (nuLiga, Spalte „Halle“); die Adresse je Halle bleibt gleich.
 *  - Sommer: Heimspiele finden immer beim TCO statt (eigene Anlage). Auswärtsspiele auf der Anlage des Gastgebers.
 *  - Nennt der Spielplan des STB einen Spielort, gilt dieser. Er wird über den Namen bzw. die hinterlegten Schreibweisen
 *    (Aliase) einem gepflegten Spielort zugeordnet. Widerspricht er der Regel (Heimspiel im Sommer nicht beim TCO, Winterspiel
 *    auf der eigenen Anlage), wird der Termin zur Prüfung markiert (ABWEICHUNG).
 *  - Was sich nicht zuordnen lässt, bleibt UNGEKLAERT und steht in der Klärungsliste – einmal zugeordnet, wird der nuLiga-Text
 *    als Alias gemerkt und künftig erkannt.
 */
import { imSommer, type NuAdresse, type NuBegegnung } from './nuliga-spielplan.js';

export type SpielortArt = 'HALLE' | 'ANLAGE' | 'SONSTIGES';
export type SpielortStatus = 'OK' | 'ABWEICHUNG' | 'UNGEKLAERT';

export interface Spielort {
  id: number; name: string; art: SpielortArt; strasse: string | null; plz: string | null; ort: string | null;
  lat: number | null; lng: number | null; verein: string | null; aliase: string[]; eigen: boolean; hinweis: string | null;
  geprueft_am: string | null; geprueft_von: string | null; aktiv: boolean;
}

/** Vergleichsschlüssel: klein, Umlaute ausgeschrieben, ohne „[Routenplan]“, Satzzeichen und doppelte Leerzeichen */
export function spielortSchluessel(s: string | null | undefined): string {
  return String(s ?? '')
    .replace(/\[?routenplan\]?/gi, ' ')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Gastgeber einer Begegnung: Heimmannschaft ohne laufende Nummer („TV 1886 Bexbach, Abt. Tennis 1“ → „TV 1886 Bexbach, Abt. Tennis“) */
export const gastgeberName = (heim: string) => heim.replace(/\s+(\d{1,2}|[IVX]{1,4})\.?$/i, '').trim();

/** gepflegter Spielort zu einem Text (Name oder Alias, aktiv) */
export function spielortFinden(text: string | null | undefined, orte: Spielort[]): Spielort | null {
  const k = spielortSchluessel(text);
  if (!k) return null;
  return orte.find((o) => o.aktiv && [o.name, ...o.aliase].some((a) => spielortSchluessel(a) === k)) ?? null;
}

/** Sommer-Heimanlage eines Vereins (Spalte „Verein“, sonst Name/Alias einer Anlage) */
export function vereinsAnlage(verein: string, orte: Spielort[]): Spielort | null {
  const k = spielortSchluessel(verein);
  if (!k) return null;
  const anlagen = orte.filter((o) => o.aktiv && o.art !== 'HALLE');
  return anlagen.find((o) => spielortSchluessel(o.verein) === k) ?? spielortFinden(verein, anlagen);
}

export interface SpielortErgebnis {
  spielort: Spielort | null;
  status: SpielortStatus;
  /** Text aus dem Spielplan des STB (leer = kein Spielort genannt) */
  nuliga: string;
  /** Begründung für Protokoll und Anzeige */
  grund: string;
}

/**
 * Spielort einer Begegnung nach den Regeln oben.
 * @param heim     der eigene Verein ist Heimmannschaft
 * @param tcoClub  die Begegnung stammt von der Seite des TC Oberthal (bei einer SG ist ein leerer Spielort die Anlage des Partners)
 */
export function spielortErmitteln(b: Pick<NuBegegnung, 'datum' | 'ort' | 'heim'>, heim: boolean, tcoClub: boolean, orte: Spielort[]): SpielortErgebnis {
  const nuliga = b.ort.replace(/\[?Routenplan\]?/gi, '').replace(/\s+/g, ' ').trim();
  // im Sommer nennt nuLiga oft den Verein („TC Gersheim“) – dann zählt auch dessen Heimanlage
  const genannt = nuliga ? spielortFinden(nuliga, orte) ?? (imSommer(b.datum) ? vereinsAnlage(nuliga, orte) : null) : null;
  if (!imSommer(b.datum)) {
    if (!nuliga) return { spielort: null, status: 'UNGEKLAERT', nuliga, grund: 'Winterhallenrunde: der Spielplan nennt keine Halle' };
    if (!genannt) return { spielort: null, status: 'UNGEKLAERT', nuliga, grund: `Halle „${nuliga}“ ist noch keinem Spielort zugeordnet` };
    if (genannt.eigen) return { spielort: genannt, status: 'ABWEICHUNG', nuliga, grund: 'Winterhallenrunde auf der eigenen Anlage – bitte prüfen' };
    return { spielort: genannt, status: 'OK', nuliga, grund: 'Halle aus dem Spielplan' };
  }
  if (nuliga) {
    if (!genannt) return { spielort: null, status: 'UNGEKLAERT', nuliga, grund: `Spielort „${nuliga}“ ist noch keinem Spielort zugeordnet` };
    if (heim && tcoClub && !genannt.eigen) return { spielort: genannt, status: 'ABWEICHUNG', nuliga, grund: 'Heimspiel laut Spielplan nicht beim TCO – bitte prüfen' };
    return { spielort: genannt, status: 'OK', nuliga, grund: 'Spielort aus dem Spielplan' };
  }
  if (heim && tcoClub) {
    const eigen = orte.find((o) => o.aktiv && o.eigen) ?? null;
    return eigen
      ? { spielort: eigen, status: 'OK', nuliga, grund: 'Heimspiel auf der eigenen Anlage' }
      : { spielort: null, status: 'UNGEKLAERT', nuliga, grund: 'eigene Anlage ist nicht als Spielort gepflegt' };
  }
  const gastgeber = gastgeberName(b.heim);
  const anlage = vereinsAnlage(gastgeber, orte);
  return anlage
    ? { spielort: anlage, status: 'OK', nuliga, grund: `Anlage des Gastgebers ${gastgeber}` }
    : { spielort: null, status: 'UNGEKLAERT', nuliga, grund: `Anlage von ${gastgeber} ist noch nicht als Spielort gepflegt` };
}

// ------------------------------------------------------------------------------------------- Spielort automatisch aus nuLiga anlegen

/** Adressen eines Vereins von seiner nuLiga-Seite (Reiter „Adressen“) */
export interface VereinsAdressen { verein: string; platz: NuAdresse | null; halle: NuAdresse | null }

/** neu anzulegender Spielort (Daten für spielortSpeichern) */
export interface NeuerSpielort {
  name: string; art: SpielortArt; strasse: string | null; plz: string | null; ort: string | null;
  verein: string | null; aliase: string[]; hinweis: string;
}

const brauchbar = (a: NuAdresse | null | undefined): a is NuAdresse => !!a && !!(a.ort || a.plz);
const enthaelt = (text: string, teil: string) => !!teil && ` ${text} `.includes(` ${teil} `);
const adressKey = (a: NuAdresse) => spielortSchluessel(`${a.strasse ?? ''} ${a.plz ?? ''} ${a.ort ?? ''}`);

/**
 * Halle zu einem Hallennamen aus dem Spielplan über die Hallenadressen der Vereine finden: zuerst ein Verein, dessen Name
 * im Hallennamen steht („Tennisclub TuS 1860 Neunkirchen“ → TuS 1860 Neunkirchen), sonst ein Verein, dessen Hallenort im
 * Namen steht („Halle Nonnweiler“ → Halle in Nonnweiler). Nur wenn alle Treffer dieselbe Adresse haben – sonst null.
 */
export function hallenAdresse(halle: string, vereine: VereinsAdressen[]): { adresse: NuAdresse; verein: string } | null {
  const k = spielortSchluessel(halle);
  const mitHalle = vereine.filter((v): v is VereinsAdressen & { halle: NuAdresse } => brauchbar(v.halle));
  const eindeutig = (treffer: typeof mitHalle) => {
    const adressen = new Set(treffer.map((v) => adressKey(v.halle)));
    return treffer.length && adressen.size === 1 ? { adresse: treffer[0].halle, verein: treffer[0].verein } : null;
  };
  const nachName = mitHalle.filter((v) => enthaelt(k, spielortSchluessel(v.verein)) || enthaelt(k, spielortSchluessel(gastgeberName(v.verein))));
  if (nachName.length) return eindeutig(nachName);
  return eindeutig(mitHalle.filter((v) => enthaelt(k, spielortSchluessel(v.halle.ort))));
}

/**
 * Vorschlag für einen fehlenden Spielort einer Begegnung – nur wenn nuLiga eine Adresse liefert, sonst null (bleibt
 * ungeklärt). Quellen:
 *  - Sommer, Anlage des Gastgebers: Ziel des Links „Routenplan“ an der Heimmannschaft (= Platzadresse des Vereins in
 *    nuLiga), sonst die Platzadresse von der Vereinsseite.
 *  - Spielort/Halle mit eigenem Routenplan-Link: dessen Adresse.
 *  - Winterhalle: Hallenadresse eines Vereins (hallenAdresse). Der Routenplan der Heimmannschaft führt im Winter zur
 *    Freiluftanlage, nicht zur Halle – er zählt dort nicht.
 */
export function spielortVorschlag(
  b: Pick<NuBegegnung, 'datum' | 'ort' | 'heim' | 'heimAdresse' | 'ortAdresse'>, heim: boolean, tcoClub: boolean, orte: Spielort[], vereine: VereinsAdressen[] = [],
): NeuerSpielort | null {
  const nuliga = b.ort.replace(/\[?Routenplan\]?/gi, '').replace(/\s+/g, ' ').trim();
  const gastgeber = gastgeberName(b.heim);
  const hinweis = (quelle: string) => `Automatisch aus nuLiga angelegt (${quelle}) – Adresse und Koordinaten bitte prüfen.`;
  const neu = (name: string, art: SpielortArt, a: NuAdresse, verein: string | null, aliase: string[], quelle: string): NeuerSpielort | null => {
    const n = name.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!n || spielortFinden(n, orte)) return null;
    const al = aliaseBereinigen(n, aliase);
    if (al.some((x) => spielortFinden(x, orte))) return null;
    return { name: n, art, strasse: a.strasse, plz: a.plz, ort: a.ort, verein, aliase: al, hinweis: hinweis(quelle) };
  };
  if (!imSommer(b.datum)) {
    if (!nuliga || spielortFinden(nuliga, orte)) return null;
    if (brauchbar(b.ortAdresse)) return neu(nuliga, 'HALLE', b.ortAdresse, null, [], 'Routenplan der Halle');
    const h = hallenAdresse(nuliga, vereine);
    return h ? neu(nuliga, 'HALLE', h.adresse, null, [], `Hallenadresse von ${h.verein}`) : null;
  }
  if (nuliga) {
    if (spielortFinden(nuliga, orte) || vereinsAnlage(nuliga, orte)) return null;
    if (brauchbar(b.ortAdresse)) return neu(nuliga, /halle/i.test(nuliga) ? 'HALLE' : 'ANLAGE', b.ortAdresse, null, [], 'Routenplan des Spielorts');
    if (heim && tcoClub) return null;
    // nennt der Spielplan den Gastgeber (oder seinen Ort), ist es dessen Anlage
    const k = spielortSchluessel(nuliga), g = spielortSchluessel(gastgeber);
    const adr = brauchbar(b.heimAdresse) ? b.heimAdresse : vereine.find((v) => spielortSchluessel(v.verein) === g)?.platz;
    const passt = enthaelt(k, g) || enthaelt(g, k) || (brauchbar(adr) && enthaelt(k, spielortSchluessel(adr.ort)));
    if (!passt || !brauchbar(adr) || vereinsAnlage(gastgeber, orte)) return null;
    return neu(`Anlage ${gastgeber}`, 'ANLAGE', adr, gastgeber, [nuliga], 'Platzadresse des Gastgebers');
  }
  if (heim && tcoClub) return null;
  if (vereinsAnlage(gastgeber, orte)) return null;
  const g = spielortSchluessel(gastgeber);
  if (brauchbar(b.heimAdresse)) return neu(`Anlage ${gastgeber}`, 'ANLAGE', b.heimAdresse, gastgeber, [], 'Routenplan zum Gastgeber');
  const v = vereine.find((x) => spielortSchluessel(x.verein) === g || spielortSchluessel(gastgeberName(x.verein)) === g);
  return brauchbar(v?.platz) ? neu(`Anlage ${gastgeber}`, 'ANLAGE', v.platz, gastgeber, [], 'Platzadresse von der Vereinsseite') : null;
}

// ------------------------------------------------------------------------------------------------------------ Adresse und Karte

type MitAdresse = Pick<Spielort, 'name' | 'strasse' | 'plz' | 'ort' | 'lat' | 'lng'>;

/** „Musterstraße 1, 66649 Oberthal“ (ohne Teile, die fehlen) */
export const adresseText = (o: Pick<Spielort, 'strasse' | 'plz' | 'ort'>) =>
  [o.strasse?.trim(), [o.plz?.trim(), o.ort?.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ');

const hatKoordinaten = (o: Pick<Spielort, 'lat' | 'lng'>): o is { lat: number; lng: number } => o.lat != null && o.lng != null;
const ziel = (o: MitAdresse) => (hatKoordinaten(o) ? `${Number(o.lat).toFixed(6)},${Number(o.lng).toFixed(6)}` : [o.name, adresseText(o)].filter(Boolean).join(', '));

/** Google Maps: Ort anzeigen – mit Koordinaten punktgenau, sonst Suche nach Name und Adresse */
export const mapsLink = (o: MitAdresse) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ziel(o))}`;
/** Google Maps: Route zum Spielort */
export const routenLink = (o: MitAdresse) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ziel(o))}`;

const gueltig = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const runden = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * Koordinaten aus einer Eingabe lesen: kopierte Koordinaten aus Google Maps („49.512345, 7.084321“), deutsche Schreibweise
 * („49,512345; 7,084321“), Grad/Minuten/Sekunden („49°30'44.4"N 7°05'03.6"E“) oder ein Google-Maps-Link
 * (…/@49.51,7.08,17z, …!3d49.51!4d7.08, ?q=/query=/destination=/ll=49.51,7.08). Kurzlinks (maps.app.goo.gl) enthalten
 * keine Koordinaten – dann null.
 */
export function koordinatenLesen(eingabe: string | null | undefined): { lat: number; lng: number } | null {
  const s = String(eingabe ?? '').trim();
  if (!s) return null;
  const paar = (a: string, b: string) => {
    const lat = Number(a.replace(',', '.')), lng = Number(b.replace(',', '.'));
    return gueltig(lat, lng) ? { lat: runden(lat), lng: runden(lng) } : null;
  };
  const t = decodeURIComponent(s.replace(/\+/g, ' '));
  // Link: Ortsmarke (!3d…!4d…) vor dem Kartenausschnitt (@…)
  const marke = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(t);
  if (marke) return paar(marke[1], marke[2]);
  const param = /[?&](?:q|query|destination|ll|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(t);
  if (param) return paar(param[1], param[2]);
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(t);
  if (at) return paar(at[1], at[2]);
  // Grad, Minuten, Sekunden
  const dms = /(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:[.,]\d+)?)["″]?\s*([NS])[\s,;]+(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:[.,]\d+)?)["″]?\s*([EOW])/i.exec(t);
  if (dms) {
    const g = (d: string, m: string, x: string, h: string) => (Number(d) + Number(m) / 60 + Number(x.replace(',', '.')) / 3600) * (/[SW]/i.test(h) ? -1 : 1);
    const lat = g(dms[1], dms[2], dms[3], dms[4]), lng = g(dms[5], dms[6], dms[7], dms[8]);
    return gueltig(lat, lng) ? { lat: runden(lat), lng: runden(lng) } : null;
  }
  if (/^https?:/i.test(s)) return null;
  // Dezimalgrad: mit Punkt (Trenner Komma, Semikolon oder Leerzeichen) oder mit Komma (Trenner Semikolon oder Leerzeichen)
  const punkt = /^(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/.exec(t);
  if (punkt) return paar(punkt[1], punkt[2]);
  const komma = /^(-?\d{1,3},\d+)\s*(?:;\s*|\s+)(-?\d{1,3},\d+)$/.exec(t);
  if (komma) return paar(komma[1], komma[2]);
  return null;
}

/** Luftlinie in km (Haversine), auf eine Nachkommastelle */
export function entfernungKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

/** Aliase aufbereiten: getrimmt, ohne leere, ohne den Namen selbst, ohne Doppelte (nach Schlüssel) */
export function aliaseBereinigen(name: string, aliase: string[]): string[] {
  const gesehen = new Set([spielortSchluessel(name)]);
  const out: string[] = [];
  for (const a of aliase.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    const k = spielortSchluessel(a);
    if (!k || gesehen.has(k)) continue;
    gesehen.add(k);
    out.push(a.slice(0, 120));
  }
  return out;
}

/** Schlüssel, die mehreren Spielorten gehören würden (Name oder Alias doppelt) – Fehlertext oder null */
export function aliasKonflikt(o: Pick<Spielort, 'id' | 'name' | 'aliase'>, andere: Pick<Spielort, 'id' | 'name' | 'aliase' | 'aktiv'>[]): string | null {
  const meine = new Map([o.name, ...o.aliase].map((a) => [spielortSchluessel(a), a]));
  for (const x of andere) {
    if (x.id === o.id || !x.aktiv) continue;
    for (const a of [x.name, ...x.aliase]) {
      const m = meine.get(spielortSchluessel(a));
      if (m) return `„${m}“ gehört bereits zum Spielort „${x.name}“.`;
    }
  }
  return null;
}
