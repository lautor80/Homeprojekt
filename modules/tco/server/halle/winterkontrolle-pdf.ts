import { dat, eur, heute } from '../format.js';
import { C, LEFT, umbruch } from '../pdf/layout.js';
import type { Verein } from '../verein.js';
import { Abschlussdruck } from '../abschluss/pdf.js';
import type { Winterkontrolle } from './winterkontrolle.js';
import {
  anText, datText, einsatzText, filterText, ohneBerichtText, spieltagStand, standText, winterSicht, type Sicht, type SichtFilter,
} from './winterkontrolle-sicht.js';

/**
 * Kontrolle Winterhallenrunde als PDF im TCO-Layout (DIN A4 hoch; Kopfband mit Logo, Kennzahlen, Karten mit grauem Rand,
 * Folgekopf und Fußzeile des Vereins – Bausteine aus abschluss/pdf.ts). Inhalt wie die Anzeige und mit denselben Filtern
 * (winterkontrolle-sicht.ts): 1 · alle Einsätze je Spieler, 2 · je Spieltag mit Status, 3 · gespielte Spieltage ohne Spielbericht.
 */

type Ausr = 'L' | 'R' | 'C';
interface Sp { x: number; text: string; align: Ausr }

/** Spalten Teil 1 (je Spieler) */
const S1 = { name: 21, nameB: 31, mitgl: 57.5, mann: 64, mannB: 26, spt: 93, e: 98, d: 103, abg: 108.5, off: 117, aus: 125, betrag: 142, bez: 155, offen: 168, rg: 171, rgB: 19 };
/** Spalten Teil 2 (je Spieltag) */
const S2 = { name: 21, nameB: 40, mitgl: 64.5, eins: 69, betrag: 96, rg: 99, an: 116, anB: 31, st: 149, stB: 26, bez: 190 };
const ZH = 3.5; // Zeilenabstand innerhalb einer mehrzeiligen Tabellenzeile
const GROESSE = 7.5;
const ROT = 'B3261E';
const GRUEN = '2B7A3D';

class Winterdruck extends Abschlussdruck {
  kopf: Sp[] = [];

  /** Spaltenkopf mit zentrierten Zahlenspalten (überschreibt den Kopf der Abschluss-Karten) */
  override spaltenkopf() {
    for (const s of this.kopf) this.p.text(s.x, this.y + 7, s.text, { size: 6.5, color: C.grau, align: s.align });
    this.p.line(20, this.y + 9.6, 190, this.y + 9.6, C.linie, 0.3);
    this.y += 14.5;
  }

  karte(titel: string, kopf: Sp[]) {
    this.kopf = kopf;
    this.karteBeginnen(titel, []);
  }

  /** Tabellenzeile mit umbrechenden Spalten: zeilen = je Spalte die Textzeilen */
  zeile(zellen: { x: number; zeilen: string[]; align?: Ausr; bold?: boolean; color?: string }[]) {
    const n = Math.max(1, ...zellen.map((z) => z.zeilen.length));
    const hoehe = 5.6 + (n - 1) * ZH;
    this.zeilePlatz(hoehe);
    const y0 = this.y;
    for (const z of zellen) {
      z.zeilen.forEach((t, j) => this.p.text(z.x, y0 + j * ZH, t, { size: GROESSE, color: z.color ?? C.ink, align: z.align ?? 'L', bold: z.bold }));
    }
    this.y = y0 + hoehe - 5.6;
    this.zeileLinie();
  }

  wrap(text: string, breite: number, size = GROESSE) { return text ? umbruch(this.p, text, size, breite) : []; }
  zahlZelle(x: number, n: number, color = C.ink) { return { x, zeilen: [n ? String(n) : '–'], align: 'C' as const, color: n ? color : C.grau }; }

