import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, type Db } from '../verein.js';
import { condense, heute } from '../format.js';
import { kontenLesen } from './daten.js';
import { cfgLesen as ozLesen, cfgSichern as ozSichern } from '../zahlung/logik.js';
import { einstellungLesen as gsLesen, einstellungSichern as gsSichern } from '../gutschein/logik.js';
import { lsKonfigLesen, lsKonfigSpeichern } from '../halle/lastschrift.js';
import { ERLOES_STANDARD } from '../halle/daten.js';
import { KF_VORGABE, kfKonto, kfSichern, kontoPruefen, type KfSchluessel } from './kontenfindung-werte.js';

/**
 * Kontenfindung (Einstellungen → Kontenfindung): welcher Vorgang welches FI-Konto bebucht – als eine Pflegestelle (20.12.2026).
 * Jede Zeile liest und schreibt die Einstellung, in der ihr Konto steht (Verzehr, Gutscheine, Online-Zahlung …), ohne Kopie;
 * Konten ohne eigene Einstellung stehen in tco.fi_kontenfindung (kontenfindung-werte.ts). Lesen darf man eine Zeile mit einem
 * ihrer Leserechte, ändern mit einem ihrer Pflegerechte – wie im Fachkapitel. Leserechte sind Rechte der Verwaltung, nie die bloße
 * Ansicht einer App (Gutscheine: Pflegerecht – „Gutscheine ansehen“ hatten auch Mitgliederrollen, 20.12.2026). Listen (Bankkonten) und Konten am Produkt
 * (Zehnerkarte, Pfand, Hallenprodukte) bleiben an ihrer Stelle; die Zeile zeigt sie und führt dorthin.
 */
export interface KfZeile {
  id: string; gruppe: string; vorgang: string; konto: string; hinweis: string | null;
  /** Kapitel bzw. App, in der die Angabe sonst gepflegt wird (Link in der Oberfläche) */
  wo: string; ziel: string;
  pflicht: boolean; aenderbar: boolean;
}

interface Eintrag {
  id: string; gruppe: string; vorgang: string; wo: string; ziel: string; pflicht: boolean; hinweis?: string;
  lesen: string[]; pflegen: string[];
  wert: (db: Db) => Promise<string | null>;
  /** fehlt: nur Anzeige (Liste oder Konto am Produkt) */
  sichern?: (tx: Db, konto: string | null, wer: string) => Promise<void>;
}

const R = {
  stamm: 'tco.stammdaten:edit', fiBuchen: 'tco.fi:buchen', soll: 'tco.soll:glaeubiger', chDisplay: 'tco.clubhaus:display', chEdit: 'tco.clubhaus:edit',
  vzDisplay: 'tco.verzehr:display', vzAdmin: 'tco.verzehr:admin', schl: 'tco.schluessel:admin', gsEdit: 'tco.gutschein:edit',
  oz: 'tco.onlinezahlung:admin', ls: 'tco.halle:lastschrift',
};

type VereinFeld = 'fi_bankkonten' | 'fi_manuell_konten' | 'ch_konto_einnahmen' | 'ch_konto_ware';
const vereinFeld = async (db: Db, f: VereinFeld): Promise<string | null> => {
  const [v] = await db`select ${db(f)} as w from tco.verein where id = 1`;
  return (v?.w as string | null) || null;
};
const zeileDa = (n: number, was: string) => { if (!n) throw new BusinessError(`${was} ist noch nicht eingerichtet – bitte zuerst das Fachkapitel einmal speichern.`); };

const eigen = (s: KfSchluessel, e: Omit<Eintrag, 'wert' | 'sichern' | 'pflicht' | 'id'> & { pflicht?: boolean }): Eintrag => ({
  id: s, pflicht: e.pflicht ?? KF_VORGABE[s] !== null, ...e,
  wert: (db) => kfKonto(db, s),
  sichern: async (tx, konto, wer) => kfSichern(tx, s, konto, wer),
});

