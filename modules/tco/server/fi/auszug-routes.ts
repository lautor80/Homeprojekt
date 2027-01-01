import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { bankSchutz } from '../bankdaten.js';
import { DB, paperless, plAktiv, vereinLesen, type Verein } from '../verein.js';
import { dateiPruefen, dekodieren } from '../upload/logik.js';
import { abgleichen, auszuegeAusPdf, auszuegeLesen, auszugAblegen, auszugAusPdf, auszugKonten, auszugNr, auszugSpeichern, dokumentNachtragen, kontoZurIban, nachziehen, pruefsumme, verknuepfen, vorhandener } from './auszug.js';
import { fotoLauf, fotoStand } from './auszug-scan.js';
import { fiDokumentPruefen } from '../dokumentfreigabe.js';
import { auszugIstBeleg, type Auszug, type AuszugZeile, type Treffer } from './auszug-lesen.js';
import { offeneBelege, sapErledigtSetzen, type OffenerBeleg } from './belege.js';
import { importAntwort, P_FI, sapNachziehen } from './routes.js';
import { auszugUmsaetze, offenJeKonto } from './auszug-buchen.js';
import { bankAbgleich } from './bank.js';

/** Kontoauszüge in den FI-Belegen (docs/tco/kontoauszuege.md): prüfen, ablegen, Übersicht, erneut abgleichen */
const nr = z.string().regex(/^\d{1,10}$/, 'Interne Belegnummer');
/** hochgeladene Datei oder ein Dokument, das schon in Paperless liegt */
const datei = z.object({ datei: z.string().min(1).max(200), inhalt: z.string().min(1, 'Die Datei ist leer.').optional(), dok: z.number().int().positive().max(999999).optional() })
  .refine((d) => !!d.inhalt !== !!d.dok, 'Bitte eine Datei oder ein Dokument aus Paperless angeben');
const wer = (req: { user?: { displayName?: string; username?: string } | null }) => req.user?.displayName || req.user?.username || 'unbekannt';
const name = (s: string) => s.split(/[\\/]/).pop()!.trim();

async function inhaltLesen(v: Verein, d: z.infer<typeof datei>): Promise<Buffer> {
  if (d.dok) {
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    await fiDokumentPruefen(DB, v, d.dok);
    return (await paperless(v).download(d.dok, true)).data;
  }
  const { daten } = dekodieren(name(d.datei), d.inhalt!);
  dateiPruefen(name(d.datei), daten.length);
  return daten;
}

