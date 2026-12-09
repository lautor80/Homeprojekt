import { createHash } from 'node:crypto';

/**
 * Digitale Signatur des Protokolls und digitale Stimmen je Beschluss – Regeln ohne Datenbank (auch für Tests).
 *
 *  - protokollHash: Fingerabdruck (SHA-256) des Protokollinhalts. Er wandert in jede Signatur; ändert sich das Protokoll danach,
 *    passt der Hash nicht mehr und die Signatur bezieht sich erkennbar auf eine frühere Fassung. Nicht dazu gehören Angaben, die
 *    sich nach der Freigabe noch ändern dürfen oder nichts über den Inhalt sagen (Aufgabe erledigt, Status, Zeitstempel).
 *  - aktuelleSignaturen: je Person die letzte Signatur (frühere bleiben im Verlauf).
 *  - stimmenZaehlen: je Person die letzte Stimme, nur zum aktuellen Wortlaut des Beschlusses.
 */
export type Votum = 'ZUSTIMMUNG' | 'ENTHALTUNG' | 'ABLEHNUNG';
export type Stimme = 'JA' | 'NEIN' | 'ENTHALTUNG';
export const VOTUM_TEXT: Record<Votum, string> = { ZUSTIMMUNG: 'Zustimmung', ENTHALTUNG: 'Enthaltung', ABLEHNUNG: 'Ablehnung' };
export const STIMME_TEXT: Record<Stimme, string> = { JA: 'Ja', NEIN: 'Nein', ENTHALTUNG: 'Enthaltung' };

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** Ausschnitt einer Sitzung, der den Inhalt des Protokolls ausmacht (Struktur wie SitzungDetail in logik.ts) */
export interface ProtokollInhalt {
  nr: string; titel: string; art: string; datum: string; beginn: string | null; ende: string | null; ort: string | null;
  leitung: string | null; protokoll_von: string | null; bemerkung: string | null;
  teilnehmer: { name: string; rolle: string | null; art: string; status: string }[];
  anwesende: string[];
  tops: {
    titel: string; verantwortlich: string | null; text: string | null; status: string;
    eintraege: { art: string; text: string; nr: string | null; ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: string | null;
      verantwortlich: string | null; faellig: string | null }[];
  }[];
  anlagen: { dateiname: string; url: string | null; top_id: number | null }[];
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\r\n/g, '\n').trim();

/** Fingerabdruck des Protokollinhalts – gleiche Eingabe, gleicher Hash; Reihenfolge der Punkte und Einträge zählt */
export function protokollHash(s: ProtokollInhalt): string {
  const inhalt = {
    kopf: [s.nr, s.titel, s.art, s.datum, s.beginn, s.ende, s.ort, s.leitung, s.protokoll_von, norm(s.bemerkung)].map((x) => x ?? ''),
    teilnehmer: s.teilnehmer.map((t) => [t.name, t.rolle ?? '', t.art, t.status]).sort((a, b) => a.join('|').localeCompare(b.join('|'))),
    anwesende: [...s.anwesende].sort(),
    tops: s.tops.map((t) => ({
      t: [t.titel, t.verantwortlich ?? '', norm(t.text), t.status],
      e: t.eintraege.map((e) => [e.art, norm(e.text), e.nr ?? '', e.ja ?? '', e.nein ?? '', e.enthaltung ?? '', e.ergebnis ?? '', e.verantwortlich ?? '', e.faellig ?? '']),
    })),
    anlagen: s.anlagen.map((a) => `${a.dateiname}|${a.url ?? ''}`).sort(),
  };
  return sha(JSON.stringify(inhalt));
}

/** Fingerabdruck des Wortlauts eines Beschlusses (für die Stimmen) */
export const beschlussHash = (text: string) => sha(norm(text));

export interface SignaturZeile { id: number; adrnr: string; name: string; votum: Votum; kommentar: string | null; inhalt_hash: string; weg: 'PORTAL' | 'QR'; erstellt_am: string }

