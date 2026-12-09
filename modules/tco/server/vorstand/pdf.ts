import { dat, heute } from '../format.js';
import { C, LEFT, umbruch } from '../pdf/layout.js';
import type { Db, Verein } from '../verein.js';
import { Abschlussdruck, OBEN, UNTEN } from '../abschluss/pdf.js';
import { sitzungLesen, type Eintrag, type SitzungDetail } from './logik.js';
import { abstimmungText, ART_TEXT, istGv, TEILNAHME_TEXT, verlaufKurz } from './regeln.js';
import { gliederungVon, textLesen, type Farbe, type Stueck } from './format.js';
import { signaturenLesen, stimmenLesen, type Signaturen, type StimmenEintrag } from './signatur.js';
import { STIMME_TEXT, signaturStandText, VOTUM_TEXT, type Votum } from './signatur-regeln.js';

/**
 * Protokoll einer Vorstandssitzung bzw. Generalversammlung als PDF – im Layout der übrigen Vereinsdrucke (Kopfband, Karten, Folgekopf, Fußzeile).
 * Kopf mit Datum, Zeit, Ort und Stand; Teilnehmer; je Tagesordnungspunkt Text, Beschlüsse mit Nummer und Abstimmung,
 * Aufgaben mit Verantwortlichen und Frist; Anlagen; Freigabevermerk bzw. Zeilen für die Unterschriften.
 * Protokolltexte erscheinen formatiert (fett, kursiv, durchgestrichen, Listen, anklickbare Verknüpfungen – format.ts).
 */
const ROT = 'B3261E';
const GRUEN = '2E7D32';
const BLAU = '0057BD';
/** Textfarben der Protokolltexte ({rot}…{/rot} usw.) und Markierung (==…==) */
const TEXTFARBE: Record<Farbe, string> = { rot: ROT, orange: 'C35500', gruen: GRUEN, blau: BLAU };
const MARKIERT = 'FFF3B8';
/** Rahmen und Symbol der Einträge – Farben wie in der Sitzungsansicht (Information blau, Warnung orange) */
const RAHMEN = { BESCHLUSS: BLAU, AUFGABE: 'E76500', ERLEDIGT: GRUEN } as const;
const VOTUM_FARBE: Record<Votum, string> = { ZUSTIMMUNG: GRUEN, ENTHALTUNG: C.grau, ABLEHNUNG: ROT };
/** Anlage im Druck: Datei mit Namen, Link als anklickbare Bezeichnung mit Adresse */
const anlageText = (a: { dateiname: string; url: string | null }) => (a.url ? `[${a.dateiname.replace(/[[\]]/g, '')}](${a.url}) (${a.url})` : a.dateiname);

class Protokolldruck extends Abschlussdruck {
  constructor(v: Verein, readonly s: SitzungDetail, titel: string, readonly sig: Signaturen, readonly stimmen: StimmenEintrag[]) { super(v, Number(s.datum.slice(0, 4)), titel); }

  /**
   * Eintrag in einem farbigen Rahmen: links ein kräftiger Balken, darum eine feine Linie, oben links ein Symbol. Der Inhalt wird
   * zuerst gedruckt, der Rahmen danach – über Seitenumbrüche hinweg je Seite ein Stück (oben bzw. unten offen).
   */
  rahmen(farbe: string, symbol: 'beschluss' | 'aufgabe' | 'erledigt', inhalt: () => void) {
    this.platz(12);
    const x = LEFT + 1, w = 172, start = { seite: this.p.pageCount() - 1, y: this.y - 4 };
    this.y += 0.6;
    inhalt();
    const ende = { seite: this.p.pageCount() - 1, y: this.y - 1.5 };
    for (let seite = start.seite; seite <= ende.seite; seite++) {
      this.p.setPage(seite);
      const y0 = seite === start.seite ? start.y : OBEN - 4, y1 = seite === ende.seite ? ende.y : UNTEN;
      this.p.rect(x, y0, w, y1 - y0, { stroke: farbe, lw: 0.25, radius: 1.2 });
      this.p.rect(x, y0, 1.4, y1 - y0, { fill: farbe });
    }
    this.p.setPage(ende.seite);
    // Symbol: Beschluss = Kreis mit Haken, Aufgabe = Kästchen (erledigt: grün mit Haken)
    this.p.setPage(start.seite);
    const cx = x + 5, cy = start.y + 3.6;
    if (symbol === 'beschluss') {
      this.p.circle(cx, cy, 1.9, farbe);
      this.haken(cx, cy, 'FFFFFF');
    } else {
      this.p.rect(cx - 1.8, cy - 1.8, 3.6, 3.6, symbol === 'erledigt' ? { fill: farbe, radius: 0.5 } : { stroke: farbe, lw: 0.35, radius: 0.5 });
      if (symbol === 'erledigt') this.haken(cx, cy, 'FFFFFF');
    }
    this.p.setPage(ende.seite);
    this.y += 1.5;
  }

