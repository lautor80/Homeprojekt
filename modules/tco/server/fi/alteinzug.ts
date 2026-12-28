import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { K } from '../paperless-kontexte.js';
import { betragText, C, kuerzen, LEFT, RIGHT } from '../pdf/layout.js';
import { dat, heute, runden } from '../format.js';
import { logoWeiss, paperless, type Db, type Verein } from '../verein.js';
import { sapErledigt, sapErledigtSetzen } from './belege.js';

/**
 * Alt-Einzüge (docs/tco/alteinzuege.md): Lastschrifteinzüge aus der Zeit vor der Sollstellung stehen je Mitglied als eigene Buchung
 * in FI – gleicher Tag, gleiches Geldkonto, gleiche externe Belegnummer – und haben keinen Beleg. Aus diesen Buchungen entsteht je
 * Einzug ein Protokoll (PDF), das in Paperless abgelegt und an alle Buchungen des Einzugs gehängt wird.
 */

/** ab so vielen Buchungen mit gleicher externer Nummer an einem Tag gilt die Gruppe als Einzug */
export const EINZUG_MIN = 5;

export interface EinzugZeile { internenr: string; text: string; betrag: number; konto: string; kontoName: string }
export interface AltEinzug {
  /** Tag|Geldkonto|externe Belegnummer */
  schluessel: string;
  datum: string; bank: string; bankName: string; belnr: string;
  anzahl: number; summe: number;
  konten: { konto: string; name: string; anzahl: number; summe: number }[];
  zeilen: EinzugZeile[];
}

/** Zahlungseingänge des Jahres auf Geldkonten ohne Beleg, gruppiert zu Einzügen; Läufe der Sollstellung gehören nicht dazu */
export async function altEinzuege(db: Db, jahr: number): Promise<AltEinzug[]> {
  const rows = await db`
    with eingang as (
      select f.internenr, f.konto as bank, f.datum::text as datum, split_part(coalesce(f.belnr, ''), ',', 1) as belnr,
             sum(coalesce(f.soll, 0) - coalesce(f.haben, 0))::float8 as betrag
        from tco.fibuchungen f join tco.fikonten k on k.konto = f.konto and k.kennzahl in ('BA', 'BK')
       where f.datum between ${`${jahr}-01-01`} and ${`${jahr}-12-31`}
         and f.storno_zu is null and split_part(coalesce(f.belnr, ''), ',', 1) <> ''
         and not exists (select 1 from tco.fibuchungen s where s.storno_zu = f.internenr)
         and not exists (select 1 from tco.fipapermap m where m.internenr = f.internenr)
         and not exists (select 1 from tco.fi_kein_beleg n where n.internenr = f.internenr)
         and not exists (select 1 from tco.soll_pos p where p.internenr = f.internenr)
       group by f.internenr, f.konto, f.datum, split_part(coalesce(f.belnr, ''), ',', 1)
      having sum(coalesce(f.soll, 0) - coalesce(f.haben, 0)) > 0
    ), gruppe as (
      select *, count(*) over (partition by datum, bank, belnr)::int as n from eingang
    )
    select g.internenr, g.bank, coalesce(bk.name, '') as bank_name, g.datum, g.belnr, g.betrag,
           coalesce(e.konto, '') as konto, coalesce(ek.name, '') as konto_name, coalesce(e.text, '') as text
      from gruppe g
      left join tco.fikonten bk on bk.konto = g.bank
      left join lateral (select x.konto, x.text from tco.fibuchungen x where x.internenr = g.internenr and x.konto <> g.bank order by x.posnr, x.konto limit 1) e on true
      left join tco.fikonten ek on ek.konto = e.konto
     where g.n >= ${EINZUG_MIN}
     order by g.datum, g.bank, g.belnr, e.text, g.internenr`;
  const je = new Map<string, AltEinzug>();
  for (const r of rows) {
    const schluessel = `${r.datum}|${r.bank}|${r.belnr}`;
    const e = je.get(schluessel) ?? { schluessel, datum: r.datum as string, bank: r.bank as string, bankName: r.bank_name as string, belnr: r.belnr as string, anzahl: 0, summe: 0, konten: [], zeilen: [] };
    const betrag = runden(Number(r.betrag));
    e.zeilen.push({ internenr: r.internenr as string, text: r.text as string, betrag, konto: r.konto as string, kontoName: r.konto_name as string });
    e.anzahl++; e.summe = runden(e.summe + betrag);
    const k = e.konten.find((x) => x.konto === r.konto) ?? e.konten[e.konten.push({ konto: r.konto as string, name: r.konto_name as string, anzahl: 0, summe: 0 }) - 1];
    k.anzahl++; k.summe = runden(k.summe + betrag);
    je.set(schluessel, e);
  }
  return [...je.values()];
}