const EINTRAEGE: Eintrag[] = [
  // ---- Finanzen
  {
    id: 'FI_BANK', gruppe: 'Finanzen', vorgang: 'Bankimport (Konten mit Bankdatei)', wo: 'Finanzen', ziel: 'finanzen', pflicht: false,
    hinweis: 'Liste mehrerer Konten – im Kapitel Finanzen pflegen.', lesen: [R.stamm], pflegen: [],
    wert: async (db) => vereinFeld(db, 'fi_bankkonten'),
  },
  {
    id: 'FI_MANUELL', gruppe: 'Finanzen', vorgang: 'Kasse und Konten ohne Bankdatei (manuelle Buchung)', wo: 'Finanzen', ziel: 'finanzen', pflicht: false,
    hinweis: 'Liste mehrerer Konten – im Kapitel Finanzen pflegen.', lesen: [R.stamm], pflegen: [],
    wert: async (db) => vereinFeld(db, 'fi_manuell_konten'),
  },
  {
    id: 'LS_BANK', gruppe: 'Finanzen', vorgang: 'Lastschrift: Bankkonto', wo: 'Beitragseinzug', ziel: 'beitrag', pflicht: true, lesen: [R.soll], pflegen: [R.soll],
    wert: async (db) => { const [c] = await db`select bankkonto from tco.soll_cfg where cfgid = 'TCO'`; return c?.bankkonto ?? '1200'; },
    sichern: async (tx, k) => { zeileDa((await tx`update tco.soll_cfg set bankkonto = ${k} where cfgid = 'TCO'`).count, 'Der Beitragseinzug'); },
  },
  {
    id: 'LS_RUECK', gruppe: 'Finanzen', vorgang: 'Hallen-Lastschrift: Bankgebühr bei Rücklastschrift', wo: 'Hallen-Lastschrift', ziel: 'lastschrift', pflicht: true,
    lesen: [R.ls], pflegen: [R.ls],
    wert: async (db) => (await lsKonfigLesen(db)).gebuehr_konto,
    sichern: async (tx, k, wer) => lsKonfigSpeichern(tx, { ...(await lsKonfigLesen(tx)), gebuehr_konto: k as string }, wer),
  },
  // ---- Online-Zahlung und SumUp
  {
    id: 'OZ_SUMUP', gruppe: 'Online-Zahlung und SumUp', vorgang: 'Online-Zahlung SumUp: Verrechnungskonto', wo: 'Online-Zahlung', ziel: 'online', pflicht: false,
    lesen: [R.oz], pflegen: [R.oz],
    wert: async (db) => (await ozLesen(db)).konto_sumup,
    sichern: async (tx, k) => ozSichern(tx, { ...(await ozLesen(tx)), konto_sumup: k }),
  },
  {
    id: 'OZ_PAYPAL', gruppe: 'Online-Zahlung und SumUp', vorgang: 'Online-Zahlung PayPal: Verrechnungskonto', wo: 'Online-Zahlung', ziel: 'online', pflicht: false,
    lesen: [R.oz], pflegen: [R.oz],
    wert: async (db) => (await ozLesen(db)).konto_paypal,
    sichern: async (tx, k) => ozSichern(tx, { ...(await ozLesen(tx)), konto_paypal: k }),
  },
  eigen('THEKE_KARTE', {
    gruppe: 'Online-Zahlung und SumUp', vorgang: 'SumUp: Kartenzahlungen der Theke (Erlös)', wo: 'Kontenfindung', ziel: '',
    hinweis: 'Jede Kartenzahlung wird am Zahltag Verrechnungskonto an dieses Konto gebucht.', lesen: [R.oz, R.stamm, R.fiBuchen], pflegen: [R.oz, R.stamm],
  }),
  eigen('SUMUP_GEBUEHR', {
    gruppe: 'Online-Zahlung und SumUp', vorgang: 'SumUp-Auszahlung: Gebühren', wo: 'Kontenfindung', ziel: '',
    hinweis: 'Gebühren aus der Payouts-API, als Abzug in der Sammelgutschrift.', lesen: [R.oz, R.stamm, R.fiBuchen], pflegen: [R.oz, R.stamm],
  }),
  // ---- Halle und Platz
  {
    id: 'PLATZ_ERLOES', gruppe: 'Halle und Platz', vorgang: 'Hallenrechnung: Erlöskonto ohne Angabe am Produkt', wo: 'Produkte und Preise', ziel: 'produkte', pflicht: true,
    hinweis: 'Fest 8003. Ein abweichendes Konto steht am Hallenprodukt.', lesen: [R.stamm, R.fiBuchen, R.oz], pflegen: [],
    wert: async () => ERLOES_STANDARD,
  },
  {
    id: 'SCHL_KASSE', gruppe: 'Halle und Platz', vorgang: 'Hallenschlüssel: Kasse', wo: 'Hallenschlüssel', ziel: 'schluessel', pflicht: true, lesen: [R.schl], pflegen: [R.schl],
    wert: async (db) => { const [c] = await db`select kassenkonto from tco.schluessel_cfg where id = 1`; return c?.kassenkonto ?? '1000'; },
    sichern: async (tx, k) => { zeileDa((await tx`update tco.schluessel_cfg set kassenkonto = ${k} where id = 1`).count, 'Der Hallenschlüssel'); },
  },
  // ---- Clubhaus und Theke
  {
    id: 'VZ_ERLOES', gruppe: 'Clubhaus und Theke', vorgang: 'Verzehr: Erlös', wo: 'Verzehr', ziel: 'verzehr', pflicht: false, lesen: [R.vzDisplay], pflegen: [R.vzAdmin],
    wert: async (db) => { const [c] = await db`select erloeskonto from tco.vz_cfg where id = 1`; return c?.erloeskonto || null; },
    sichern: async (tx, k) => { zeileDa((await tx`update tco.vz_cfg set erloeskonto = ${k ?? ''} where id = 1`).count, 'Der Verzehr'); },
  },
  {
    id: 'VZ_FORDERUNG', gruppe: 'Clubhaus und Theke', vorgang: 'Verzehr: Forderung', wo: 'Verzehr', ziel: 'verzehr', pflicht: false, lesen: [R.vzDisplay], pflegen: [R.vzAdmin],
    wert: async (db) => { const [c] = await db`select forderungskonto from tco.vz_cfg where id = 1`; return c?.forderungskonto || null; },
    sichern: async (tx, k) => { zeileDa((await tx`update tco.vz_cfg set forderungskonto = ${k ?? ''} where id = 1`).count, 'Der Verzehr'); },
  },
  {
    id: 'CH_EINNAHMEN', gruppe: 'Clubhaus und Theke', vorgang: 'Clubhaus: Einzahlungen', wo: 'Clubhaus', ziel: 'clubhaus', pflicht: true, lesen: [R.chDisplay], pflegen: [R.chEdit],
    wert: async (db) => vereinFeld(db, 'ch_konto_einnahmen'),
    sichern: async (tx, k) => { await tx`update tco.verein set ch_konto_einnahmen = ${k}, updated_at = now() where id = 1`; },
  },
  {
    id: 'CH_WARE', gruppe: 'Clubhaus und Theke', vorgang: 'Clubhaus: Getränke-Wareneingang', wo: 'Clubhaus', ziel: 'clubhaus', pflicht: true, lesen: [R.chDisplay], pflegen: [R.chEdit],
    wert: async (db) => vereinFeld(db, 'ch_konto_ware'),
    sichern: async (tx, k) => { await tx`update tco.verein set ch_konto_ware = ${k}, updated_at = now() where id = 1`; },
  },
  // ---- Gutscheine und Veranstaltungen
  {
    id: 'GS_ERLOES', gruppe: 'Gutscheine und Veranstaltungen', vorgang: 'Gutscheine: Verkauf und Einlösung', wo: 'Gutscheine', ziel: 'gutscheine', pflicht: true,
    lesen: [R.gsEdit], pflegen: [R.gsEdit],
    wert: async (db) => (await gsLesen(db)).konto,
    sichern: async (tx, k) => gsSichern(tx, k as string),
  },
  {
    id: 'GS_ZEHNER', gruppe: 'Gutscheine und Veranstaltungen', vorgang: 'Zehnerkarte: Verkauf und Einlösung', wo: 'Produkte und Preise', ziel: 'produkte', pflicht: false,
    hinweis: 'Steht am Produkt der Zehnerkarte.', lesen: [R.gsEdit], pflegen: [],
    wert: async (db) => (await gsLesen(db)).zehnerkarte.konto,
  },
  eigen('TEILNAHME', {
    gruppe: 'Gutscheine und Veranstaltungen', vorgang: 'Teilnahmegebühren: Standardkonto', wo: 'Kontenfindung', ziel: '',
    hinweis: 'Gilt, wenn die Veranstaltung kein eigenes Erlöskonto hat.', lesen: [R.stamm, R.fiBuchen, R.oz], pflegen: [R.stamm, R.oz],
  }),
];