  private haken(cx: number, cy: number, farbe: string) {
    this.p.line(cx - 1, cy, cx - 0.25, cy + 0.8, farbe, 0.45);
    this.p.line(cx - 0.25, cy + 0.8, cx + 1.1, cy - 0.8, farbe, 0.45);
  }

  /** digitale Stimmen eines Beschlusses (freiwillig abgegeben) */
  stimmenZeile(e: Eintrag) {
    const st = this.stimmen.find((x) => x.eintrag_id === e.id);
    if (!st?.abgegeben) return;
    const je = (['JA', 'NEIN', 'ENTHALTUNG'] as const).map((k) => {
      const n = st.namen.filter((x) => x.stimme === k).map((x) => x.name);
      return n.length ? `${STIMME_TEXT[k]} ${n.length} (${n.join(', ')})` : '';
    }).filter(Boolean).join(' · ');
    this.absatz(`Digital abgestimmt: ${je}`, { einzug: 9, size: 7.5, color: C.grau });
  }

  /** Signaturen der Vorstandsmitglieder (Zustimmung, Enthaltung, Ablehnung, Kommentar) – je Person die letzte */
  signaturen() {
    const g = this.sig;
    if (!g.mitglieder.length) return;
    this.platz(24);
    this.txt(LEFT, 'Signaturen der Vorstandsmitglieder', { bold: true, color: C.orangeDk });
    this.y += 4.5;
    this.absatz(signaturStandText(g.stand), { size: 8, color: C.grau });
    this.y += 1.5;
    for (const m of g.mitglieder) {
      const sg = m.signatur;
      const komm = sg?.kommentar ? umbruch(this.p, `„${sg.kommentar}“`, 8, 104) : [];
      this.platz(6 + komm.length * 3.8);
      this.p.line(LEFT, this.y - 3.6, LEFT + 174, this.y - 3.6, C.linie, 0.2);
      this.txt(LEFT, this.kurz(`${m.name}${m.rolle ? ` (${m.rolle})` : ''}`, 54, 8.5), { size: 8.5 });
      if (sg) {
        this.txt(LEFT + 56, VOTUM_TEXT[sg.votum], { size: 8.5, bold: true, color: VOTUM_FARBE[sg.votum] });
        const wann = new Date(sg.erstellt_am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        this.txt(LEFT + 82, `${wann} Uhr${sg.weg === 'QR' ? ' · per QR-Code' : ''}${sg.aktuell ? '' : ' · zu einer früheren Fassung'}`, { size: 7.5, color: sg.aktuell ? C.grau : ROT });
        komm.forEach((z, i) => this.p.text(LEFT + 56, this.y + 4 + i * 3.8, z, { size: 8, italic: true, color: C.ink }));
      } else {
        this.txt(LEFT + 56, `nicht signiert${m.teilnahme !== 'ANWESEND' && m.teilnahme !== 'OFFEN' ? ` (${TEILNAHME_TEXT[m.teilnahme as keyof typeof TEILNAHME_TEXT] ?? m.teilnahme})` : ''}`, { size: 8, color: C.grau });
      }
      this.y += 5 + komm.length * 3.8;
    }
    this.y += 1;
    this.absatz(`Fingerabdruck dieser Fassung (SHA-256): ${g.hash.slice(0, 16)}…${g.hash.slice(-8)} · ${g.pruefung.anzahl} Signatur${g.pruefung.anzahl === 1 ? '' : 'en'} im Verlauf, Hash-Kette ${g.pruefung.ok ? 'geprüft und unverändert' : 'BESCHÄDIGT – bitte prüfen'}. Signiert hat jedes Mitglied selbst mit seiner Anmeldung im Vereinsportal.`,
      { size: 7, color: g.pruefung.ok ? C.grau : ROT });
    this.y += 4;
  }

  absatz(text: string, o: { size?: number; color?: string; bold?: boolean; einzug?: number } = {}) {
    const size = o.size ?? 8.5, x = LEFT + (o.einzug ?? 0), breite = 172 - (o.einzug ?? 0);
    for (const roh of text.split(/\r?\n/)) {
      const fett = /^\*\*(.*)\*\*$/.exec(roh.trim());
      const zeilen = umbruch(this.p, (fett ? fett[1] : roh).replace(/\*\*|__/g, ''), size, breite);
      if (!zeilen.length) { this.y += size * 0.25; continue; }
      for (const z of zeilen) { this.platz(size * 0.5); this.txt(x, z, { size, color: o.color ?? C.ink, bold: o.bold || !!fett }); this.y += size * 0.47; }
    }
  }

  /** formatierter Text (format.ts): Absätze, Aufzählungen, fett/kursiv/durchgestrichen, Verknüpfungen blau und anklickbar */
  formatiert(text: string, o: { size?: number; color?: string; bold?: boolean; einzug?: number } = {}) {
    const size = o.size ?? 8.5, x0 = LEFT + (o.einzug ?? 0), breite = 172 - (o.einzug ?? 0), farbe = o.color ?? C.ink;
    textLesen(text).forEach((b, i) => {
      if (i > 0) this.y += size * 0.25;
      if (b.art === 'absatz') b.zeilen.forEach((z, k) => { const e = (b.einzug?.[k] ?? 0) * 6; this.zeileDrucken(z, x0 + e, breite - e, size, farbe, !!o.bold); });
      else b.punkte.forEach((z, k) => {
        // Unterpunkte je Ebene 5 mm weiter rechts, Aufzählungszeichen • / – im Wechsel
        const g = gliederungVon(b, k), e = g.ebene * 5;
        this.zeileDrucken(z, x0 + 5 + e, breite - 5 - e, size, farbe, !!o.bold, { text: g.nummeriert ? `${g.nr}.` : g.ebene % 2 ? '–' : '•', x: x0 + 1 + e });
      });
    });
  }

  private zeileDrucken(stuecke: Stueck[], x0: number, breite: number, size: number, farbe: string, fett: boolean, marke?: { text: string; x: number }) {
    const worte = stuecke.flatMap((s) => s.text.split(/(\s+)/).filter(Boolean).map((t) => ({ t, s })));
    const stil = (s: Stueck) => ({ size, bold: fett || !!s.fett, italic: !!s.kursiv, color: s.href ? BLAU : s.farbe ? TEXTFARBE[s.farbe] : farbe });
    let zeile: typeof worte = [], w = 0, erste = true;
    const ausgeben = () => {
      while (zeile.length && !zeile[zeile.length - 1].t.trim()) zeile.pop();
      this.platz(size * 0.5);
      if (erste && marke) this.txt(marke.x, marke.text, { size, color: farbe });
      let x = x0;
      for (const { t, s } of zeile) {
        const o = stil(s), tw = this.p.textWidth(t, o);
        // Markierung: gelb hinterlegt (auch die Leerzeichen dazwischen)
        if (s.markiert) this.p.rect(x, this.y - size * 0.33, tw, size * 0.43, { fill: MARKIERT });
        if (t.trim()) {
          this.txt(x, t, o);
          if (s.durch) this.p.line(x, this.y - size * 0.12, x + tw, this.y - size * 0.12, o.color, 0.25);
          if (s.href) { this.p.line(x, this.y + 0.6, x + tw, this.y + 0.6, BLAU, 0.2); this.p.link(x, this.y - size * 0.35, tw, size * 0.45, s.href); }
        }
        x += tw;
      }
      this.y += size * 0.47;
      zeile = []; w = 0; erste = false;
    };
    if (!worte.length) { this.y += size * 0.25; return; }
    for (const wort of worte) {
      if (!wort.t.trim() && !zeile.length) continue;
      const tw = this.p.textWidth(wort.t, stil(wort.s));
      if (w + tw > breite && zeile.length) { ausgeben(); if (!wort.t.trim()) continue; }
      zeile.push(wort); w += tw;
    }
    if (zeile.length) ausgeben();
  }

  drucken() {
    const s = this.s;
    this.teilBeginnen(`Protokoll ${s.nr}`);
    this.kopfband('PROTOKOLL', this.kurz(`${s.nr} · ${s.titel}`, 112, 10));
    this.kennzahl(LEFT, 'DATUM', dat(s.datum));
    this.kennzahl(52, 'ZEIT', s.beginn ? `${s.beginn}${s.ende ? `–${s.ende}` : ''} Uhr` : '–');
    this.kennzahl(86, 'ORT', this.kurz(s.ort ?? '–', 36, 9.5));
    this.kennzahl(126, 'ART', this.kurz(ART_TEXT[s.art], 30, 9.5));
    this.kennzahl(160, 'STAND', s.status === 'FREIGEGEBEN' ? 'freigegeben' : 'Entwurf', s.status === 'FREIGEGEBEN' ? GRUEN : ROT);

    // Teilnehmer
    const gruppe = (status: string, art?: 'GAST') => s.teilnehmer.filter((t) => t.status === status && (art ? t.art === art : t.art === 'VORSTAND'))
      .map((t) => `${t.name}${t.rolle ? ` (${t.rolle})` : ''}`).join('; ');
    const zeilen: [string, string][] = [
      ['Anwesend', gruppe('ANWESEND')], ['Entschuldigt', gruppe('ENTSCHULDIGT')], ['Es fehlten', gruppe('FEHLT')],
      ['Gäste', s.teilnehmer.filter((t) => t.art === 'GAST' && t.status === 'ANWESEND').map((t) => `${t.name}${t.rolle ? ` (${t.rolle})` : ''}`).join('; ')],
      // Anwesenheitsliste der Mitglieder (QR-Code oder von Hand) – vor allem für die Generalversammlung
      [`Mitglieder (${s.anwesende.length})`, s.anwesende.join('; ')],
      ['Sitzungsleitung', s.leitung ?? ''], ['Protokoll', s.protokoll_von ?? ''],
    ];
    this.txt(LEFT, 'Teilnehmer', { bold: true, color: C.orangeDk });
    this.y += 6;
    for (const [k, w] of zeilen.filter(([, w]) => w)) {
      const teile = umbruch(this.p, w, 8.5, 140);
      this.platz(teile.length * 4 + 1);
      this.txt(LEFT, k, { size: 8, color: C.grau });
      teile.forEach((z, i) => this.p.text(LEFT + 32, this.y + i * 4, z, { size: 8.5, color: C.ink }));
      this.y += teile.length * 4 + 1;
    }
    const bf = s.beschlussfaehig;
    // Generalversammlung: Beschlussfähigkeit richtet sich nach der Satzung, nicht nach dem anwesenden Vorstand
    if (bf.ok != null && !istGv(s.art)) {
      this.txt(LEFT + 32, `${bf.anwesend} von ${bf.gesamt} Vorstandsmitgliedern anwesend – ${bf.ok ? 'beschlussfähig' : 'nicht beschlussfähig'}`,
        { size: 8, color: bf.ok ? GRUEN : ROT });
      this.y += 5;
    }
    this.y += 4;
    if (s.bemerkung) { this.formatiert(s.bemerkung); this.y += 3; }

    // Tagesordnung
    this.txt(LEFT, 'Tagesordnung', { bold: true, color: C.orangeDk });
    this.y += 6;
    for (const t of s.tops) this.absatz(`${t.nr}. ${t.titel}${t.status === 'VERTAGT' ? ' (vertagt)' : ''}`, { size: 8.5, einzug: 2 });
    this.y += 4;

    for (const t of s.tops) {
      this.platz(16);
      this.p.rect(LEFT, this.y - 4.4, 174, 6.4, { fill: C.orangeSoft, radius: 1.5 });
      this.txt(LEFT + 2, this.kurz(`TOP ${t.nr}  ${t.titel}`, 130, 9.5), { size: 9.5, bold: true });
      if (t.verantwortlich) this.p.text(190, this.y, this.kurz(t.verantwortlich, 38, 7.5), { size: 7.5, color: C.grau, align: 'R' });
      this.y += 7;
      // Verlauf: frühere Behandlungen des Themas
      if (t.verlauf_vorher.length) this.absatz(`Bisher behandelt: ${verlaufKurz(t.verlauf_vorher)}`, { size: 7.5, color: C.grau, einzug: 2 });
      if (t.status === 'VERTAGT') { this.absatz('Der Punkt wurde vertagt.', { color: C.grau }); }
      if (t.text) { this.formatiert(t.text); this.y += 1.5; }
      for (const e of t.eintraege) {
        this.platz(10);
        if (e.art === 'BESCHLUSS') {
          this.rahmen(RAHMEN.BESCHLUSS, 'beschluss', () => {
            this.txt(LEFT + 9, `Beschluss ${e.nr}`, { size: 8.5, bold: true, color: BLAU });
            this.y += 4.4;
            this.formatiert(e.text, { einzug: 9, bold: true });
            const a = abstimmungText(e);
            if (a) this.absatz(`Abstimmung: ${a}`, { einzug: 9, size: 8, bold: true, color: e.ergebnis === 'ABGELEHNT' ? ROT : e.ergebnis === 'ANGENOMMEN' ? GRUEN : C.grau });
            this.stimmenZeile(e);
          });
        } else if (e.art === 'AUFGABE') {
          const erledigt = !!e.erledigt_am;
          this.rahmen(erledigt ? RAHMEN.ERLEDIGT : RAHMEN.AUFGABE, erledigt ? 'erledigt' : 'aufgabe', () => {
            const wer = [e.verantwortlich, e.faellig && `bis ${dat(e.faellig)}`].filter(Boolean).join(' · ');
            this.txt(LEFT + 9, 'Aufgabe', { size: 8.5, bold: true, color: erledigt ? GRUEN : RAHMEN.AUFGABE });
            if (wer) this.p.text(188, this.y, this.kurz(wer, 120, 8), { size: 8, bold: true, color: C.ink, align: 'R' });
            this.y += 4.4;
            this.formatiert(e.text, { einzug: 9 });
            if (erledigt) this.absatz(`erledigt am ${dat(e.erledigt_am!.slice(0, 10))}${e.erledigt_von ? ` (${e.erledigt_von})` : ''}`, { einzug: 9, size: 7.5, color: GRUEN });
          });
        } else if (e.art === 'FOLIE') {
          this.formatiert(`Folie: ${e.text}${e.folie_kurz ? ` (${e.folie_kurz})` : ''}`, { einzug: 2, size: 8, color: C.grau });
        } else {
          this.formatiert(`Info: ${e.text}`, { einzug: 2, color: C.grau });
        }
        this.y += 1.5;
      }
      const anl = s.anlagen.filter((a) => a.top_id === t.id);
      if (anl.length) this.formatiert(`Anlagen: ${anl.map(anlageText).join('; ')}`, { einzug: 2, size: 7.5, color: C.grau });
      this.y += 4;
    }

    const allg = s.anlagen.filter((a) => a.top_id == null && !(s.importiert && a.mime === 'text/markdown'));
    if (allg.length) {
      this.platz(12);
      this.txt(LEFT, 'Anlagen', { bold: true, color: C.orangeDk });
      this.y += 6;
      for (const a of allg) this.formatiert(`– ${anlageText(a)}`, { size: 8 });
      this.y += 4;
    }

    this.signaturen();

    // Freigabe bzw. Unterschriften
    this.platz(30);
    this.y += 4;
    if (s.status === 'FREIGEGEBEN' && s.freigegeben_am) {
      this.absatz(`Das Protokoll wurde am ${dat(s.freigegeben_am.slice(0, 10))} von ${s.freigegeben_von ?? 'unbekannt'} im Vereinsportal freigegeben.`, { color: GRUEN });
    } else {
      this.y += 10;
      this.p.line(LEFT, this.y, LEFT + 70, this.y, C.grau, 0.3);
      this.p.line(LEFT + 100, this.y, LEFT + 170, this.y, C.grau, 0.3);
      this.y += 4;
      this.txt(LEFT, `Protokoll${s.protokoll_von ? `: ${s.protokoll_von}` : ''}`, { size: 7.5, color: C.grau });
      this.txt(LEFT + 100, `Sitzungsleitung${s.leitung ? `: ${s.leitung}` : ''}`, { size: 7.5, color: C.grau });
      this.y += 6;
    }
    this.absatz(`Stand ${dat(heute())}${s.importiert ? ' · aus einem älteren Protokoll übernommen' : ''}`, { size: 7, color: C.grau });
  }
}

export async function protokollPdf(db: Db, v: Verein, id: number): Promise<{ pdf: Buffer; titel: string; s: SitzungDetail }> {
  const s = await sitzungLesen(db, id);
  const titel = `Protokoll ${s.nr} ${s.titel} ${dat(s.datum)}`;
  const d = new Protokolldruck(v, s, titel, await signaturenLesen(db, id, { s }), await stimmenLesen(db, id));
  d.drucken();
  return { pdf: await d.render(), titel, s };
}
