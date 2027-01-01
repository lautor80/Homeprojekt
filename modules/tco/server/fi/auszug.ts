/**
 * Kontoauszüge ablegen und den FI-Buchungen zuordnen (docs/tco/kontoauszuege.md). Lesen und Abgleichsregeln: auszug-lesen.ts.
 *
 * Der Auszug hängt an jeder Buchung als eigene Angabe und zählt dort NICHT als Beleg – sonst sähe eine Zahlung ohne Rechnung
 * belegt aus. Ausnahme: Entgelte der Bank, Kontoabschluss und Darlehensraten (`auszugIstBeleg`); dafür ist der Auszug der Beleg.
 */
import { createHash } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { pdfText } from '../../../../server/src/lib/texterkennung.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { addTage, dat, heute } from '../format.js';
import { K } from '../paperless-kontexte.js';
import { liste, paperless, type Db, type Verein } from '../verein.js';
import { sapErledigt, sapErledigtSetzen } from './belege.js';
import { belegeZuordnen } from './buchen.js';
import { fotoErgebnis, fotoLauf, istFotoAuszug } from './auszug-scan.js';
import { auszugIstBeleg, auszugLesen, zuordnen, type Auszug, type AuszugZeile, type Kandidat, type Posten, type Treffer } from './auszug-lesen.js';

const SEITEN_MAX = 60;
const cent = (n: number) => Math.round(n * 100);
export const auszugNr = (a: { nummer: number | null; jahr: number | null }) => `${a.nummer ?? '?'}/${a.jahr ?? '?'}`;

/**
 * PDF als Kontoauszug lesen; null = etwas anderes (Rechnung, anderes Format) – dann gilt der normale Weg als FI-Beleg.
 * 'foto' = fotografierter oder gescannter Auszug (Sparkasse, Bank 1 Saar): Das Lesen dauert und läuft über `fotoLauf`.
 */
export async function auszugAusPdf(pdf: Buffer): Promise<Auszug | 'foto' | null> {
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return null;
  const lesen = async (seiten: number) => { try { return await pdfText(pdf, seiten); } catch (e) { if (e instanceof BusinessError) return ''; throw e; } };
  // erste Seite genügt zum Erkennen – Rechnungen werden so nicht unnötig ganz gelesen
  const erste = (await lesen(1)).replace(/\s+/g, '');
  const a = /Kontoauszug/.test(erste) ? auszugLesen(await lesen(SEITEN_MAX)) : null;
  if (a) return a;
  // ohne Textebene oder mit der Texterkennung von Paperless: Foto oder Scan
  if (erste && !/sparkasse|ontostandinE|ontoauszug.*(Bu-?Tag|ontostandvom)/i.test(erste)) return null;
  return fotoErgebnis(pruefsumme(pdf)) || await istFotoAuszug(pdf) ? 'foto' : null;
}
/** Ergebnis zum Ablegen: Text sofort, Fotos aus dem Speicher */
export async function auszuegeAusPdf(pdf: Buffer): Promise<Auszug[]> {
  const a = await auszugAusPdf(pdf);
  if (a !== 'foto') return a ? [a] : [];
  const sha = pruefsumme(pdf), da = fotoErgebnis(sha);
  if (!da) { fotoLauf(sha, pdf); throw new BusinessError('Der fotografierte Auszug muss noch einmal gelesen werden – bitte erneut hineinziehen.', 409); }
  return da;
}
export const pruefsumme = (pdf: Buffer) => createHash('sha256').update(pdf).digest('hex');

/** FI-Konten, zu denen es Auszüge gibt: mit Bankdatei und von Hand gebuchte (z. B. Sparkasse), ohne die Barkasse */
export async function auszugKonten(db: Db, v: Verein): Promise<string[]> {
  const hand = liste(v.fi_manuell_konten);
  const kasse = new Set(hand.length ? (await db`select konto from tco.fikonten where konto in ${db(hand)} and name ~* '^\\s*(bar)?kasse'`).map((r) => r.konto as string) : []);
  return [...new Set([...liste(v.fi_bankkonten), ...hand.filter((k) => !kasse.has(k))])];
}