export async function fiAuszugRoutes(app: FastifyInstance) {
  /** Dateien lesen und abgleichen, ohne etwas zu speichern; mehrere Auszüge zusammen, damit jede Buchung nur einmal vergeben wird */
  app.post('/fi/auszuege/pruefen', { preHandler: requireAuth(P_FI.buchen), bodyLimit: 60 * 1024 * 1024 }, async (req) => {
    const b = z.object({ dateien: z.array(datei).min(1).max(24, 'Höchstens 24 Auszüge auf einmal'), konto: z.string().max(10).nullish() }).parse(req.body);
    const v = await vereinLesen();
    const sb = bankSchutz(req);
    const gelesen: { datei: string; a: Auszug | null; sha: string; meldung?: string }[] = [];
    const laeufe: string[] = [];
    for (const d of b.dateien) {
      const daten = await inhaltLesen(v, d);
      const sha = pruefsumme(daten), a = await auszugAusPdf(daten);
      if (a !== 'foto') { gelesen.push({ datei: d.datei, a, sha }); continue; }
      const l = fotoLauf(sha, daten);
      if (!l.fertig) laeufe.push(sha);
      else if (!l.auszuege.length) gelesen.push({ datei: d.datei, a: null, sha, meldung: l.fehler ?? 'Das Foto ist nicht lesbar. Bitte gerade und vollständig neu fotografieren.' });
      else gelesen.push(...l.auszuege.map((x) => ({ datei: d.datei, a: x, sha })));
    }
    // Fotos brauchen länger als eine Anfrage: Die Oberfläche fragt den Stand ab und prüft danach noch einmal
    if (laeufe.length) return { laeuft: laeufe, auszuege: [], konten: [], paperless: true };
    const konten = await auszugKonten(DB, v);
    const out: Record<string, unknown>[] = [];
    const gut: { i: number; konto: string; a: Auszug }[] = [];
    const doppelt = new Set<string>();
    for (const [i, g] of gelesen.entries()) {
      if (!g.a) { out.push({ datei: g.datei, erkannt: false, meldung: g.meldung ?? null }); continue; }
      const k = await kontoZurIban(DB, v, g.a.iban, g.a.bank);
      const konto = k.bekannt ? k.konto : b.konto || k.konto;
      if (konto && !konten.includes(konto)) throw new BusinessError(`Für Konto ${konto} sind keine Kontoauszüge vorgesehen (TC Oberthal → Stammdaten, Bankkonten).`);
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
      out[g.i].zeilen = g.a.zeilen.map((z) => ({ pos: z.pos, datum: z.datum, betrag: z.betrag, text: sb.freitext(z.text || z.art), blatt: z.blatt, alsBeleg: auszugIstBeleg(z, treffer.get(z)?.text), treffer: treffer.get(z) ?? null }));
    }
    return { auszuege: out, konten, paperless: plAktiv(v) };
  });

  /** Stand beim Lesen fotografierter Auszüge */
  app.get('/fi/auszuege/lesen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { laeuft } = z.object({ laeuft: z.string().regex(/^[0-9a-f]{64}(,[0-9a-f]{64}){0,23}$/) }).parse(req.query);
    return fotoStand(laeuft.split(','));
  });

  /** geprüfte Auszüge einer Datei ablegen: PDF einmal nach Paperless, Zeilen speichern, genau die angezeigten Zuordnungen setzen */
  app.post('/fi/auszuege/ablegen', { preHandler: requireAuth(P_FI.buchen), bodyLimit: 60 * 1024 * 1024 }, async (req) => {
    const zuordnung = z.array(z.object({ pos: z.number().int().positive(), internenr: z.array(nr).min(1).max(1000) })).max(2000);
    const b = datei.and(z.object({ konto: z.string().min(1).max(10), auszuege: z.array(z.object({ jahr: z.number().int(), nummer: z.number().int(), zuordnung })).min(1).max(60) })).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    if (!(await auszugKonten(DB, v)).includes(b.konto)) throw new BusinessError(`Für Konto ${b.konto} sind keine Kontoauszüge vorgesehen (TC Oberthal → Stammdaten, Bankkonten).`);
    const daten = await inhaltLesen(v, b);
    const alle = await auszuegeAusPdf(daten);
    if (!alle.length) throw new BusinessError('Die Datei wurde nicht als Kontoauszug erkannt.');
    const sha = pruefsumme(daten);
    const wahl: { a: Auszug; da: Awaited<ReturnType<typeof vorhandener>>; zuordnung: z.infer<typeof zuordnung> }[] = [];
    for (const w of b.auszuege) {
      const a = alle.find((x) => x.jahr === w.jahr && x.nummer === w.nummer);
      if (!a) throw new BusinessError(`Auszug ${auszugNr(w)} steht nicht in dieser Datei.`);
      if (a.fehler) throw new BusinessError(`Auszug ${auszugNr(a)}: ${a.fehler}`);
      const k = await kontoZurIban(DB, v, a.iban);
      if (k.bekannt && k.konto !== b.konto) throw new BusinessError(`Der Auszug gehört zu Konto ${k.konto}, nicht zu Konto ${b.konto}.`);
      const da = await vorhandener(DB, a, sha);
      if (da?.gelesen) throw new BusinessError(`Auszug ${auszugNr(a)} ist schon abgelegt.`, 409);
      wahl.push({ a, da, zuordnung: w.zuordnung });
    }
    if (new Set(wahl.map((w) => w.a.iban)).size > 1) throw new BusinessError('Die Auszüge gehören zu verschiedenen Bankkonten – bitte einzeln ablegen.');
    const [kn] = await DB`select name from tco.fikonten where konto = ${b.konto}`;
    // die Dokumentnummer kann vor oder nach dem Speichern kommen
    let ids: number[] = [], spaet: number | null = null;
    const vorhanden = b.dok ?? wahl.find((w) => w.da?.doc_id)?.da?.doc_id;
    const pl = vorhanden ? { id: vorhanden, warnungen: b.dok ? await sapErledigtSetzen(v, b.dok) : [], schonDa: true }
      : await auszugAblegen(v, wahl.map((w) => w.a), b.konto, (kn?.name as string) ?? '', daten, wer(req), async (dok) => { if (ids.length) for (const id of ids) await dokumentNachtragen(DB, id, dok); else spaet = dok; });
    const r = await change(req, async (tx) => {
      const out: { id: number; zugeordnet: number }[] = [];
      for (const w of wahl) out.push(await auszugSpeichern(tx, w.a, { id: w.da?.id ?? null, konto: b.konto, docId: pl.id, datei: name(b.datei), sha, wer: wer(req), wahl: w.zuordnung }));
      return out;
    }, { action: 'FI_AUSZUG' });
    ids = r.map((x) => x.id);
    if (spaet) for (const id of ids) await dokumentNachtragen(DB, id, spaet);
    return {
      ids, dok: pl.id, zugeordnet: r.reduce((s, x) => s + x.zugeordnet, 0), zeilen: wahl.reduce((s, w) => s + w.a.zeilen.length, 0), warnungen: pl.warnungen,
      text: wahl.map((w, i) => `Auszug ${auszugNr(w.a)}: ${r[i].zugeordnet} von ${w.a.zeilen.length} Zeilen zugeordnet`).join('\n') + (pl.id ? '' : '\nPaperless verarbeitet die Datei noch'),
    };
  });

  app.get('/fi/auszuege', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const sb = bankSchutz(req);
    const r = await auszuegeLesen(DB);
    return { ...r, auszuege: r.auszuege.map((a) => ({ ...a, offen: a.offen.map((o) => ({ ...o, text: sb.freitext(o.text) })) })) };
  });

  /** je Konto die Zahl der Zeilen, die noch zu buchen sind */
  app.get('/fi/auszuege/offen', { preHandler: requireAuth(P_FI.display) }, async () => ({ konten: await offenJeKonto(DB) }));

  /** offene Zeilen in den Bankimport übernehmen – Ergebnis wie POST /fi/bank/lesen, ohne Automatik: gebucht wird nur auf Klick */
  app.post('/fi/bank/auszug', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { konto } = z.object({ konto: z.string().min(1).max(10) }).parse(req.body);
    const v = await vereinLesen();
    if (!(await auszugKonten(DB, v)).includes(konto)) throw new BusinessError(`Für Konto ${konto} sind keine Kontoauszüge vorgesehen (TC Oberthal → Stammdaten, Bankkonten).`);
    const d = await auszugUmsaetze(DB, konto);
    if (!d) return { leer: true };
    let offen: OffenerBeleg[] = [];
    const hinweise: string[] = [];
    if (plAktiv(v)) {
      try { offen = await sapNachziehen(v, await offeneBelege(v)); } catch (e) { hinweise.push(`Belegvorschlag ohne Paperless: ${(e as Error).message}`); }
    }
    return importAntwort(req, await bankAbgleich(DB, konto, d, offen), hinweise);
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