export const einzugTitel = (e: Pick<AltEinzug, 'datum' | 'bank' | 'belnr'>) => `${e.datum.slice(0, 4)}_${e.datum.slice(5, 7)}_TCO_EINZUG_${e.datum.slice(8, 10)}_${e.bank}_${e.belnr}`;

/** Protokoll eines Alt-Einzugs im Vereinslayout (wie das Protokoll der Sollstellung) */
export async function einzugPdf(v: Verein, e: AltEinzug, benutzer: string): Promise<Buffer> {
  const p = new Pdf({ title: einzugTitel(e), author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage();
  const grau = { size: 7, color: C.grau };
  const fett = { size: 9.5, bold: true, color: C.ink };

  p.rect(0, 0, 210, 46, { fill: C.orange });
  p.text(LEFT, 31, 'LASTSCHRIFTEINZUG', { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 38.5, `Gutschrift vom ${dat(e.datum)} · nachträgliches Protokoll`, { size: 10, color: 'FFFFFF' });
  p.image(logoWeiss(v), 137, 5.6, 57, 34.7);

  const kopf: [string, string][] = [['GUTSCHRIFT AM', dat(e.datum)], ['GELDKONTO', `${e.bank} ${e.bankName}`.trim()], ['EXT. BELEGNUMMER', e.belnr], ['ERSTELLT', `${dat(heute())} · ${benutzer}`]];
  kopf.forEach(([l, w], i) => { p.text(LEFT + i * 44, 58, l, grau); p.text(LEFT + i * 44, 63, kuerzen(p, w, 9.5, 42), fett); });

  let y = 72;
  p.rect(LEFT, y, 174, 18, { fill: C.orangeSoft, radius: 3 });
  [['BUCHUNGEN', String(e.anzahl)], ['SUMME', betragText(e.summe)]].forEach(([l, w], i) => {
    p.text(LEFT + 6 + i * 58, y + 7, l, { size: 7, bold: true, color: C.orangeDk });
    p.text(LEFT + 6 + i * 58, y + 13.5, w, { size: 12, bold: true, color: C.ink });
  });
  y += 27;

  p.text(LEFT, y, 'AUFTEILUNG NACH ERLÖSKONTO', { size: 8, bold: true, color: C.orangeDk });
  y += 6;
  for (const k of [...e.konten].sort((a, b) => a.konto.localeCompare(b.konto))) {
    p.text(LEFT, y, kuerzen(p, `${k.konto} ${k.name}`.trim() || '–', 8.5, 110), { size: 8.5, color: C.ink });
    p.text(RIGHT - 30, y, String(k.anzahl), { size: 8.5, color: C.ink, align: 'R' });
    p.text(RIGHT, y, betragText(k.summe), { size: 8.5, color: C.ink, align: 'R' });
    y += 4.8;
  }
  p.line(LEFT, y, RIGHT, y, C.linie, 0.3);
  y += 5;
  p.text(LEFT, y, 'Gesamt', { size: 9, bold: true, color: C.ink });
  p.text(RIGHT - 30, y, String(e.anzahl), { size: 9, bold: true, color: C.ink, align: 'R' });
  p.text(RIGHT, y, betragText(e.summe), { size: 9, bold: true, color: C.ink, align: 'R' });
  y += 11;

  const kopfzeile = () => {
    p.text(LEFT, y, 'BUCHUNGEN IM EINZELNEN', { size: 8, bold: true, color: C.orangeDk });
    y += 6;
    const sp: [number, string, 'L' | 'R'][] = [[LEFT, 'BUCHUNGSTEXT', 'L'], [LEFT + 100, 'ERLÖSKONTO', 'L'], [LEFT + 142, 'FI-BELEG', 'L'], [RIGHT, 'BETRAG', 'R']];
    for (const [x, t, a] of sp) p.text(x, y, t, { ...grau, align: a });
    y += 2;
    p.line(LEFT, y, RIGHT, y, C.linie, 0.3);
    y += 4.5;
  };
  kopfzeile();
  for (const z of e.zeilen) {
    if (y > 268) { p.newPage(); y = 18; kopfzeile(); }
    p.text(LEFT, y, kuerzen(p, z.text || '–', 8, 97), { size: 8, color: C.ink });
    p.text(LEFT + 100, y, kuerzen(p, `${z.konto} ${z.kontoName}`.trim(), 8, 40), { size: 8, color: C.ink });
    p.text(LEFT + 142, y, String(Number(z.internenr)), { size: 8, color: C.ink });
    p.text(RIGHT, y, betragText(z.betrag), { size: 8, color: C.ink, align: 'R' });
    y += 4.6;
  }
  y += 4;
  if (y > 266) { p.newPage(); y = 18; }
  p.text(LEFT, y, 'Dieses Protokoll wurde nachträglich aus den FI-Buchungen des Einzugs erstellt. Die Summe der Gutschrift steht im Kontoauszug.', { size: 7, color: C.grau });

  const n = p.pageCount();
  for (let i = 0; i < n; i++) {
    p.setPage(i);
    p.rect(0, 282, 210, 15, { fill: C.fuss });
    p.rect(0, 281.2, 210, 1, { fill: C.orange });
    p.text(LEFT, 290.5, `${v.name} · Interner Beleg Lastschrifteinzug`, { size: 7, color: C.grau });
    p.text(RIGHT, 290.5, `${einzugTitel(e)} · Seite ${i + 1} von ${n}`, { size: 7, color: C.grau, align: 'R' });
  }
  return p.render();
}

/** Protokoll erzeugen und in Paperless ablegen (Kontext „Alt-Einzug“); die Dokument-ID muss vorliegen, bevor zugeordnet wird */
export async function einzugAblegen(v: Verein, e: AltEinzug, benutzer: string): Promise<{ id: number; warnungen: string[] }> {
  const titel = einzugTitel(e);
  const pl = paperless(v);
  // liegt das Protokoll schon in Paperless (z. B. beim ersten Versuch zu spät fertig geworden), dieses Dokument benutzen statt ein zweites abzulegen
  const [da] = await pl.dokumenteErsteSeite({ title__iexact: titel }, 1).catch(() => []);
  if (da?.id) return { id: Number(da.id), warnungen: await sapErledigtSetzen(v, Number(da.id)) };
  const pdf = await einzugPdf(v, e, benutzer);
  const r = await kontextAblegen(pl, K.fiAltEinzug, 'tco', {
    titel, datum: e.datum, bank: e.bank, belnr: e.belnr, anzahl: e.anzahl, summe: e.summe, verein: v.name, heute: heute(), benutzer,
  }, pdf, `${titel}.pdf`, { mime: 'application/pdf', benutzer, warteSekunden: 90, ueberschreiben: sapErledigt(v) });
  if (!r.id) throw new BusinessError(`Paperless hat das Protokoll zum ${dat(e.datum)} noch nicht fertig verarbeitet. Es liegt dort ohne Zuordnung – bitte in Paperless prüfen und den Einzug danach erneut belegen.`);
  return { id: r.id, warnungen: r.warnungen };
}