const buchstaben = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** FI-Konto zur IBAN; ohne Verknüpfung das Konto, das wie die Bank heißt, bzw. das einzige mit Bankdatei, sonst null (wählt der Benutzer) */
export async function kontoZurIban(db: Db, v: Verein, iban: string, bank = ''): Promise<{ konto: string | null; bekannt: boolean }> {
  const [k] = await db`select konto from tco.fibankiban where iban = ${iban}`;
  if (k) return { konto: k.konto as string, bekannt: true };
  const belegt = new Set((await db`select konto from tco.fibankiban`).map((r) => r.konto as string));
  if (bank) {
    const alle = await auszugKonten(db, v), b = buchstaben(bank);
    const gleich = (alle.length ? await db`select konto, name from tco.fikonten where konto in ${db(alle)}` : []).filter((x) => !belegt.has(x.konto as string) && buchstaben(String(x.name)).includes(b));
    return { konto: gleich.length === 1 ? gleich[0].konto as string : null, bekannt: false };
  }
  const frei = liste(v.fi_bankkonten).filter((x) => !belegt.has(x));
  return { konto: frei.length === 1 ? frei[0] : null, bekannt: false };
}

/** Buchungen des Kontos im Zeitraum, die noch an keinem Auszug hängen – einzeln und als Sammelbeleg (gleicher Tag, gleiche ext. Nummer) */
export async function kandidatenLesen(db: Db, konto: string, von: string, bis: string): Promise<Kandidat[]> {
  const r = await db`
    select b.internenr, min(b.datum)::text as datum, sum(coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag,
           (array_agg(coalesce(b.text, '') order by b.posnr))[1] as text, split_part((array_agg(coalesce(b.belnr, '') order by b.posnr))[1], ',', 1) as belnr
      from tco.fibuchungen b
     where b.konto = ${konto} and b.datum between ${von} and ${bis} and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
       and not exists (select 1 from tco.bank_auszug_buchung z where z.konto = ${konto} and z.internenr = b.internenr)
     group by b.internenr order by b.internenr`;
  const einzeln = r.map((x) => ({ internenr: [x.internenr as string], datum: x.datum as string, betrag: cent(Number(x.betrag)) / 100, text: x.text as string, belnr: x.belnr as string }));
  const je = new Map<string, typeof einzeln>();
  for (const x of einzeln) if (x.belnr) je.set(`${x.datum}|${x.belnr}`, [...(je.get(`${x.datum}|${x.belnr}`) ?? []), x]);
  const sammel = [...je.values()].filter((g) => g.length > 1).map((g): Kandidat => ({
    internenr: g.flatMap((x) => x.internenr), datum: g[0].datum, betrag: g.reduce((s, x) => s + cent(x.betrag), 0) / 100, text: `Sammelbeleg mit ${g.length} Buchungen`,
  }));
  return [...einzeln.map(({ belnr: _b, ...x }) => x), ...sammel];
}

const FENSTER = 14;
export async function abgleichen(db: Db, konto: string, zeilen: AuszugZeile[]): Promise<Map<AuszugZeile, Treffer>> {
  if (!zeilen.length) return new Map();
  const tage = zeilen.flatMap((z) => [z.datum, z.wert]).sort();
  return zuordnen(zeilen, await kandidatenLesen(db, konto, addTage(tage[0], -FENSTER), addTage(tage.at(-1)!, FENSTER)));
}

/** derselbe Auszug (Datei oder Nummer) ist schon da */
export async function vorhandener(db: Db, a: Auszug, sha: string): Promise<{ id: number; doc_id: number | null; gelesen: boolean } | null> {
  const [r] = await db`select id, doc_id, gelesen_am from tco.bank_auszug
                        where iban = ${a.iban} and ((sha256 = ${sha} and nummer is null) or (jahr = ${a.jahr} and nummer = ${a.nummer})) order by (gelesen_am is not null) desc, id limit 1`;
  return r ? { id: Number(r.id), doc_id: r.doc_id == null ? null : Number(r.doc_id), gelesen: !!r.gelesen_am } : null;
}

/**
 * Auszug als Beleg an die Buchungen hängen, für die es sonst keinen gibt (`auszugIstBeleg`). Eine Darlehensrate steht auf zwei Auszügen
 * (Girokonto und Darlehen): Hat die Buchung schon einen Beleg, kommt kein zweiter dazu.
 */
async function auszugBelegt(tx: Db, docId: number, z: { gebuehr: boolean; art: string; text: string }, internenr: string[]): Promise<void> {
  for (const nr of internenr) {
    const [b] = await tx`select coalesce(string_agg(distinct text, E'\n'), '') as text, exists (select 1 from tco.fipapermap m where m.internenr = ${nr}) as beleg from tco.fibuchungen where internenr = ${nr} and posnr = 0`;
    if (z.gebuehr || (!b.beleg && auszugIstBeleg(z, b.text as string))) await belegeZuordnen(tx, nr, [docId]);
  }
}

