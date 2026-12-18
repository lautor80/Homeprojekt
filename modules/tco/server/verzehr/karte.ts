import { BusinessError } from '../../../../server/src/errors.js';
import { verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import type { Db } from '../verein.js';
import { condense, runden } from '../format.js';
import { sumupLeser, VERBINDUNG, type Abruf, type Leser } from '../zahlung/anbieter.js';
import { belegLesen, belegSummeSetzen, gastKassieren, thekenGutschein, type Erfasser } from './logik.js';

/**
 * Theke: Kartenzahlung am SumUp-Kartenleser (Solo) direkt aus dem Gastbeleg.
 *
 * Ablauf: starten → der Betrag (Beleg minus Gutschein) geht an den Leser, eine Zeile in tco.vz_kartenzahlung entsteht →
 * die Theke fragt den Stand ab (alle paar Sekunden); meldet SumUp „erfolgreich“, wird der Beleg mit Zahlart KARTE kassiert
 * (samt Gutschein) – auf dem Server, also auch, wenn das Gerät hinter der Theke inzwischen zu ist. „Fehlgeschlagen“ oder
 * „Abgebrochen“ lassen den Beleg offen. Ein Rücksprung/Webhook zählt nicht; der Stand kommt immer von SumUp.
 */

export interface Kartenzahlung { id: number; rgnr: string; betrag: number; status: 'OFFEN' | 'BEZAHLT' | 'FEHLGESCHLAGEN' | 'ABGEBROCHEN'; transaktion: string | null; hinweis: string | null; angelegt_am: string }

export async function leserCfg(db: Db): Promise<{ id: string | null; name: string | null }> {
  const [c] = await db`select sumup_leser, sumup_leser_name from tco.vz_cfg where id = 1`;
  return { id: (c?.sumup_leser as string | null) || null, name: (c?.sumup_leser_name as string | null) || null };
}

export const leserApi = async (abruf?: Abruf) => sumupLeser(await verbindungLesen(VERBINDUNG.SUMUP), abruf);

/** Leser mit dem Code vom Solo koppeln und merken (ein Leser je Verein) */
export async function leserKoppeln(db: Db, schreiben: (fn: (tx: Db) => Promise<void>) => Promise<void>, code: string, name: string, abruf?: Abruf): Promise<Leser> {
  if (!/^[A-Za-z0-9]{8,9}$/.test(code.trim())) throw new BusinessError('Der Kopplungscode hat 8 oder 9 Zeichen (am Solo unter Verbindungen → API → Verbinden).');
  const l = await (await leserApi(abruf)).koppeln(code, condense(name) || 'Theke');
  await schreiben(async (tx) => { await tx`update tco.vz_cfg set sumup_leser = ${l.id}, sumup_leser_name = ${l.name} where id = 1`; });
  return l;
}

export async function leserEntkoppeln(db: Db, schreiben: (fn: (tx: Db) => Promise<void>) => Promise<void>, abruf?: Abruf) {
  const c = await leserCfg(db);
  if (!c.id) throw new BusinessError('Es ist kein Kartenleser gekoppelt.');
  try { await (await leserApi(abruf)).entfernen(c.id); } catch (e) { if (!/404/.test((e as Error).message)) throw e; }
  await schreiben(async (tx) => { await tx`update tco.vz_cfg set sumup_leser = null, sumup_leser_name = null where id = 1`; });
}

const zeile = (r: Record<string, unknown>): Kartenzahlung => ({
  id: Number(r.id), rgnr: r.rgnr as string, betrag: Number(r.betrag), status: r.status as Kartenzahlung['status'], transaktion: (r.transaktion as string | null) ?? null,
  hinweis: (r.hinweis as string | null) ?? null, angelegt_am: new Date(r.angelegt_am as string).toISOString(),
});

export async function offeneKartenzahlungen(db: Db): Promise<Kartenzahlung[]> {
  return (await db`select * from tco.vz_kartenzahlung where status = 'OFFEN' order by id`).map(zeile);
}

/** Zahlung an den Leser senden: Betrag = Beleg minus Gutschein */
export async function karteStarten(db: Db, schreiben: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, rgnr: string, gutschein: string | null, wer: Erfasser, abruf?: Abruf): Promise<Kartenzahlung> {
  const c = await leserCfg(db);
  if (!c.id) throw new BusinessError('Es ist kein SumUp-Kartenleser gekoppelt (Verzehrbuch → Preisliste → Einstellungen).');
  const b = await belegLesen(db, rgnr);
  if (!b || b.art !== 'GAST') throw new BusinessError('Gastbeleg nicht gefunden.', 404);
  if (b.status !== 'OFFEN') throw new BusinessError('Dieser Gastbeleg ist bereits kassiert.');
  const [laeuft] = await db`select id from tco.vz_kartenzahlung where rgnr = ${rgnr} and status = 'OFFEN'`;
  if (laeuft) throw new BusinessError('Für diesen Beleg läuft schon eine Kartenzahlung – bitte erst deren Stand prüfen oder sie abbrechen.');
  await schreiben((tx) => belegSummeSetzen(tx, rgnr));
  const frisch = (await belegLesen(db, rgnr))!;
  const abzug = gutschein ? Math.min((await thekenGutschein(db, gutschein)).rest, frisch.betrag) : 0;
  const betrag = runden(frisch.betrag - abzug);
  if (!(betrag > 0)) throw new BusinessError('Der Gutschein deckt den ganzen Beleg – bitte ohne Karte kassieren.');
  const tx = await (await leserApi(abruf)).kassieren(c.id, betrag, `Clubhaus ${rgnr}`);
  return schreiben(async (t) => {
    const [r] = await t`insert into tco.vz_kartenzahlung (rgnr, betrag, gutschein_code, leser, client_tx, angelegt_von)
                        values (${rgnr}, ${betrag}, ${gutschein || null}, ${c.id}, ${tx}, ${wer.name}) returning *`;
    return zeile(r);
  });
}

/** Stand bei SumUp abfragen; bei Erfolg den Beleg kassieren (Zahlart Karte, ggf. mit Gutschein) */
export async function karteStand(db: Db, schreiben: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, id: number, wer: Erfasser, abruf?: Abruf): Promise<Kartenzahlung> {
  const [r] = await db`select * from tco.vz_kartenzahlung where id = ${id}`;
  if (!r) throw new BusinessError('Kartenzahlung nicht gefunden.', 404);
  if (r.status !== 'OFFEN') return zeile(r);
  const s = await (await leserApi(abruf)).stand(r.client_tx as string);
  if (s.stand === 'OFFEN') return zeile(r);
  return schreiben(async (tx) => {
    const [k] = await tx`select * from tco.vz_kartenzahlung where id = ${id} for update`;
    if (k.status !== 'OFFEN') return zeile(k);
    if (s.stand === 'FEHLGESCHLAGEN') {
      const [u] = await tx`update tco.vz_kartenzahlung set status = 'FEHLGESCHLAGEN', gutschein_code = null, erledigt_am = now(), hinweis = 'SumUp meldet: nicht bezahlt' where id = ${id} returning *`;
      return zeile(u);
    }
    let hinweis: string | null = null;
    if (s.betrag != null && Math.abs(s.betrag - Number(k.betrag)) >= 0.01) hinweis = `SumUp meldet ${s.betrag.toFixed(2)} € statt ${Number(k.betrag).toFixed(2)} € – bitte prüfen.`;
    const [b] = await tx`select status from tco.vz_belege where rgnr = ${k.rgnr}`;
    if (b?.status === 'OFFEN') {
      await gastKassieren(tx, k.rgnr as string, 'KARTE', wer, (k.gutschein_code as string | null) || null);
      await tx`update tco.vz_belege set bemerkung = concat_ws(' · ', bemerkung, ${`SumUp ${s.code ?? k.client_tx}`}::text) where rgnr = ${k.rgnr}`;
    } else hinweis = `Karte bezahlt, aber der Beleg ist schon ${b?.status === 'BEZAHLT' ? 'kassiert' : 'storniert'} – bitte beim Kassenwart klären (SumUp ${s.code ?? k.client_tx}).`;
    const [u] = await tx`update tco.vz_kartenzahlung set status = 'BEZAHLT', transaktion = ${s.code}, gutschein_code = null, erledigt_am = now(), hinweis = ${hinweis} where id = ${id} returning *`;
    return zeile(u);
  });
}

/** Am Leser abbrechen (nur solange er auf die Karte wartet); hat der Gast schon gezahlt, gilt die Zahlung */
export async function karteAbbrechen(db: Db, schreiben: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, id: number, wer: Erfasser, abruf?: Abruf): Promise<Kartenzahlung> {
  const [r] = await db`select * from tco.vz_kartenzahlung where id = ${id}`;
  if (!r) throw new BusinessError('Kartenzahlung nicht gefunden.', 404);
  if (r.status !== 'OFFEN') return zeile(r);
  const api = await leserApi(abruf);
  try { await api.abbrechen(r.leser as string); } catch { /* Leser wartet nicht mehr – Stand entscheidet */ }
  const jetzt = await karteStand(db, schreiben, id, wer, abruf);
  if (jetzt.status !== 'OFFEN') return jetzt;
  return schreiben(async (tx) => {
    const [u] = await tx`update tco.vz_kartenzahlung set status = 'ABGEBROCHEN', gutschein_code = null, erledigt_am = now(), hinweis = ${`abgebrochen von ${wer.name}`} where id = ${id} and status = 'OFFEN' returning *`;
    return zeile(u ?? r);
  });
}
