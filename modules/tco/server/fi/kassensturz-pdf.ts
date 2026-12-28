import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { liste, logoWeiss, paperless, plAktiv, type Db, type Verein } from '../verein.js';
import { sapErledigt } from './belege.js';
import { dat, heute } from '../format.js';
import { kontextAblegen, kontextAktualisieren } from '../../../../server/src/lib/paperless-mapping.js';
import { K } from '../paperless-kontexte.js';
import { betragText, C, kuerzen, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import { KASSE_STUECKE, kassensturzLesen, type Kassensturz } from './kassensturz.js';

/**
 * Kassensturz-Protokoll im Vereinslayout (wie der Bericht der Kassenprüfer): Kopfband, Kopfdaten, Zählliste mit jeder
 * Schein- und Münzzeile (Anzahl, Betrag), Buchbestand – Gezählt – Differenz, Grund, Unterschriftszeilen.
 */
const stueck = (w: number) => (w >= 1 ? `${w} €` : `${Math.round(w * 100)} ct`);
export const kassensturzTitel = (k: Pick<Kassensturz, 'konto' | 'stichtag'>) => `Kassensturz ${k.konto} ${dat(k.stichtag)}`;
export const kassensturzDatei = (k: Pick<Kassensturz, 'konto' | 'stichtag' | 'id'>) => `Kassensturz_${k.konto}_${k.stichtag}_${k.id}.pdf`;

export async function kassensturzPdf(v: Verein, k: Kassensturz, kontoName: string): Promise<Buffer> {
  const p = new Pdf({ title: kassensturzTitel(k), author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage();
  const grau = { size: 7, color: C.grau };
  const norm = { size: 9, color: C.ink };
  let y = 0;
  const titel = (t: string) => { p.text(LEFT, y, t, { size: 8, bold: true, color: C.orangeDk }); y += 6; };

  // Kopfband
  p.rect(0, 0, 210, 46, { fill: C.orange });
  p.text(LEFT, 31, 'KASSENSTURZ', { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 38.5, `Konto ${k.konto} ${kontoName}`.trim(), { size: 10, color: 'FFFFFF' });
  p.image(logoWeiss(v), 137, 5.6, 57, 34.7);

  const erfasst = new Date(k.erfasst_am.replace(' ', 'T'));
  const zeit = (t: string) => `${dat(t.slice(0, 10))} ${t.slice(11, 16)}`.trim();
  const kopf: [string, string][] = [
    ['STICHTAG', dat(k.stichtag)], ['GEZÄHLT VON', k.gezaehlt_von], ['ZEUGE', k.zeuge || '–'],
    k.fassung > 1 && k.korrigiert_am ? [`FASSUNG ${k.fassung}`, `korrigiert ${zeit(k.korrigiert_am)}`]
      : ['ERFASST', `${dat(k.erfasst_am.slice(0, 10))} ${Number.isNaN(erfasst.getTime()) ? '' : k.erfasst_am.slice(11, 16)}`.trim()],
  ];
  kopf.forEach(([l, w], i) => { p.text(LEFT + i * 44, 58, l, grau); p.text(LEFT + i * 44, 63, kuerzen(p, w, 9.5, 42), { size: 9.5, bold: true, color: C.ink }); });
  y = 76;

  // Korrektur: Kommentar und wer korrigiert hat – die vorigen Fassungen stehen unten
  if (k.fassung > 1) {
    titel(`KORREKTUR – FASSUNG ${k.fassung}`);
    for (const z of umbruch(p, `${k.korrektur_grund ?? ''} (korrigiert von ${k.korrigiert_von ?? '–'}${k.korrigiert_am ? ` am ${zeit(k.korrigiert_am)}` : ''})`, 9, RIGHT - LEFT)) { p.text(LEFT, y, z, norm); y += 4.6; }
    y += 5;
  }

  // Zählliste
  titel('BARGELD GEZÄHLT');
  const s = k.stueckelung;
  if (s && Object.keys(s).length) {
    const sp: [number, string, 'L' | 'R'][] = [[LEFT, 'SCHEIN / MÜNZE', 'L'], [LEFT + 80, 'ANZAHL', 'R'], [LEFT + 120, 'BETRAG', 'R']];
    for (const [x, t, a] of sp) p.text(x, y, t, { ...grau, align: a });
    y += 2; p.line(LEFT, y, LEFT + 120, y, C.linie, 0.3); y += 4.5;
    for (const w of KASSE_STUECKE) {
      const n = s[String(w)] ?? 0;
      const farbe = n ? C.ink : C.grau;
      p.text(LEFT, y, stueck(w), { size: 8.5, color: farbe });
      p.text(LEFT + 80, y, String(n), { size: 8.5, color: farbe, align: 'R' });
      p.text(LEFT + 120, y, n ? betragText(Math.round(w * n * 100) / 100) : '–', { size: 8.5, color: farbe, align: 'R' });
      y += 4.4;
    }
    p.line(LEFT, y - 2, LEFT + 120, y - 2, C.linie, 0.3); y += 2;
    p.text(LEFT, y, 'Gezählt', { size: 9.5, bold: true, color: C.ink });
    p.text(LEFT + 120, y, betragText(k.gezaehlt), { size: 9.5, bold: true, color: C.ink, align: 'R' });
    y += 9;
  } else {
    p.text(LEFT, y, `Nur die Summe gezählt: ${betragText(k.gezaehlt)}`, norm); y += 9;
  }

  // Vergleich
  titel('VERGLEICH MIT DER BUCHHALTUNG');
  const zeile = (l: string, w: string, fett = false) => {
    p.text(LEFT, y, l, { size: 9, bold: fett, color: C.ink }); p.text(LEFT + 120, y, w, { size: 9, bold: fett, color: C.ink, align: 'R' }); y += 5;
  };
  zeile(`Buchbestand laut FI zum ${dat(k.stichtag)}${Math.abs(k.gebucht) >= 0.01 ? ` (inkl. gebuchter Kassendifferenz ${betragText(k.gebucht)})` : ''}`, betragText(k.soll));
  zeile('Gezählt', betragText(k.gezaehlt));
  zeile(Math.abs(k.gebucht) >= 0.01 ? 'Differenz (noch zu buchen)' : 'Differenz', Math.abs(k.differenz) < 0.01 ? 'stimmt' : `${k.differenz > 0 ? '+' : ''}${betragText(k.differenz)}`, true);
  y += 4;
  if (k.bemerkung) {
    titel('GRUND / BEMERKUNG');
    for (const z of umbruch(p, k.bemerkung, 9, RIGHT - LEFT)) { p.text(LEFT, y, z, norm); y += 4.6; }
    y += 4;
  }
  if (Math.abs(k.differenz) >= 0.01) {
    for (const z of umbruch(p, 'Die Differenz wird in den FI-Belegen über „Differenz buchen“ gebucht; dieses Protokoll ist der Beleg dazu.', 7.5, RIGHT - LEFT)) { p.text(LEFT, y, z, { size: 7.5, color: C.grau }); y += 3.8; }
  }

  // frühere Fassungen
  if (k.fassungen?.length) {
    y += 6;
    titel('FRÜHERE FASSUNGEN');
    const sp: [number, string, 'L' | 'R'][] = [[LEFT, 'FASSUNG', 'L'], [LEFT + 18, 'ERFASST', 'L'], [LEFT + 50, 'VON', 'L'], [LEFT + 100, 'GEZÄHLT', 'R'], [LEFT + 128, 'DIFFERENZ', 'R'], [LEFT + 132, 'ANLASS', 'L']];
    for (const [x, t, a] of sp) p.text(x, y, t, { ...grau, align: a });
    y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 4.5;
    for (const f of k.fassungen) {
      if (y > 252) break;
      p.text(LEFT, y, String(f.fassung), { size: 8, color: C.ink });
      p.text(LEFT + 18, y, zeit(f.erfasst_am), { size: 8, color: C.ink });
      p.text(LEFT + 50, y, kuerzen(p, f.erfasst_von, 8, 32), { size: 8, color: C.ink });
      p.text(LEFT + 100, y, betragText(f.gezaehlt), { size: 8, color: C.ink, align: 'R' });
      p.text(LEFT + 128, y, Math.abs(f.differenz) < 0.01 ? 'stimmt' : betragText(f.differenz), { size: 8, color: C.ink, align: 'R' });
      p.text(LEFT + 132, y, kuerzen(p, f.korrektur_grund ?? 'Original', 8, RIGHT - LEFT - 132), { size: 8, color: C.ink });
      y += 4.4;
    }
  }

  // Unterschriften
  y = Math.min(Math.max(y + 14, 236), 268);
  p.line(LEFT, y, LEFT + 70, y, C.linie, 0.3);
  p.line(LEFT + 96, y, LEFT + 166, y, C.linie, 0.3);
  p.text(LEFT, y + 4, `Gezählt: ${k.gezaehlt_von}`, grau);
  p.text(LEFT + 96, y + 4, k.zeuge ? `Zeuge: ${k.zeuge}` : 'Zeuge', grau);

  p.rect(0, 282, 210, 15, { fill: C.fuss });
  p.rect(0, 281.2, 210, 1, { fill: C.orange });
  p.text(LEFT, 290.5, `${v.name} · ${kassensturzTitel(k)} · Protokoll Nr. ${k.id}${k.fassung > 1 ? ` · Fassung ${k.fassung}` : ''}`, { size: 7, color: C.grau });
  p.text(RIGHT, 290.5, `erfasst von ${k.erfasst_von}`, { size: 7, color: C.grau, align: 'R' });
  return p.render();
}

/** Protokoll als PDF erzeugen und in Paperless ablegen (Kontext „Kassensturz“); ohne Paperless nur Hinweis */
export async function kassensturzAblegen(db: Db, v: Verein, id: number, benutzer: string): Promise<{ docId: number | null; warnungen: string[] }> {
  const k = await kassensturzLesen(db, id);
  if (k.doc_id) return { docId: k.doc_id, warnungen: [] };
  if (!plAktiv(v)) return { docId: null, warnungen: ['Paperless ist nicht eingerichtet – das Protokoll-PDF wurde nicht abgelegt (über „PDF“ jederzeit abrufbar).'] };
  const [n] = await db`select coalesce(name, '') as name from tco.fikonten where konto = ${k.konto}`;
  const pdf = await kassensturzPdf(v, k, (n?.name as string) ?? '');
  const werte = { konto: k.konto, stichtag: k.stichtag, gezaehlt: k.gezaehlt, differenz: betragText(k.differenz), nr: k.id,
    fi_belegpfad: liste(v.fi_beleg_pfad)[0] ?? '', heute: heute(), benutzer };
  const r = await kontextAblegen(paperless(v), K.fiKassensturz, 'tco', werte, pdf, kassensturzDatei(k), { benutzer, ueberschreiben: sapErledigt(v) });
  if (!r.id) return { docId: null, warnungen: ['Das PDF ist an Paperless übergeben, die Dokument-ID lag aber noch nicht vor – bitte später „In Paperless ablegen“ erneut wählen.', ...r.warnungen] };
  await db`update tco.fikassensturz set doc_id = ${r.id} where id = ${id}`;
  return { docId: r.id, warnungen: r.warnungen };
}

/**
 * Nach einer Korrektur: neue Version desselben Paperless-Dokuments (Versionsbezeichnung „Fassung n: Kommentar“), Titel/Notiz nachziehen.
 * Ohne bisheriges Dokument wird das PDF wie beim Speichern neu abgelegt.
 */
export async function kassensturzNeueVersion(db: Db, v: Verein, id: number, benutzer: string): Promise<{ docId: number | null; warnungen: string[] }> {
  const k = await kassensturzLesen(db, id);
  if (!k.doc_id) return kassensturzAblegen(db, v, id, benutzer);
  if (!plAktiv(v)) return { docId: k.doc_id, warnungen: ['Paperless ist nicht eingerichtet – die neue Fassung wurde nicht als Version abgelegt (über „PDF“ abrufbar).'] };
  const [n] = await db`select coalesce(name, '') as name from tco.fikonten where konto = ${k.konto}`;
  const pdf = await kassensturzPdf(v, k, (n?.name as string) ?? '');
  const pl = paperless(v);
  const label = `Fassung ${k.fassung}: ${k.korrektur_grund ?? ''}`.slice(0, 120);
  const task = await pl.uploadVersion(k.doc_id, pdf, kassensturzDatei(k), label);
  await pl.warteAufDokument(task, 15).catch(() => null);
  const werte = { konto: k.konto, stichtag: k.stichtag, gezaehlt: k.gezaehlt, differenz: betragText(k.differenz), nr: k.id,
    fi_belegpfad: liste(v.fi_beleg_pfad)[0] ?? '', heute: heute(), benutzer };
  const r = await kontextAktualisieren(pl, K.fiKassensturz, 'tco', k.doc_id, werte, { benutzer, ueberschreiben: sapErledigt(v) });
  return { docId: k.doc_id, warnungen: r.warnungen };
}
