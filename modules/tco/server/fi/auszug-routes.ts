import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { bankSchutz } from '../bankdaten.js';
import { DB, liste, plAktiv, vereinLesen } from '../verein.js';
import { dateiPruefen, dekodieren } from '../upload/logik.js';
import { abgleichen, auszuegeLesen, auszugAblegen, auszugAusPdf, auszugNr, auszugSpeichern, dokumentNachtragen, kontoZurIban, nachziehen, pruefsumme, verknuepfen, vorhandener } from './auszug.js';
import type { Auszug, AuszugZeile, Treffer } from './auszug-lesen.js';
import { P_FI } from './routes.js';

/** Kontoauszüge in den FI-Belegen (docs/tco/kontoauszuege.md): prüfen, ablegen, Übersicht, erneut abgleichen */
const nr = z.string().regex(/^\d{1,10}$/, 'Interne Belegnummer');
const datei = z.object({ datei: z.string().min(1).max(200), inhalt: z.string().min(1, 'Die Datei ist leer.') });
const wer = (req: { user?: { displayName?: string; username?: string } | null }) => req.user?.displayName || req.user?.username || 'unbekannt';
const name = (s: string) => s.split(/[\\/]/).pop()!.trim();

export async function fiAuszugRoutes(app: FastifyInstance) {
  /** Dateien lesen und abgleichen, ohne etwas zu speichern; mehrere Auszüge zusammen, damit jede Buchung nur einmal vergeben wird */
  app.post('/fi/auszuege/pruefen', { preHandler: requireAuth(P_FI.buchen), bodyLimit: 60 * 1024 * 1024 }, async (req) => {
    const b = z.object({ dateien: z.array(datei).min(1).max(24, 'Höchstens 24 Auszüge auf einmal'), konto: z.string().max(10).nullish() }).parse(req.body);
    const v = await vereinLesen();
    const sb = bankSchutz(req);
    const gelesen: { datei: string; a: Auszug | null; sha: string }[] = [];
    for (const d of b.dateien) {
      const { daten } = dekodieren(name(d.datei), d.inhalt);
      dateiPruefen(name(d.datei), daten.length);
      gelesen.push({ datei: d.datei, a: await auszugAusPdf(daten), sha: pruefsumme(daten) });
    }
    const out: Record<string, unknown>[] = [];
    const gut: { i: number; konto: string; a: Auszug }[] = [];
    const doppelt = new Set<string>();
    for (const [i, g] of gelesen.entries()) {
      if (!g.a) { out.push({ datei: g.datei, erkannt: false }); continue; }
      const k = await kontoZurIban(DB, v, g.a.iban);
      const konto = k.bekannt ? k.konto : b.konto || k.konto;
      if (konto && !liste(v.fi_bankkonten).includes(konto)) throw new BusinessError(`Konto ${konto} ist nicht als Konto mit Bankdatei hinterlegt.`);
      const da = await vorhandener(DB, g.a, g.sha);
      const key = `${g.a.iban}|${g.a.jahr}|${g.a.nummer}`;
      const schon = !!da?.gelesen || doppelt.has(key);
      doppelt.add(key);
      out.push({ datei: g.datei, erkannt: true, nummer: g.a.nummer, jahr: g.a.jahr, iban: sb.klar ? g.a.iban : sb.iban(g.a.iban), konto, kontoBekannt: k.bekannt, von: g.a.von, bis: g.a.bis, endsaldo: g.a.endsaldo, fehler: g.a.fehler, vorhanden: schon, zeilen: [] });
      if (konto && !g.a.fehler && !schon) gut.push({ i, konto, a: g.a });
    }
    const treffer = new Map<AuszugZeile, Treffer>();
    for (const konto of new Set(gut.map((g) => g.konto))) {
      for (const [z, t] of await abgleichen(DB, konto, gut.filter((g) => g.konto === konto).flatMap((g) => g.a.zeilen))) treffer.set(z, t);
    }
    for (const g of gut) {
      out[g.i].zeilen = g.a.zeilen.map((z) => ({ pos: z.pos, datum: z.datum, betrag: z.betrag, text: sb.freitext(z.text || z.art), blatt: z.blatt, gebuehr: z.gebuehr, treffer: treffer.get(z) ?? null }));
    }
    return { auszuege: out, konten: liste(v.fi_bankkonten), paperless: plAktiv(v) };
  });

  /** einen geprüften Auszug ablegen: PDF nach Paperless, Zeilen speichern, genau die angezeigten Zuordnungen setzen */
  app.post('/fi/auszuege/ablegen', { preHandler: requireAuth(P_FI.buchen), bodyLimit: 60 * 1024 * 1024 }, async (req) => {
    const b = datei.extend({ konto: z.string().min(1).max(10), zuordnung: z.array(z.object({ pos: z.number().int().positive(), internenr: z.array(nr).min(1).max(1000) })).max(2000) }).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    if (!liste(v.fi_bankkonten).includes(b.konto)) throw new BusinessError(`Konto ${b.konto} ist nicht als Konto mit Bankdatei hinterlegt.`);
    const { daten } = dekodieren(name(b.datei), b.inhalt);
    dateiPruefen(name(b.datei), daten.length);
    const a = await auszugAusPdf(daten);
    if (!a) throw new BusinessError('Die Datei wurde nicht als Kontoauszug erkannt.');
    if (a.fehler) throw new BusinessError(`Auszug ${auszugNr(a)}: ${a.fehler}`);
    const k = await kontoZurIban(DB, v, a.iban);
    if (k.bekannt && k.konto !== b.konto) throw new BusinessError(`Der Auszug gehört zu Konto ${k.konto}, nicht zu Konto ${b.konto}.`);
    const sha = pruefsumme(daten);
    const da = await vorhandener(DB, a, sha);
    if (da?.gelesen) throw new BusinessError(`Auszug ${auszugNr(a)} ist schon abgelegt.`, 409);
    const [kn] = await DB`select name from tco.fikonten where konto = ${b.konto}`;
    // die Dokumentnummer kann vor oder nach dem Speichern kommen
    let id: number | null = null, spaet: number | null = null;
    const pl = da?.doc_id ? { id: da.doc_id, warnungen: [], schonDa: true }
      : await auszugAblegen(v, a, b.konto, (kn?.name as string) ?? '', daten, wer(req), async (dok) => { if (id) await dokumentNachtragen(DB, id, dok); else spaet = dok; });
    const r = await change(req, (tx) => auszugSpeichern(tx, a, { id: da?.id ?? null, konto: b.konto, docId: pl.id, datei: name(b.datei), sha, wer: wer(req), wahl: b.zuordnung }), { action: 'FI_AUSZUG' });
    id = r.id;
    if (spaet) await dokumentNachtragen(DB, id, spaet);
    return { id: r.id, dok: pl.id, zugeordnet: r.zugeordnet, zeilen: a.zeilen.length, warnungen: pl.warnungen, text: `Auszug ${auszugNr(a)}: ${r.zugeordnet} von ${a.zeilen.length} Zeilen zugeordnet${pl.id ? '' : ', Paperless verarbeitet die Datei noch'}` };
  });

  app.get('/fi/auszuege', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const sb = bankSchutz(req);
    const r = await auszuegeLesen(DB);
    return { ...r, auszuege: r.auszuege.map((a) => ({ ...a, offen: a.offen.map((o) => ({ ...o, text: sb.freitext(o.text) })) })) };
  });

  /** Zeile eines abgelegten Auszugs von Hand bestätigen („Passt“) */
  app.post('/fi/auszuege/:id/zuordnen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ pos: z.number().int().positive(), internenr: z.array(nr).min(1).max(1000) }).parse(req.body);
    const [a] = await DB`select konto from tco.bank_auszug where id = ${id}`;
    if (!a?.konto) throw new BusinessError('Den Auszug gibt es nicht (mehr).', 404);
    await change(req, (tx) => verknuepfen(tx, id, a.konto as string, [b], wer(req)), { action: 'FI_AUSZUG' });
    return { text: 'Zeile zugeordnet' };
  });

  app.post('/fi/auszuege/nachziehen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const n = await change(req, (tx) => nachziehen(tx, wer(req)), { action: 'FI_AUSZUG' });
    return { anzahl: n, text: n ? `${n} weitere ${n === 1 ? 'Zeile' : 'Zeilen'} zugeordnet` : 'Keine weitere sichere Zuordnung gefunden' };
  });
}
