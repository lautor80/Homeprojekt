/**
 * Datenauskunft als PDF im TCO-Druckformat: Deckblatt (Verantwortlicher, betroffene Person, Datum, Zwecke/Empfänger/
 * Speicherdauer aus den Einstellungen, Übersicht der Quellen), danach je Quelle die Daten – wenige Datensätze als
 * Feldliste, viele als Tabelle. Sehr lange Listen werden im PDF gekürzt (vollständig im JSON-Export).
 */
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { logoWeiss, type Verein } from '../verein.js';
import { alleFusszeilen, C, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import { anzeige, datText, type Abschnitt, type Auskunft } from './regeln.js';

/** höchstens so viele Zeilen je Quelle im PDF */
export const PDF_MAX_ZEILEN = 300;
const BREITE = RIGHT - LEFT;
const UNTEN = 270;

/** Standardschriften kennen nur WinAnsi: Pfeil ersetzen, übrige Zeichen außerhalb (z. B. Emojis) weglassen */
const ws = (s: string) => s.replace(/→/g, '»').replace(/−/g, '-').replace(/[\t\r]/g, ' ').replace(/[^\n -ÿ€–—„“”‚‘’•…‹›]/g, '');

const zeitpunkt = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });

export async function auskunftPdf(v: Verein, a: Auskunft): Promise<Buffer> {
  const p = new Pdf({ title: `Datenauskunft ${a.person.name}`, author: v.name, creator: 'TCO Vereinsportal', subject: a.person.adrnr });
  let y = 0;

  const seite = () => { p.newPage(); y = 20; };
  const platz = (h: number) => { if (y + h > UNTEN) seite(); };

  /** Text umbrechen; Wörter, die allein breiter sind als die Spalte (IBAN, Adressen), werden hart getrennt */
  const zeilen = (text: string, size: number, breite: number): string[] => {
    const out: string[] = [];
    for (const absatz of ws(text).split('\n')) {
      const teile = umbruch(p, absatz, size, breite);
      if (!teile.length) { out.push(''); continue; }
      for (let t of teile) {
        while (t.length > 1 && p.textWidth(t, { size }) > breite) {
          let n = t.length - 1;
          while (n > 1 && p.textWidth(t.slice(0, n), { size }) > breite) n--;
          out.push(t.slice(0, n));
          t = t.slice(n);
        }
        out.push(t);
      }
    }
    return out;
  };
  const absatz = (text: string, size = 9, color = C.ink) => {
    for (const z of zeilen(text, size, BREITE)) {
      platz(4.4);
      p.text(LEFT, y, z, { size, color });
      y += 4.4;
    }
    y += 2;
  };
  const ueberschrift = (titel: string) => {
    platz(16);
    p.text(LEFT, y, ws(titel).toUpperCase(), { size: 8, bold: true, color: C.orangeDk });
    p.line(LEFT, y + 1.5, RIGHT, y + 1.5, C.linie, 0.3);
    y += 6.5;
  };

  // ---------------------------------------------------------------- Deckblatt
  p.newPage();
  p.rect(0, 0, 210, 46, { fill: C.orange });
  p.text(LEFT, 25, 'DATENAUSKUNFT', { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 33.5, 'Auskunft über gespeicherte personenbezogene Daten', { size: 12, color: 'FFFFFF' });
  p.text(LEFT, 40.5, `Stand ${zeitpunkt(a.erstellt_am)} · erstellt von ${ws(a.erstellt_von)}`, { size: 8.5, color: 'FFFFFF' });
  p.image(logoWeiss(v), 137, 5.6, 57, 34.7);

  y = 54;
  const kasten: [string, string[]][] = [
    ['VERANTWORTLICHER', [a.verantwortlicher.name, a.verantwortlicher.anschrift, a.verantwortlicher.ansprechpartner ? `Ansprechpartner: ${a.verantwortlicher.ansprechpartner}` : '', a.verantwortlicher.email]],
    ['BETROFFENE PERSON', [a.person.name, a.person.anschrift, a.person.geburtsdatum ? `geboren am ${datText(a.person.geburtsdatum)}` : '', `Adressnummer ${a.person.adrnr}`]],
  ];
  p.rect(LEFT, y, BREITE, 34, { fill: C.orangeSoft, radius: 3 });
  kasten.forEach(([titel, werte], i) => {
    const x = LEFT + 5 + i * 87;
    p.text(x, y + 6, titel, { size: 6.5, bold: true, color: C.orangeDk });
    let yy = y + 11.5;
    for (const [j, w] of werte.filter(Boolean).entries()) {
      for (const z of zeilen(w, 9, 80).slice(0, 2)) { p.text(x, yy, z, { size: 9, bold: j === 0, color: C.ink }); yy += 4.6; }
    }
  });
  y += 42;

  ueberschrift('Zwecke der Verarbeitung');
  absatz(a.texte.zwecke);
  ueberschrift('Empfänger');
  absatz(a.texte.empfaenger);
  ueberschrift('Speicherdauer');
  absatz(a.texte.speicherdauer);
  ueberschrift('Hinweise');
  absatz(a.texte.hinweis);
  if (!a.bankdaten_klar) absatz('Bankdaten (IBAN, BIC, Kontoinhaber) sind in dieser Ausfertigung maskiert.', 9, C.grau);

  const mitDaten = a.abschnitte.filter((s) => s.anzahl > 0);
  const ohneDaten = a.abschnitte.filter((s) => s.anzahl === 0);
  ueberschrift(`Übersicht: ${a.summe.mit_daten} von ${a.summe.quellen} Quellen mit Daten, ${a.summe.zeilen} Datensätze`);
  let gruppe = '';
  for (const s of mitDaten) {
    if (s.gruppe !== gruppe) { gruppe = s.gruppe; platz(9); p.text(LEFT, y, ws(gruppe), { size: 8.5, bold: true, color: C.ink }); y += 4.4; }
    platz(4.2);
    p.text(LEFT + 4, y, ws(s.titel), { size: 8.5, color: C.ink });
    p.text(RIGHT, y, `${s.anzahl}${s.gekuerzt ? '+' : ''}`, { size: 8.5, color: C.ink, align: 'R' });
    y += 4.2;
  }
  y += 3;

  // ---------------------------------------------------------------- Daten je Quelle
  const feldliste = (s: Abschnitt) => {
    s.zeilen.slice(0, PDF_MAX_ZEILEN).forEach((z, i) => {
      if (i > 0) { platz(4); p.line(LEFT, y - 2.5, RIGHT, y - 2.5, C.linie, 0.2); y += 1.5; }
      for (const f of s.felder) {
        const w = anzeige(z[f.spalte], f.art);
        if (!w) continue;
        const teile = zeilen(w, 8.5, BREITE - 62);
        platz(Math.min(teile.length, 3) * 4.1);
        p.text(LEFT, y, ws(f.titel), { size: 8, color: C.grau });
        for (const t of teile) { platz(4.1); p.text(LEFT + 62, y, t, { size: 8.5, color: C.ink }); y += 4.1; }
      }
    });
  };
  const tabelle = (s: Abschnitt) => {
    // Spaltenbreite nach dem breitesten Inhalt (gedeckelt), auf die Seitenbreite verteilt
    const size = 7.5;
    const daten = s.zeilen.slice(0, PDF_MAX_ZEILEN).map((z) => s.felder.map((f) => anzeige(z[f.spalte], f.art)));
    const wunsch = s.felder.map((f, i) => Math.min(60, Math.max(p.textWidth(ws(f.titel), { size: 7, bold: true }), ...daten.slice(0, 60).map((r) => p.textWidth(ws(r[i]), { size }))) + 3));
    const summe = wunsch.reduce((x, w) => x + w, 0);
    const breiten = wunsch.map((w) => (w / summe) * BREITE);
    const xs = breiten.map((_, i) => LEFT + breiten.slice(0, i).reduce((x, w) => x + w, 0));
    const kopf = () => {
      const k = s.felder.map((f, i) => zeilen(f.titel, 7, breiten[i] - 2));
      const h = Math.max(...k.map((z) => z.length)) * 3.4 + 2.6;
      p.rect(LEFT, y - 3.2, BREITE, h, { fill: C.orangeSoft });
      k.forEach((z, i) => z.forEach((t, j) => p.text(xs[i] + 1, y + j * 3.4, t, { size: 7, bold: true, color: C.orangeDk })));
      y += h + 0.6;
    };
    platz(14);
    kopf();
    for (const r of daten) {
      const zellen = r.map((w, i) => zeilen(w, size, breiten[i] - 2));
      const h = Math.max(1, ...zellen.map((z) => z.length)) * 3.5 + 1.4;
      if (y + h > UNTEN) { seite(); kopf(); }
      zellen.forEach((z, i) => z.forEach((t, j) => p.text(xs[i] + 1, y + j * 3.5, t, { size, color: C.ink })));
      p.line(LEFT, y + h - 3, RIGHT, y + h - 3, C.linie, 0.15);
      y += h;
    }
  };

  gruppe = '';
  for (const s of mitDaten) {
    if (s.gruppe !== gruppe) {
      gruppe = s.gruppe;
      platz(30);
      y += 4;
      p.text(LEFT, y, ws(gruppe), { size: 13, bold: true, color: C.ink });
      y += 8;
    }
    ueberschrift(`${s.titel} (${s.anzahl}${s.gekuerzt ? '+' : ''})`);
    if (s.zeilen.length <= 2 || s.felder.length > 8) feldliste(s); else tabelle(s);
    y += 2;
    if (s.zeilen.length > PDF_MAX_ZEILEN) absatz(`… ${s.zeilen.length - PDF_MAX_ZEILEN} weitere Datensätze – vollständig im JSON-Export.`, 8, C.grau);
    if (s.gekuerzt) absatz('Es gibt mehr Datensätze als hier ausgegeben; die Liste wurde gekürzt.', 8, C.grau);
    if (s.hinweis) absatz(s.hinweis, 8, C.grau);
    y += 3;
  }

  ueberschrift('Quellen ohne Daten zu dieser Person');
  absatz(ohneDaten.length ? ohneDaten.map((s) => s.titel).join(' · ') : '–', 8.5);
  if (a.auf_anfrage.length) {
    ueberschrift('Auf Anfrage beim Vorstand');
    absatz(`Folgende Angaben gibt der Vorstand nach Sichtung heraus: ${a.auf_anfrage.join(' · ')}.`, 8.5);
  }
  ueberschrift('In dieser Auskunft nicht enthalten');
  for (const n of a.nicht_enthalten) absatz(`• ${n}`, 8.5);

  alleFusszeilen(p, v);
  return p.render();
}
