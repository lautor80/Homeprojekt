/**
 * FinTS 3.0 – Nachrichtenrahmen für PIN/TAN: Kopf (HNHBK), Verschlüsselungskopf (HNVSK) und verschlüsselte Daten (HNVSD,
 * bei PIN/TAN nur ein Umschlag – die Sicherheit kommt aus TLS), Signaturkopf/-abschluss (HNSHK/HNSHA mit PIN und TAN) und
 * Nachrichtenabschluss (HNHBS). Ohne PIN (anonymer Dialog zum Lesen der Bankparameter) entfällt die Sicherung.
 *
 * Nummerierung: HNHBK = 1, HNSHK = 2, Auftragssegmente ab 3, danach HNSHA und HNHBS; HNVSK/HNVSD tragen fest 998/999.
 */
import { dekodieren, feld, segmentKodieren, segmente, text, typ, type Element, type Segment } from './wire.js';

export interface Sicherung {
  blz: string;
  benutzer: string;
  systemId: string;
  pin: string;
  tan?: string | null;
  /** Sicherheitsfunktion = Code des TAN-Verfahrens; „999“ = Ein-Schritt (nur bis das Verfahren bekannt ist) */
  funktion: string;
}

/** Auftragssegment ohne Nummer: Kennung, Version, Datenelemente */
export interface Auftrag { typ: string; version: number; daten: (Element | null | undefined)[] }

function jetzt(): { datum: string; zeit: string } {
  // Ortszeit Deutschland – wie sie die Bank erwartet
  const t = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }); // „2030-03-01 12:34:56“
  return { datum: t.slice(0, 10).replace(/-/g, ''), zeit: t.slice(11, 19).replace(/:/g, '') };
}

/** Nachricht als Byte-String bauen */
export function nachrichtBauen(o: { dialogId: string; nachrichtNr: number; auftraege: Auftrag[]; sicherung: Sicherung | null; referenz?: string }): string {
  const s = o.sicherung;
  const { datum, zeit } = jetzt();
  // Sicherheitskontrollreferenz: in HNSHK und HNSHA gleich, je Nachricht neu
  const ref = o.referenz ?? String(1_000_000 + Math.floor(Math.random() * 9_000_000));
  let nr = s ? 2 : 1;
  const innen: string[] = [];
  if (s) {
    const zweiSchritt = s.funktion !== '999';
    innen.push(segmentKodieren([
      ['HNSHK', String(nr), '4'],
      ['PIN', zweiSchritt ? '2' : '1'], s.funktion, ref, '1', '1', ['1', '', s.systemId || '0'], '1', ['1', datum, zeit],
      ['1', '999', '1'], ['6', '10', '16'], ['280', s.blz, s.benutzer, 'S', '0', '0'],
    ]));
  }
  for (const a of o.auftraege) {
    nr++;
    innen.push(segmentKodieren([[a.typ, String(nr), String(a.version)], ...a.daten]));
  }
  if (s) {
    nr++;
    innen.push(segmentKodieren([['HNSHA', String(nr), '2'], ref, '', s.tan ? [s.pin, s.tan] : [s.pin]]));
  }
  nr++;
  const ende = segmentKodieren([['HNHBS', String(nr), '1'], String(o.nachrichtNr)]);
  let mitte: string;
  if (s) {
    const zweiSchritt = s.funktion !== '999';
    const hnvsk = segmentKodieren([
      ['HNVSK', '998', '3'], ['PIN', zweiSchritt ? '2' : '1'], '998', '1', ['1', '', s.systemId || '0'], ['1', datum, zeit],
      ['2', '2', '13', { bin: '\0'.repeat(8) }, '5', '1'], ['280', s.blz, s.benutzer, 'V', '0', '0'], '0',
    ]);
    mitte = hnvsk + segmentKodieren([['HNVSD', '999', '1'], { bin: innen.join('') }]);
  } else {
    mitte = innen.join('');
  }
  const kopfOhne = (groesse: number) => segmentKodieren([['HNHBK', '1', '3'], String(groesse).padStart(12, '0'), '300', o.dialogId, String(o.nachrichtNr)]);
  const laenge = kopfOhne(0).length + mitte.length + ende.length;
  return kopfOhne(laenge) + mitte + ende;
}

export interface Rueckmeldung { code: string; bezug: string; text: string; parameter: string[]; segment: number | null }

export interface Antwort {
  dialogId: string;
  nachrichtNr: number;
  /** alle Segmente ohne Rahmen (HNVSD ausgepackt) */
  segmente: Segment[];
  /** HIRMG (Nachricht) und HIRMS (je Auftragssegment) */
  meldungen: Rueckmeldung[];
}

/** Antwort der Bank zerlegen */
export function antwortLesen(roh: string): Antwort {
  let segs = dekodieren(roh);
  const kopf = segmente(segs, 'HNHBK')[0];
  if (!kopf) throw new Error('FinTS: Antwort ohne Nachrichtenkopf (HNHBK).');
  const vsd = segmente(segs, 'HNVSD')[0];
  if (vsd) {
    const inner = feld(vsd, 0);
    segs = [...segs.filter((x) => typ(x) !== 'HNVSD'), ...dekodieren(text(inner as never))];
  }
  segs = segs.filter((x) => !['HNHBK', 'HNHBS', 'HNVSK', 'HNSHK', 'HNSHA'].includes(typ(x)));
  const meldungen: Rueckmeldung[] = [];
  for (const s of segs) {
    const t = typ(s);
    if (t !== 'HIRMG' && t !== 'HIRMS') continue;
    const k = Array.isArray(s[0]) ? s[0] : [s[0]];
    const bezugSeg = k[3] !== undefined && text(k[3]) !== '' ? Number(text(k[3])) : null;
    for (const e of s.slice(1)) {
      const g = Array.isArray(e) ? e.map((x) => text(x)) : [text(e)];
      if (!g[0]) continue;
      meldungen.push({ code: g[0], bezug: g[1] ?? '', text: g[2] ?? '', parameter: g.slice(3), segment: t === 'HIRMS' ? bezugSeg : null });
    }
  }
  return { dialogId: text(feld(kopf, 2) as never), nachrichtNr: Number(text(feld(kopf, 3) as never)), segmente: segs, meldungen };
}

/** Fehler (9xxx) der Antwort als lesbarer Text; leer = keine Fehler */
export function fehlerText(a: Antwort): string | null {
  const f = a.meldungen.filter((m) => m.code.startsWith('9'));
  if (!f.length) return null;
  return [...new Set(f.map((m) => `${m.code} ${m.text}`.trim()))].join(' · ');
}

export const hatCode = (a: Antwort, code: string) => a.meldungen.some((m) => m.code === code);
export const meldung = (a: Antwort, code: string) => a.meldungen.find((m) => m.code === code) ?? null;