/** Zuordnungen speichern – jede wird geprüft: Buchungen auf dem Konto, nicht storniert, noch frei, Summe = Betrag der Zeile */
export async function verknuepfen(tx: Db, auszugId: number, konto: string, wahl: { pos: number; internenr: string[] }[], wer: string): Promise<number> {
  let n = 0;
  const [a] = await tx`select doc_id from tco.bank_auszug where id = ${auszugId} for update`;
  for (const w of wahl) {
    const nrn = [...new Set(w.internenr)];
    if (!nrn.length) continue;
    const [z] = await tx`select betrag::float8 as betrag, gebuehr, art, text from tco.bank_auszug_zeile where auszug_id = ${auszugId} and pos = ${w.pos}`;
    const [b] = await tx`
      select coalesce(sum(coalesce(soll, 0) - coalesce(haben, 0)), 0)::float8 as summe, count(distinct internenr)::int as n,
             count(*) filter (where storno_zu is not null or exists (select 1 from tco.fibuchungen s where s.storno_zu = f.internenr))::int as storno
        from tco.fibuchungen f where konto = ${konto} and internenr = any(${nrn})`;
    if (!z || b.n !== nrn.length || b.storno || cent(b.summe) !== cent(z.betrag)) throw new BusinessError('Die Buchungen haben sich inzwischen geändert – bitte den Auszug noch einmal hineinziehen.', 409);
    for (const nr of nrn) {
      const r = await tx`insert into tco.bank_auszug_buchung (konto, internenr, auszug_id, pos, erstellt_von) values (${konto}, ${nr}, ${auszugId}, ${w.pos}, ${wer})
                         on conflict (konto, internenr) do nothing`;
      if (!r.count) throw new BusinessError(`Buchung ${nr} hängt schon an einem Kontoauszug – bitte neu abgleichen.`, 409);
    }
    if (a?.doc_id) await auszugBelegt(tx, Number(a.doc_id), z as unknown as AuszugZeile, nrn);
    n++;
  }
  return n;
}

export async function auszugSpeichern(tx: Db, a: Auszug, o: { id: number | null; konto: string; docId: number | null; datei: string; sha: string; wer: string; wahl: { pos: number; internenr: string[] }[] }): Promise<{ id: number; zugeordnet: number }> {
  let id = o.id;
  if (id) {
    await tx`update tco.bank_auszug set doc_id = coalesce(doc_id, ${o.docId}) where id = ${id}`;
    await tx`delete from tco.bank_auszug_zeile where auszug_id = ${id}`;
  } else {
    const [r] = await tx`insert into tco.bank_auszug (iban, jahr, nummer, von, bis, doc_id, datei, sha256, abgelegt_von)
                         values (${a.iban}, ${a.jahr}, ${a.nummer}, ${a.von}, ${a.bis}, ${o.docId}, ${o.datei}, ${o.sha}, ${o.wer}) returning id`;
    id = Number(r.id);
  }
  await tx`update tco.bank_auszug set konto = ${o.konto}, jahr = ${a.jahr}, nummer = ${a.nummer}, von = ${a.von}, bis = ${a.bis}, anfangssaldo = ${a.anfangssaldo}, endsaldo = ${a.endsaldo}, gelesen_am = now() where id = ${id}`;
  for (const z of a.zeilen) {
    await tx`insert into tco.bank_auszug_zeile (auszug_id, pos, datum, wert, betrag, art, text, blatt, seite, gebuehr, anlage, posten)
             values (${id}, ${z.pos}, ${z.datum}, ${z.wert}, ${z.betrag}, ${z.art}, ${z.text}, ${z.blatt}, ${z.seite ?? null}, ${z.gebuehr}, ${z.anlage}, ${z.posten ? tx.json(z.posten as never) : null})`;
  }
  // IBAN merken wie beim Bankimport – beim nächsten Auszug steht das Konto fest
  await tx`insert into tco.fibankiban (konto, iban) select ${o.konto}, ${a.iban}
            where not exists (select 1 from tco.fibankiban where iban = ${a.iban}) on conflict (konto) do nothing`;
  return { id, zugeordnet: await verknuepfen(tx, id, o.konto, o.wahl, o.wer) };
}

/** Dokument-ID nachtragen (Paperless war langsam) und die Buchungen belegen, für die der Auszug der Beleg ist */
export async function dokumentNachtragen(tx: Db, auszugId: number, docId: number): Promise<void> {
  await tx`update tco.bank_auszug set doc_id = ${docId} where id = ${auszugId}`;
  for (const b of await tx`select b.internenr, z.gebuehr, z.art, z.text from tco.bank_auszug_buchung b join tco.bank_auszug_zeile z on z.auszug_id = b.auszug_id and z.pos = b.pos where b.auszug_id = ${auszugId}`) {
    await auszugBelegt(tx, docId, b as unknown as AuszugZeile, [b.internenr as string]);
  }
}