/** je Person die letzte Signatur; `frueher` = Anzahl der davor abgegebenen derselben Person */
export function aktuelleSignaturen<T extends SignaturZeile>(zeilen: T[], hashJetzt: string): (T & { aktuell: boolean; frueher: number })[] {
  const je = new Map<string, T[]>();
  for (const z of [...zeilen].sort((a, b) => a.erstellt_am.localeCompare(b.erstellt_am) || a.id - b.id)) je.set(z.adrnr, [...(je.get(z.adrnr) ?? []), z]);
  return [...je.values()].map((l) => {
    const z = l[l.length - 1];
    return { ...z, aktuell: z.inhalt_hash === hashJetzt, frueher: l.length - 1 };
  }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Zusammenfassung für Kopf und Freigabe: wie viele haben zur aktuellen Fassung signiert und wie */
export function signaturStand(aktuelle: { votum: Votum; aktuell: boolean }[], berechtigt: number) {
  const gueltig = aktuelle.filter((a) => a.aktuell);
  const z = (v: Votum) => gueltig.filter((a) => a.votum === v).length;
  return { berechtigt, signiert: gueltig.length, veraltet: aktuelle.length - gueltig.length, zustimmung: z('ZUSTIMMUNG'), enthaltung: z('ENTHALTUNG'), ablehnung: z('ABLEHNUNG') };
}

export function signaturStandText(st: ReturnType<typeof signaturStand>): string {
  if (!st.signiert && !st.veraltet) return `noch keine Signatur (${st.berechtigt} Vorstandsmitglieder)`;
  const teile = [`${st.signiert} von ${st.berechtigt} signiert`];
  const v = [st.zustimmung && `${st.zustimmung} Zustimmung`, st.enthaltung && `${st.enthaltung} Enthaltung`, st.ablehnung && `${st.ablehnung} Ablehnung`].filter(Boolean);
  if (v.length) teile.push(v.join(', '));
  if (st.veraltet) teile.push(`${st.veraltet} zu einer früheren Fassung`);
  return teile.join(' · ');
}

export interface StimmZeile { id: number; adrnr: string; name: string; stimme: Stimme; text_hash: string; erstellt_am: string }

/** Stimmen eines Beschlusses: je Person die letzte; gezählt wird nur, was zum aktuellen Wortlaut abgegeben wurde */
export function stimmenZaehlen(zeilen: StimmZeile[], textHash: string) {
  const letzte = new Map<string, StimmZeile>();
  for (const z of [...zeilen].sort((a, b) => a.erstellt_am.localeCompare(b.erstellt_am) || a.id - b.id)) letzte.set(z.adrnr, z);
  const l = [...letzte.values()];
  const gueltig = l.filter((z) => z.text_hash === textHash);
  const n = (s: Stimme) => gueltig.filter((z) => z.stimme === s).length;
  return {
    ja: n('JA'), nein: n('NEIN'), enthaltung: n('ENTHALTUNG'), abgegeben: gueltig.length, veraltet: l.length - gueltig.length,
    namen: gueltig.map((z) => ({ name: z.name, stimme: z.stimme })).sort((a, b) => a.name.localeCompare(b.name, 'de')),
  };
}

/** Ergebnis aus den Zahlen: mehr Ja als Nein = angenommen (einfache Mehrheit der abgegebenen Stimmen, Enthaltungen zählen nicht) */
export const ergebnisAus = (ja: number, nein: number): 'ANGENOMMEN' | 'ABGELEHNT' => (ja > nein ? 'ANGENOMMEN' : 'ABGELEHNT');

/** Adresse der Seite „Protokoll signieren“ (QR-Code) – die Person kommt aus der Anmeldung, der Link trägt kein Geheimnis */
export function signaturLink(portal: string, sitzungId: number): string {
  return `${portal.replace(/\/+$/, '')}/tco/protokoll-signieren?s=${sitzungId}`;
}