  spielerTeil(s: Sicht) {
    this.karte('1 · ALLE EINSÄTZE JE SPIELER', [
      { x: S1.name, text: 'SPIELER', align: 'L' }, { x: S1.mitgl, text: 'MITGL.', align: 'C' }, { x: S1.mann, text: 'MANNSCHAFT', align: 'L' },
      { x: S1.spt, text: 'SPT.', align: 'C' }, { x: S1.e, text: 'E', align: 'C' }, { x: S1.d, text: 'D', align: 'C' },
      { x: S1.abg, text: 'ABGER.', align: 'C' }, { x: S1.off, text: 'OFFEN', align: 'C' }, { x: S1.aus, text: 'AUSG.', align: 'C' },
      { x: S1.betrag, text: 'BETRAG', align: 'R' }, { x: S1.bez, text: 'BEZAHLT', align: 'R' }, { x: S1.offen, text: 'OFFEN €', align: 'R' }, { x: S1.rg, text: 'RECHNUNGEN', align: 'L' },
    ]);
    for (const p of s.spieler) {
      const rg = p.rg.join(', ') + (p.zahler.length ? ` (an ${p.zahler.join(', ')})` : '');
      this.zeile([
        { x: S1.name, zeilen: this.wrap(p.name, S1.nameB) },
        { x: S1.mitgl, zeilen: [p.mitglied ? 'ja' : 'nein'], align: 'C', color: p.mitglied ? C.ink : C.orangeDk },
        { x: S1.mann, zeilen: this.wrap(p.mannschaften.join(', '), S1.mannB) },
        { x: S1.spt, zeilen: [String(p.spieltage)], align: 'C' },
        { x: S1.e, zeilen: [String(p.einzel)], align: 'C' },
        { x: S1.d, zeilen: [String(p.doppel)], align: 'C' },
        this.zahlZelle(S1.abg, p.abgerechnet),
        { ...this.zahlZelle(S1.off, p.offen, C.orangeDk), bold: p.offen > 0 },
        { x: S1.aus, zeilen: [`${p.ausgelassen || '–'}${p.unklar ? ` + ${p.unklar} ?` : ''}`], align: 'C', color: p.unklar ? ROT : p.ausgelassen ? C.ink : C.grau },
        { x: S1.betrag, zeilen: [eur(p.betrag)], align: 'R' },
        // Preis ohne Rechnung: grau in Klammern unter dem Betrag
        ...(p.richt ? [{ x: S1.betrag, zeilen: ['', `(${eur(p.richt)})`], align: 'R' as Ausr, color: C.grau }] : []),
        { x: S1.bez, zeilen: [eur(p.bezahlt)], align: 'R', color: p.allesBezahlt ? GRUEN : C.ink, bold: p.allesBezahlt },
        { x: S1.offen, zeilen: [p.offenBetrag ? eur(p.offenBetrag) : '–'], align: 'R', color: p.offenBetrag ? C.orangeDk : C.grau, bold: p.offenBetrag > 0 },
        { x: S1.rg, zeilen: this.wrap(rg, S1.rgB, 7), color: C.grau },
      ]);
    }
    const g = s.summe;
    this.zeilePlatz(8);
    this.band();
    const fett = (x: number, t: string, align: Ausr) => this.txt(x, t, { bold: true, align, size: GROESSE });
    fett(S1.name, `Gesamt · ${g.spieler} Spieler`, 'L');
    fett(S1.spt, String(g.spieltage), 'C'); fett(S1.e, String(g.einzel), 'C'); fett(S1.d, String(g.doppel), 'C');
    fett(S1.abg, String(g.abgerechnet), 'C'); fett(S1.off, String(g.offen), 'C'); fett(S1.aus, `${g.ausgelassen}${g.unklar ? ` + ${g.unklar} ?` : ''}`, 'C');
    fett(S1.betrag, eur(g.betrag), 'R'); fett(S1.bez, eur(g.bezahlt), 'R'); fett(S1.offen, eur(g.offenBetrag), 'R');
    this.y += 0.6;
    this.karteBeenden('SPT. = Spieltage, E = Einzel, D = Doppel; abger. / offen / ausg. (ausgelassen) zählen Spieltage je Stand. '
      + 'Betrag = abgerechnete Einsätze, bezahlt = davon auf bezahlten Rechnungen; grün = alle Rechnungen des Spielers bezahlt; '
      + 'offen € = unbezahlte Rechnungen plus Preis der noch nicht abgerechneten Einsätze.'
      + (g.richt ? ' Betrag in Klammern = ohne Rechnung: Preis des Spieltags laut Hallenpreis, nach Einsätzen verteilt' + ` (zusammen ${eur(g.richt)}).` : ''));
  }