/** „3“ bzw. „1-3“, wenn eine Datei mehrere Auszüge enthält */
const nummern = (l: Auszug[]) => { const n = l.map((a) => a.nummer).sort((a, b) => a - b); return n.length > 1 ? `${n[0]}-${n.at(-1)}` : n[0]; };

/** PDF nach Paperless (Dokumenttyp „Kontoauszug“); liegt dieselbe Datei dort schon, wird das vorhandene Dokument benutzt */
export async function auszugAblegen(v: Verein, l: Auszug[], konto: string, kontoName: string, pdf: Buffer, wer: string, spaeter: (docId: number) => Promise<void>): Promise<{ id: number | null; warnungen: string[]; schonDa: boolean }> {
  const a = l[0];
  const datei = `Kontoauszug_${a.iban}_${a.jahr}_${String(nummern(l)).padStart(3, '0')}.pdf`;
  const pl = paperless(v);
  const da = await pl.dokumentMitPruefsumme(createHash('md5').update(pdf).digest('hex')).catch(() => null);
  if (da) return { id: da, warnungen: await sapErledigtSetzen(v, da), schonDa: true };
  try {
    const r = await kontextAblegen(pl, K.fiKontoauszug, 'tco', {
      iban: a.iban, konto: kontoName || konto, nummer: nummern(l), jahr: a.jahr, von: a.von, bis: l.map((x) => x.bis).sort().at(-1)!, fi_belegpfad: liste(v.fi_beleg_pfad)[0] ?? '', heute: heute(), benutzer: wer,
    }, pdf, datei, { mime: 'application/pdf', benutzer: wer, ueberschreiben: sapErledigt(v), nachlauf: { fertig: async (n) => spaeter(n.id), fehler: (e) => console.error(`Kontoauszug ${auszugNr(a)}: ${(e as Error).message}`) } });
    return { id: r.id, warnungen: r.warnungen, schonDa: false };
  } catch (e) {
    const da = /duplicate[^#]*#(\d+)/i.exec((e as Error).message);
    if (da) return { id: Number(da[1]), warnungen: await sapErledigtSetzen(v, Number(da[1])), schonDa: true };
    throw e;
  }
}

/**
 * Offene Zeilen abgelegter Auszüge erneut abgleichen (z. B. nachträglich gebucht). Verknüpfungen stornierter Buchungen fallen weg,
 * damit die neue Buchung ihren Platz bekommt. Zugeordnet wird nur, was sicher ist.
 */
export async function nachziehen(tx: Db, wer: string, konto: string | null = null): Promise<number> {
  await tx`delete from tco.bank_auszug_buchung z where ${konto ? tx`z.konto = ${konto} and` : tx``}
             exists (select 1 from tco.fibuchungen s where s.storno_zu = z.internenr)`;
  let n = 0;
  for (const { z, t, konto: k } of await offeneZeilen(tx, konto)) if (t?.stand === 'sicher') n += await verknuepfen(tx, z.auszug, k, [{ pos: z.pos, internenr: t.internenr }], wer);
  return n;
}

/** Zeilen abgelegter Auszüge ohne Buchung, mit dem besten Treffer unter den noch freien Buchungen */
export async function offeneZeilen(db: Db, konto: string | null = null): Promise<{ z: AuszugZeile & { auszug: number }; konto: string; t: Treffer | null }[]> {
  const offen = await db`
    select a.id, a.konto, z.pos, z.datum::text as datum, z.wert::text as wert, z.betrag::float8 as betrag, z.art, z.text, z.blatt, z.gebuehr, z.anlage
      from tco.bank_auszug a join tco.bank_auszug_zeile z on z.auszug_id = a.id
     where a.konto is not null ${konto ? db`and a.konto = ${konto}` : db``}
       and not exists (select 1 from tco.bank_auszug_buchung b where b.auszug_id = z.auszug_id and b.pos = z.pos)
     order by a.konto, z.datum, a.id, z.pos`;
  const out: { z: AuszugZeile & { auszug: number }; konto: string; t: Treffer | null }[] = [];
  for (const k of new Set(offen.map((o) => o.konto as string))) {
    const zeilen = offen.filter((o) => o.konto === k).map((o) => ({ ...(o as unknown as AuszugZeile), posten: null, auszug: Number(o.id) }));
    const t = await abgleichen(db, k, zeilen);
    out.push(...zeilen.map((z) => ({ z, konto: k, t: t.get(z) ?? null })));
  }
  return out;
}

export interface AuszugInfo { id: number; konto: string | null; /** Bezeichnung des FI-Kontos */ kontoName: string; nummer: number | null; jahr: number | null; von: string | null; bis: string | null; endsaldo: number | null; doc_id: number | null; zeilen: number; offen: { pos: number; datum: string; betrag: number; text: string; treffer: Treffer | null }[] }
/** abgelegte Auszüge, neuester oben, mit den Zeilen ohne Buchung */
export async function auszuegeLesen(db: Db): Promise<{ auszuege: AuszugInfo[]; hinweise: string[] }> {
  const r = await db`
    select a.id, a.konto, coalesce(k.name, '') as konto_name, a.nummer, a.jahr, a.von::text as von, a.bis::text as bis, a.anfangssaldo::float8 as anfang, a.endsaldo::float8 as endsaldo, a.doc_id,
           (select count(*)::int from tco.bank_auszug_zeile z where z.auszug_id = a.id) as zeilen
      from tco.bank_auszug a left join tco.fikonten k on k.konto = a.konto order by a.bis desc nulls last, a.id desc limit 240`;
  const offen = await offeneZeilen(db);
  return {
    auszuege: r.map((x) => ({
      id: Number(x.id), konto: x.konto ?? null, kontoName: x.konto_name, nummer: x.nummer ?? null, jahr: x.jahr ?? null, von: x.von ?? null, bis: x.bis ?? null, endsaldo: x.endsaldo ?? null,
      doc_id: x.doc_id == null ? null : Number(x.doc_id), zeilen: x.zeilen,
      offen: offen.filter((o) => o.z.auszug === Number(x.id)).map(({ z, t }) => ({ pos: z.pos, datum: z.datum, betrag: z.betrag, text: z.text || z.art, treffer: t })),
    })),
    hinweise: luecken(r.filter((x) => x.konto && x.anfang !== null).map((x) => ({ konto: x.konto as string, nummer: Number(x.nummer), jahr: Number(x.jahr), von: x.von as string, bis: x.bis as string, anfangssaldo: Number(x.anfang), endsaldo: Number(x.endsaldo) }))),
  };
}

/** fehlende Auszüge: Nummern je Jahr und Kontostände, die nicht aneinander anschließen */
export function luecken(l: { konto: string; nummer: number; jahr: number; von: string; bis: string; anfangssaldo: number; endsaldo: number }[]): string[] {
  const out: string[] = [];
  for (const konto of [...new Set(l.map((x) => x.konto))]) {
    const s = l.filter((x) => x.konto === konto).sort((a, b) => a.jahr - b.jahr || a.nummer - b.nummer);
    for (const jahr of [...new Set(s.map((x) => x.jahr))]) {
      const da = new Set(s.filter((x) => x.jahr === jahr).map((x) => x.nummer));
      const fehlt = Array.from({ length: Math.max(...da) }, (_, i) => i + 1).filter((n) => !da.has(n));
      if (fehlt.length) out.push(`Konto ${konto}: Auszug ${fehlt.join(', ')}/${jahr} ${fehlt.length === 1 ? 'fehlt' : 'fehlen'} noch.`);
    }
    for (const [i, x] of s.entries()) {
      const vor = s[i - 1];
      if (vor && vor.jahr === x.jahr && vor.nummer === x.nummer - 1 && cent(vor.endsaldo) !== cent(x.anfangssaldo)) out.push(`Konto ${konto}: Auszug ${auszugNr(x)} beginnt nicht mit dem Endsaldo von ${auszugNr(vor)} (${dat(vor.bis)}).`);
    }
  }
  return out;
}

export interface BuchungAuszug { id: number; konto: string; nummer: number | null; jahr: number | null; blatt: number; /** Seite im PDF */ seite: number; doc_id: number | null; datum: string; anlage: number | null; posten: Posten[] | null }
/** Auszüge, auf denen diese Buchung steht */
export async function auszuegeZurBuchung(db: Db, internenr: string): Promise<BuchungAuszug[]> {
  return (await db`
    select a.id, b.konto, a.nummer, a.jahr, z.blatt, coalesce(z.seite, z.blatt) as seite, a.doc_id, z.datum::text as datum, z.anlage, z.posten
      from tco.bank_auszug_buchung b join tco.bank_auszug_zeile z on z.auszug_id = b.auszug_id and z.pos = b.pos join tco.bank_auszug a on a.id = b.auszug_id
     where b.internenr = ${internenr} order by b.konto`).map((r) => ({ ...(r as unknown as BuchungAuszug), id: Number(r.id), doc_id: r.doc_id == null ? null : Number(r.doc_id) }));
}