const darf = (req: FastifyRequest, rechte: string[]) => rechte.some((r) => can(req, r));

export async function kontenfindungLesen(db: Db, darfR: (rechte: string[]) => boolean): Promise<KfZeile[]> {
  const out: KfZeile[] = [];
  for (const e of EINTRAEGE) {
    if (!darfR(e.lesen)) continue;
    const konto = condense((await e.wert(db)) ?? '');
    out.push({
      id: e.id, gruppe: e.gruppe, vorgang: e.vorgang, konto, hinweis: e.hinweis ?? null, wo: e.wo, ziel: e.ziel, pflicht: e.pflicht,
      aenderbar: !!e.sichern && darfR(e.pflegen),
    });
  }
  return out;
}

export async function kontenfindungSichern(tx: Db, id: string, konto: string | null, wer: string, darfR: (rechte: string[]) => boolean): Promise<string> {
  const e = EINTRAEGE.find((x) => x.id === id);
  if (!e) throw new BusinessError('Diese Zeile der Kontenfindung gibt es nicht.', 404);
  if (!e.sichern) throw new BusinessError(`${e.vorgang}: wird in „${e.wo}“ gepflegt.`);
  if (!darfR(e.pflegen)) throw new BusinessError(`Keine Berechtigung, „${e.vorgang}“ zu ändern.`, 403);
  const k = await kontoPruefen(tx, konto, e.vorgang, e.pflicht);
  await e.sichern(tx, k, wer);
  return k ? `${e.vorgang}: Konto ${k} gesichert.` : `${e.vorgang}: kein Konto mehr hinterlegt.`;
}

export async function kontenfindungRoutes(app: FastifyInstance) {
  const angemeldet = { preHandler: requireAuth() };
  // Kontenstamm zur Auswahl nur, wenn man mindestens eine Zeile ändern darf
  const antwort = async (req: FastifyRequest) => {
    const zeilen = await kontenfindungLesen(DB, (r) => darf(req, r));
    return { zeilen, konten: zeilen.some((z) => z.aenderbar) ? await kontenLesen(DB, Number(heute().slice(0, 4))) : [] };
  };
  app.get('/fi/kontenfindung', angemeldet, async (req) => antwort(req));
  app.put('/fi/kontenfindung/:id', angemeldet, async (req) => {
    const { id } = z.object({ id: z.string().max(40) }).parse(req.params);
    const b = z.object({ konto: z.string().trim().max(20).nullish() }).parse(req.body);
    const wer = req.user?.displayName || req.user?.username || 'unbekannt';
    const text = await change(req, (tx) => kontenfindungSichern(tx, id, b.konto ?? null, wer, (r) => darf(req, r)), { action: 'FI_KONTENFINDUNG' });
    return { text, ...(await antwort(req)) };
  });
}