  spieltagTeil(s: Sicht) {
    this.karte('2 · JE SPIELTAG MIT STATUS', [
      { x: S2.name, text: 'SPIELER', align: 'L' }, { x: S2.mitgl, text: 'MITGL.', align: 'C' }, { x: S2.eins, text: 'EINSÄTZE', align: 'L' },
      { x: S2.betrag, text: 'BETRAG', align: 'R' }, { x: S2.rg, text: 'RECHNUNG', align: 'L' }, { x: S2.an, text: 'RECHNUNG AN', align: 'L' },
      { x: S2.st, text: 'STATUS', align: 'L' }, { x: S2.bez, text: 'BEZAHLT AM', align: 'R' },
    ]);
    for (const t of s.spieltage) {
      const st = spieltagStand(t);
      this.zeilePlatz(14);
      this.band();
      const rechts = `${st.text}${st.summe ? ` · ${eur(st.summe)}` : ''}`;
      const farbe = st.k === 'of' || st.k === 'un' ? ROT : st.k === 'ok' ? '2B7A3D' : C.orangeDk;
      this.txt(188, rechts, { size: GROESSE, bold: true, align: 'R', color: farbe });
      const platz = 188 - 23 - this.p.textWidth(rechts, { size: GROESSE, bold: true }) - 4;
      this.txt(23, this.kurz(`${datText(t.datum)} · ${t.mannschaft} · ${t.heim} – ${t.gast}`, platz, GROESSE), { size: GROESSE, bold: true, color: C.orangeDk });
      this.y += 6.4;
      for (const e of t.einsaetze) {
        const mitglied = s.mitglied.get(e.key);
        const marke = e.quelle === 'TEXT' ? ' *' : e.quelle === 'KONTO' ? ' **' : e.quelle === 'RECHNUNG' ? ' ***' : '';
        const status = `${standText(e)}${marke}`;
        const grund = e.grund && e.stand !== 'UNKLAR' ? this.wrap(e.grund, S2.stB, 6.5) : [];
        const auffaellig = e.stand === 'OFFEN' || e.stand === 'UNKLAR';
        this.zeile([
          { x: S2.name, zeilen: this.wrap(e.name, S2.nameB) },
          { x: S2.mitgl, zeilen: [mitglied ? 'ja' : 'nein'], align: 'C', color: mitglied ? C.ink : C.orangeDk },
          { x: S2.eins, zeilen: [einsatzText(e, true) || '–'] },
          { x: S2.betrag, zeilen: [e.betrag !== null ? eur(e.betrag) : e.richtpreis ? `(${eur(e.richtpreis)})` : ''], align: 'R', color: e.betrag === null ? C.grau : C.ink },
          { x: S2.rg, zeilen: [e.rgnr ?? ''] },
          { x: S2.an, zeilen: this.wrap(anText(e), S2.anB) },
          { x: S2.st, zeilen: [...this.wrap(status, S2.stB), ...grund], bold: auffaellig, color: auffaellig ? ROT : C.ink },
          { x: S2.bez, zeilen: [dat(e.bezahlt)], align: 'R' },
        ]);
      }
      this.y += 1.4;
    }
    this.y -= 1.4;
    const textHinweis = s.spieltage.some((t) => t.einsaetze.some((e) => e.quelle === 'TEXT'));
    const kontoHinweis = s.spieltage.some((t) => t.einsaetze.some((e) => e.quelle === 'KONTO'));
    const rechnungHinweis = s.spieltage.some((t) => t.ausRechnung);
    this.karteBeenden(['E = Einzel, D = Doppel.',
      s.summe.richt && 'Betrag in Klammern = ohne Rechnung: Preis laut Hallenpreis, nach Einsätzen verteilt.',
      s.summe.unklar && '„keine Rechnung gefunden“ = Spieltag abgerechnet, für den Spieler aber keine Rechnung (auch nicht auf Konto 8009).',
      kontoHinweis && '** über Konto 8009 und den Namen zugeordnet.',
      textHinweis && '* über den Positionstext zugeordnet (Abrechnung vor dieser Auswertung).',
      rechnungHinweis && '*** Spieltag ohne Spielbericht, aus den Rechnungspositionen „Winterhallenrunde <Datum>“ (Einzel/Doppel nicht bekannt).'].filter(Boolean).join(' '));
  }

  ohneBerichtTeil(s: Sicht) {
    if (!s.ohneBericht.length) return;
    this.karte('3 · GESPIELTE SPIELTAGE OHNE SPIELBERICHT', [{ x: S1.name, text: 'SPIELTAG', align: 'L' }]);
    for (const o of s.ohneBericht) this.zeile([{ x: S1.name, zeilen: this.wrap(ohneBerichtText(o), 166) }]);
    this.karteBeenden('Ohne Spielbericht sind die eingesetzten Spieler nicht bekannt – sie fehlen in Teil 1 und 2, bis der Bericht erfasst ist.');
  }
}

export const winterkontrolleTitel = (saison: string | null) => `Kontrolle Winterhallenrunde${saison ? ` ${saison}` : ''}`;

export async function winterkontrollePdf(v: Verein, d: Winterkontrolle, f: SichtFilter): Promise<{ pdf: Buffer; titel: string }> {
  const titel = winterkontrolleTitel(d.saison);
  const s = winterSicht(d, f);
  const w = new Winterdruck(v, Number(heute().slice(0, 4)), titel);
  w.teilBeginnen(titel);
  w.kopfband('WINTERHALLENRUNDE', `Kontrolle${d.saison ? ` Saison ${d.saison}` : ''} · Stand ${datText(heute())}`);
  w.p.text(LEFT, 43.5, w.kurz(`${filterText(f)} · alle eingesetzten Spieler, auch Nichtmitglieder`, 116, 8), { size: 8, color: 'FFFFFF' });
  const g = s.summe;
  w.kennzahl(LEFT, 'EINGESETZTE SPIELER', String(g.spieler));
  w.kennzahl(56, 'EINSÄTZE (E + D)', String(g.einsaetze));
  w.kennzahl(90, 'OFFEN', String(g.offen), g.offen ? C.orangeDk : C.ink);
  w.kennzahl(116, 'ABGERECHNET', eur(g.betrag));
  w.kennzahl(150, 'DAVON BEZAHLT', eur(g.bezahlt));
  if (!s.spieltage.length) {
    w.karte('KEINE EINSÄTZE', [{ x: S1.name, text: 'HINWEIS', align: 'L' }]);
    w.zeile([{ x: S1.name, zeilen: ['Für diese Auswahl gibt es keine Spieltage der Winterhallenrunde mit Spielbericht.'] }]);
    w.karteBeenden();
  } else {
    w.spielerTeil(s);
    w.spieltagTeil(s);
  }
  w.ohneBerichtTeil(s);
  return { pdf: await w.render(), titel };
}
