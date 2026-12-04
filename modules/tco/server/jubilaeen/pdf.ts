import { dat } from '../format.js';
import { C, LEFT } from '../pdf/layout.js';
import type { Verein } from '../verein.js';
import { Abschlussdruck } from '../abschluss/pdf.js';
import { anlassText, stufenText, type Stufen } from './regeln.js';
import type { Liste, Zeile } from './logik.js';

/**
 * Druckliste der Geburtstage bzw. Vereinsjubiläen – im Layout der übrigen Vereinsdrucke (Kopfband mit Logo, Karte,
 * Folgekopf, Fußzeile; Bausteine aus abschluss/pdf.ts). Offene Anlässe mit Kästchen zum Abhaken, erledigte mit Datum
 * und Namen der Ehrung.
 */
const GRUEN = '2E7D32';
const X = { datum: 21, name: 43, anlass: 101, basis: 137, geehrt: 160 };
const B = { name: 55, anlass: 34, geehrt: 29 };
const HOEHE = 8.4;

class Jubilaeendruck extends Abschlussdruck {
  constructor(v: Verein, jahr: number, readonly titel: string) { super(v, jahr, titel); }

  drucken(liste: Liste, zeilen: Zeile[], stufen: Stufen, heute: string) {
    const jub = liste === 'jubilaeen';
    // „Alle Geburtstage“: statt der Ehrung zählt der Glückwunsch
    const alle = liste === 'alle';
    const offen = zeilen.filter((z) => (alle ? !z.gruss : !z.ehrung)).length;
    this.teilBeginnen(this.titel);
    this.kopfband(jub ? 'VEREINSJUBILÄEN' : 'GEBURTSTAGE', this.kurz(this.titel, 112, 10));
    this.kennzahl(LEFT, 'STAND', dat(heute));
    this.kennzahl(52, 'ANLÄSSE', String(zeilen.length));
    this.kennzahl(82, alle ? 'NOCH NICHT GRATULIERT' : 'NOCH NICHT GEEHRT', String(offen));
    if (liste !== 'demnaechst') this.kennzahl(126, 'STUFEN', this.kurz(jub ? `${stufenText(stufen.jubilaeen)} Jahre` : stufenText(stufen.geburtstage, stufen.ab_jaehrlich), 64, 8.5));

    this.karteBeginnen(jub ? 'Vereinsjubiläen' : 'Geburtstage', [
      { x: X.datum, text: 'Datum', align: 'L' }, { x: X.name, text: 'Name', align: 'L' }, { x: X.anlass, text: 'Anlass', align: 'L' },
      { x: X.basis, text: jub ? 'Eintritt' : 'Geboren', align: 'L' }, { x: X.geehrt, text: alle ? 'Glückwunsch' : 'Geehrt', align: 'L' },
    ]);
    if (!zeilen.length) { this.txt(X.name, 'Keine Einträge zu dieser Auswahl.', { color: C.grau }); this.zeileLinie(); }
    for (const z of zeilen) {
      this.zeilePlatz(HOEHE);
      const y0 = this.y;
      this.txt(X.datum, dat(z.datum), { bold: true });
      this.txt(X.name, this.kurz(z.name, B.name));
      if (z.mitglnrn) this.p.text(X.name, y0 + 3.4, `Mitgl.-Nr. ${z.mitglnrn}`, { size: 6.5, color: C.grau });
      this.txt(X.anlass, this.kurz(anlassText(z.art, z.zahl), B.anlass), { bold: z.rund });
      this.txt(X.basis, dat(z.basis));
      if (alle) {
        if (z.gruss) {
          this.txt(X.geehrt, dat(z.gruss.gesendet_am.slice(0, 10)), { color: GRUEN });
          if (z.gruss.gesendet_von) this.p.text(X.geehrt, y0 + 3.4, this.kurz(z.gruss.gesendet_von, B.geehrt, 6.5), { size: 6.5, color: C.grau });
        } else this.p.rect(X.geehrt, y0 - 3, 3.4, 3.4, { stroke: C.grau, lw: 0.3, radius: 0.5 });
      } else if (z.ehrung) {
        this.txt(X.geehrt, dat(z.ehrung.geehrt_am), { color: GRUEN });
        const zusatz = [z.ehrung.geehrt_von, z.ehrung.notiz].filter(Boolean).join(' · ');
        if (zusatz) this.p.text(X.geehrt, y0 + 3.4, this.kurz(zusatz, B.geehrt, 6.5), { size: 6.5, color: C.grau });
      } else {
        this.p.rect(X.geehrt, y0 - 3, 3.4, 3.4, { stroke: C.grau, lw: 0.3, radius: 0.5 });
      }
      this.y = y0 + HOEHE - 5.6;
      this.zeileLinie();
    }
    this.karteBeenden(`Stand ${dat(heute)} · nur aktive Mitglieder. ${jub
      ? 'Mitgliedsjahre nach dem Eintrittsdatum; Unterbrechungen der Mitgliedschaft sind im Mitgliederstamm nicht geführt und bleiben unberücksichtigt.'
      : 'Wer am 29.02. geboren ist, steht in Jahren ohne Schalttag am 01.03.'} ${alle ? 'Kästchen: noch nicht gratuliert.' : 'Kästchen: Ehrung noch offen – im Portal unter Mitglieder → Geburtstage und Jubiläen festhalten.'}`);
  }
}

export async function jubilaeenPdf(v: Verein, o: { liste: Liste; titel: string; jahr: number; zeilen: Zeile[]; stufen: Stufen; heute: string }): Promise<Buffer> {
  const d = new Jubilaeendruck(v, o.jahr, o.titel);
  d.drucken(o.liste, o.zeilen, o.stufen, o.heute);
  return d.render();
}
