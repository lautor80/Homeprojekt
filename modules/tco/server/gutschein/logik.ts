import { randomBytes } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, heute } from '../format.js';
import { offeneRechnungenVerrechnen } from '../halle/daten.js';
import { ZEHNERKARTE_STUNDEN, artText, cent, codeBilden, codeNormal, fortschritt, gueltigBisVorschlag, type Art, type Fortschritt } from './regeln.js';

/**
 * Gutscheine und Zehnerkarten – Datenbankzugriffe. Verrechnet wird in der App „Rechnungen verwalten“ (halle/daten.ts,
 * gutscheineVerrechnen) nach den Regeln in regeln.ts.
 *
 * Lebenslauf: AUSGESTELLT (Nummer, Code, PDF) → EINGELOEST (hängt an einer Person: selbst mit dem Code eingelöst oder von
 * der Verwaltung zugeordnet) → Verbrauch über Rechnungen, bis der Rest null ist. STORNIERT: gilt nicht mehr; was auf
 * versendeten oder bezahlten Rechnungen schon verrechnet ist, bleibt.
 * Der Verkauf selbst wird hier nur vermerkt (bezahlt am, Zahlart) – gebucht wird er in FI auf das Erlöskonto des Gutscheins.
 */

export type Status = 'BESTELLT' | 'AUSGESTELLT' | 'EINGELOEST' | 'STORNIERT';
export const STATUS_TEXT: Record<Status, string> = { BESTELLT: 'bestellt – Zahlung offen', AUSGESTELLT: 'ausgestellt', EINGELOEST: 'eingelöst', STORNIERT: 'storniert' };
export const ZAHLARTEN = ['BAR', 'UEBERWEISUNG', 'RECHNUNG', 'GESCHENK'] as const;
/** ONLINE vergibt nur der Online-Kauf (zahlung/), von Hand nicht wählbar */
export type ZahlartAlle = typeof ZAHLARTEN[number] | 'ONLINE';
export type Zahlart = typeof ZAHLARTEN[number];

export interface Gutschein {
  id: number; nummer: string; art: Art; art_text: string; wert: number; preis: number; fuer: string | null; von: string | null; widmung: string | null;
  gueltig_bis: string; abgelaufen: boolean; status: Status; status_text: string; adrnr: string | null; inhaber: string | null; konto: string;
  bezahlt_am: string | null; zahlart: ZahlartAlle | null; ausgestellt_am: string; ausgestellt_von: string | null; eingeloest_am: string | null;
  /** verbraucht und Rest in Euro (WERT) bzw. Stunden (STUNDEN) */
  verbraucht: number; rest: number;
  /** Bestellung mit Überweisung: Rechnung im Hintergrund */
  rgnr: string | null;
  /** wer gekauft hat: Portal-Benutzer des Online-Kaufs bzw. der Bestellung, sonst der Kunde der Rechnung; leer bei von der Verwaltung ausgestellten */
  kaeufer: string | null;
  /** Vermerk der Verwaltung: Gutschein versendet bzw. übergeben am */
  versendet_am: string | null;
  fortschritt: Fortschritt;
}

const SQL = (db: Db) => db`
  g.id, g.nummer, g.art, g.wert::float8 as wert, g.preis::float8 as preis, g.fuer, g.von, g.widmung, g.gueltig_bis::text as gueltig_bis, g.status, g.adrnr, g.inhaber, g.konto,
  g.bezahlt_am::text as bezahlt_am, g.zahlart, g.ausgestellt_am, g.ausgestellt_von, g.eingeloest_am, g.rgnr_txt, g.versendet_am::text as versendet_am, g.kaeufer_id is not null as selbst_gekauft,
  coalesce((select sum(b.menge) from tco.gs_bewegungen b where b.gutschein_id = g.id), 0)::float8 as verbraucht,
  coalesce((select nullif(trim(u.display_name), '') from core.users u where u.id = g.kaeufer_id),
           (select nullif(trim(k.kunde), '') from tco.rgkopf k where k.rgnr_txt = g.rgnr_txt)) as kaeufer`;
const aus = (r: Record<string, any>): Gutschein => {
  const wert = Number(r.wert), verbraucht = cent(Number(r.verbraucht));
  const g = {
    id: Number(r.id), nummer: r.nummer, art: r.art, art_text: artText(r.art, wert), wert, preis: Number(r.preis), fuer: r.fuer ?? null, von: r.von ?? null, widmung: r.widmung ?? null,
    gueltig_bis: r.gueltig_bis, abgelaufen: r.gueltig_bis < heute(), status: r.status, status_text: STATUS_TEXT[r.status as Status], adrnr: r.adrnr ?? null, inhaber: r.inhaber ?? null,
    konto: r.konto, bezahlt_am: r.bezahlt_am ?? null, zahlart: r.zahlart ?? null, ausgestellt_am: new Date(r.ausgestellt_am).toISOString(), ausgestellt_von: r.ausgestellt_von ?? null,
    eingeloest_am: r.eingeloest_am ? new Date(r.eingeloest_am).toISOString() : null, verbraucht, rest: cent(wert - verbraucht),
    rgnr: (r.rgnr_txt as string | null) ?? null, kaeufer: (r.kaeufer as string | null) ?? null, versendet_am: (r.versendet_am as string | null) ?? null,
  };
  return { ...g, fortschritt: fortschritt({ ...g, selbst_gekauft: !!r.selbst_gekauft }) };
};

/** Produkt der Zehnerkarte (Produkte und Preise): Preis und Erlöskonto, gültig am Stichtag */
export interface ZehnerkarteProdukt { prod_key: string | null; text: string | null; preis: number | null; konto: string | null }
export async function zehnerkarteProdukt(db: Db, stichtag = heute()): Promise<ZehnerkarteProdukt> {
  const [c] = await db`select zehnerkarte_prod_key as k from tco.gs_cfg where id = 1`;
  const k = (c?.k as string | null) ?? null;
  if (!k) return { prod_key: null, text: null, preis: null, konto: null };
  const [p] = await db`select text, preis::float8 as preis, erloeskonto from tco.produkte
                        where prod_key = ${k} and valid_from <= ${stichtag} and valid_to >= ${stichtag} order by valid_from desc limit 1`;
  return { prod_key: k, text: (p?.text as string | null) ?? null, preis: p?.preis == null ? null : Number(p.preis), konto: condense(p?.erloeskonto ?? '') || null };
}

export async function einstellungLesen(db: Db): Promise<{ konto: string | null; theke: boolean; zehnerkarte: ZehnerkarteProdukt }> {
  const [c] = await db`select konto, theke from tco.gs_cfg where id = 1`;
  return { konto: condense(c?.konto ?? '') || null, theke: !!c?.theke, zehnerkarte: await zehnerkarteProdukt(db) };
}
async function kontoPruefen(tx: Db, konto: string): Promise<string> {
  const k = condense(konto);
  if (!k) throw new BusinessError('Bitte das Erlöskonto für Gutscheine angeben.');
  const [da] = await tx`select 1 from tco.fikonten where konto = ${k}`;
  if (!da) throw new BusinessError(`Das Erlöskonto ${k} gibt es im Kontenstamm nicht.`);
  return k;
}
export async function einstellungSichern(tx: Db, konto: string, theke?: boolean): Promise<void> {
  const k = await kontoPruefen(tx, konto);
  await tx`update tco.gs_cfg set konto = ${k} where id = 1`;
  // Wertgutscheine auch an der Theke (Gastbelege im Clubhaus) einlösbar
  if (theke !== undefined) await tx`update tco.gs_cfg set theke = ${theke} where id = 1`;
  // Zehnerkarte: ihr Erlöskonto steht am Produkt – hat es noch keines, gilt dasselbe wie für Gutscheine
  await tx`update tco.produkte set erloeskonto = ${k} where prod_key = (select zehnerkarte_prod_key from tco.gs_cfg where id = 1) and coalesce(trim(erloeskonto), '') = ''`;
}

export async function gutscheineLesen(db: Db): Promise<Gutschein[]> {
  return (await db`select ${SQL(db)} from tco.gs_gutscheine g order by g.id desc`).map(aus);
}
export async function gutscheinLesen(db: Db, id: number): Promise<Gutschein & { code: string; bewegungen: { rgnr: string; menge: number; betrag: number; am: string; rg_status: string }[] }> {
  const [r] = await db`select ${SQL(db)}, g.code from tco.gs_gutscheine g where g.id = ${id}`;
  if (!r) throw new BusinessError('Gutschein nicht gefunden.', 404);
  // Hallenrechnungen (rgkopf) und Thekenbelege (vz_belege; Status „T“ = an der Theke eingelöst)
  const bewegungen = (await db`select coalesce(b.rgnr_txt, b.vz_rgnr) as rgnr, b.menge::float8 as menge, b.betrag::float8 as betrag, b.am,
                                      case when b.vz_rgnr is not null then 'T' else k.status end as status
                                 from tco.gs_bewegungen b left join tco.rgkopf k on k.rgnr_txt = b.rgnr_txt
                                where b.gutschein_id = ${id} order by b.id`)
    .map((b) => ({ rgnr: b.rgnr as string, menge: Number(b.menge), betrag: Number(b.betrag), am: new Date(b.am as string).toISOString(), rg_status: b.status as string }));
  return { ...aus(r), code: r.code as string, bewegungen };
}

export interface Ausstellung {
  art: Art; wert: number; preis: number; fuer?: string | null; von?: string | null; widmung?: string | null; gueltig_bis?: string | null; konto?: string | null;
  bezahlt_am?: string | null; zahlart?: ZahlartAlle | null;
  /** gleich einer Person zuordnen (Adressnummer) – dann ist kein Einlösen mit dem Code nötig */
  adrnr?: string | null;
  /** Online-Kauf: Benutzer, der gekauft hat – sieht Code und PDF in „Meine Gutscheine“ */
  kaeufer_id?: string | null;
  /** Bestellung mit Überweisung: Stand BESTELLT, gültig erst mit dem Zahlungseingang (gutschein/bestellung.ts); adrnr = „für mich“, eingelöst wird erst dann */
  bestellt?: boolean;
}

/** Zehnerkarte: immer 10 Stunden, Preis und Erlöskonto aus dem Produkt – Fehler, wenn das Produkt unvollständig ist */
export async function zehnerkarteVorgaben(db: Db): Promise<{ preis: number; konto: string }> {
  const z = await zehnerkarteProdukt(db);
  if (!z.prod_key || z.preis == null) throw new BusinessError('Das Produkt „Zehnerkarte“ ist heute nicht gültig – bitte unter Produkte und Preise prüfen.');
  if (!z.konto) throw new BusinessError(`Für das Produkt ${z.prod_key} „${z.text ?? 'Zehnerkarte'}“ ist kein Erlöskonto festgelegt – bitte unter Produkte und Preise eintragen.`);
  return { preis: z.preis, konto: z.konto };
}

/** Gutschein ausstellen: Nummer (G-/Z-JJJJ-nnn) und Einlösecode vergeben */
export async function ausstellen(tx: Db, d: Ausstellung, wer: string): Promise<number> {
  // Zehnerkarte: 10 Stunden zum Preis des Produkts auf dessen Erlöskonto; verschenkt (Zahlart Geschenk) kostet sie nichts
  if (d.art === 'STUNDEN') {
    const v = await zehnerkarteVorgaben(tx);
    d = { ...d, wert: ZEHNERKARTE_STUNDEN, preis: d.zahlart === 'GESCHENK' ? 0 : v.preis, konto: v.konto };
  }
  if (!(d.wert > 0) || d.wert > (d.art === 'WERT' ? 5000 : 500)) throw new BusinessError(d.art === 'WERT' ? 'Bitte den Wert in Euro angeben.' : 'Bitte die Zahl der Stunden angeben.');
  if (d.art === 'STUNDEN' && cent(d.wert * 4) % 1 !== 0) throw new BusinessError('Bitte die Stunden in Viertelstunden angeben.');
  if (!(d.preis >= 0)) throw new BusinessError('Bitte den Verkaufspreis angeben (0 = verschenkt).');
  const h = heute();
  const bis = d.gueltig_bis || gueltigBisVorschlag(h);
  if (bis < h) throw new BusinessError('„Gültig bis“ liegt in der Vergangenheit.');
  const konto = await kontoPruefen(tx, d.konto || (await einstellungLesen(tx)).konto || '');
  const jahr = Number(h.slice(0, 4));
  const kreis = d.art === 'WERT' ? 'TCO_GUTSCHEIN' : 'TCO_ZEHNERKARTE';
  await tx`insert into core.number_ranges (id, year, last_value) values (${kreis}, ${jahr}, 0) on conflict (id, year) do nothing`;
  const [{ n }] = await tx`select core.next_number(${kreis}, ${jahr})::int as n`;
  const nummer = `${d.art === 'WERT' ? 'G' : 'Z'}-${jahr}-${String(n).padStart(3, '0')}`;
  let id = 0;
  // der Code ist zufällig; bei einer (praktisch ausgeschlossenen) Doppelung einfach neu würfeln
  for (let versuch = 0; versuch < 5 && !id; versuch++) {
    const r = await tx`insert into tco.gs_gutscheine (nummer, art, wert, preis, code, fuer, von, widmung, gueltig_bis, konto, bezahlt_am, zahlart, ausgestellt_von, kaeufer_id, status, adrnr)
                       values (${nummer}, ${d.art}, ${d.wert}, ${d.preis}, ${codeBilden(randomBytes(12))}, ${condense(d.fuer ?? '') || null}, ${condense(d.von ?? '') || null},
                               ${d.widmung?.trim() || null}, ${bis}, ${konto}, ${d.bezahlt_am || null}, ${d.zahlart ?? null}, ${wer}, ${d.kaeufer_id ?? null},
                               ${d.bestellt ? 'BESTELLT' : 'AUSGESTELLT'}, ${d.bestellt ? d.adrnr ?? null : null})
                       on conflict (code) do nothing returning id`;
    id = Number(r[0]?.id ?? 0);
  }
  if (!id) throw new BusinessError('Der Gutschein konnte nicht angelegt werden – bitte noch einmal versuchen.');
  if (d.adrnr && !d.bestellt) await zuordnen(tx, id, d.adrnr, wer);
  return id;
}

/** Name der Person zu einer Adressnummer: Mitglied oder Hallenkunde (99 + ZUID) */
async function personName(tx: Db, adrnr: string): Promise<string | null> {
  const [m] = await tx`select vorname, nachname from tco.mitglieder where adrnr = ${adrnr}`;
  if (m) return condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`);
  if (/^99\d{8}$/.test(adrnr)) {
    const [k] = await tx`select vorname, nachname, zalias from tco.kunden where zuid ~ '^[0-9]+$' and zuid::bigint = ${Number(adrnr.slice(2))} limit 1`;
    if (k) return condense(`${k.vorname ?? ''} ${k.nachname ?? ''}`) || (k.zalias as string);
  }
  return null;
}

export async function sperren(tx: Db, s: { id: number } | { code: string }) {
  const [g] = 'id' in s
    ? await tx`select id, nummer, status, adrnr, gueltig_bis::text as gueltig_bis from tco.gs_gutscheine where id = ${s.id} for update`
    : await tx`select id, nummer, status, adrnr, gueltig_bis::text as gueltig_bis from tco.gs_gutscheine where code = ${s.code} for update`;
  return g ?? null;
}

/** Guthaben an eine Person hängen und ihre Rechnungen „in Bearbeitung“ neu verrechnen */
export async function anPerson(tx: Db, g: Record<string, any>, adrnr: string, wer: string): Promise<string> {
  if (g.status === 'STORNIERT') throw new BusinessError(`Der Gutschein ${g.nummer} ist storniert.`);
  if (g.status === 'BESTELLT') throw new BusinessError(`Der Gutschein ${g.nummer} ist bestellt, aber noch nicht bezahlt – gültig wird er mit dem Zahlungseingang.`);
  if (g.gueltig_bis < heute()) throw new BusinessError(`Der Gutschein ${g.nummer} ist seit dem ${g.gueltig_bis.split('-').reverse().join('.')} abgelaufen.`);
  const name = await personName(tx, adrnr);
  if (!name) throw new BusinessError('Die Person gibt es nicht (weder Mitglied noch Hallenkunde).', 404);
  await tx`update tco.gs_gutscheine set status = 'EINGELOEST', adrnr = ${adrnr}, inhaber = ${name}, eingeloest_am = now(), eingeloest_von = ${wer} where id = ${g.id}`;
  const n = await offeneRechnungenVerrechnen(tx, adrnr);
  if (g.adrnr && g.adrnr !== adrnr) await offeneRechnungenVerrechnen(tx, g.adrnr as string);
  return n ? ` Auf ${n} offene${n === 1 ? 'r Rechnung' : 'n Rechnungen'} ist es schon berücksichtigt.` : '';
}

/** Die Verwaltung ordnet den Gutschein einer Person zu (auch um: solange nichts auf festen Rechnungen verbraucht ist) */
export async function zuordnen(tx: Db, id: number, adrnr: string, wer: string): Promise<string> {
  const g = await sperren(tx, { id });
  if (!g) throw new BusinessError('Gutschein nicht gefunden.', 404);
  if (g.adrnr && g.adrnr !== adrnr) {
    const [fest] = await tx`select 1 from tco.gs_bewegungen b join tco.rgkopf k on k.rgnr_txt = b.rgnr_txt where b.gutschein_id = ${id} and k.status <> '1' limit 1`;
    if (fest) throw new BusinessError('Von diesem Guthaben ist schon etwas auf gedruckten oder versendeten Rechnungen verrechnet – die Person lässt sich nicht mehr wechseln.');
  }
  return `Gutschein ${g.nummer} zugeordnet.${await anPerson(tx, g, adrnr, wer)}`;
}

/** Einlösen mit dem Code – `adrnr` kommt aus der Anmeldung. Ein schon eingelöster Code lässt sich nicht noch einmal einlösen. */
export async function einloesen(tx: Db, code: string, adrnr: string, wer: string): Promise<string> {
  const c = codeNormal(code);
  const g = c.length === 14 ? await sperren(tx, { code: c }) : null;
  if (!g) throw new BusinessError('Diesen Code gibt es nicht. Bitte die Eingabe prüfen – der Code hat drei Gruppen mit je vier Zeichen.', 404);
  if (g.status === 'EINGELOEST') throw new BusinessError(g.adrnr === adrnr ? 'Diesen Gutschein hast du schon eingelöst – das Guthaben steht unten.' : 'Dieser Gutschein ist bereits eingelöst.');
  return `${g.nummer} eingelöst – das Guthaben wird mit deinen nächsten Hallenbuchungen verrechnet.${await anPerson(tx, g, adrnr, wer)}`;
}

/** Gutschein stornieren: gilt nicht mehr; auf Rechnungen „in Bearbeitung“ verschwindet die Einlösung, auf festen bleibt sie */
export async function stornieren(tx: Db, id: number, grund: string): Promise<string> {
  const g = await sperren(tx, { id });
  if (!g) throw new BusinessError('Gutschein nicht gefunden.', 404);
  if (g.status === 'STORNIERT') throw new BusinessError('Der Gutschein ist schon storniert.');
  await tx`update tco.gs_gutscheine set status = 'STORNIERT', storno_grund = ${grund.trim()} where id = ${id}`;
  // Bestellung ohne Zahlung: die Rechnung im Hintergrund gilt nicht mehr (Forderung ausgefallen – keine Mahnung, kein Bankabgleich)
  let rg = '';
  if (g.status === 'BESTELLT') {
    const r = await tx`update tco.rgkopf k set status = '6' from tco.gs_gutscheine x
                        where x.id = ${id} and k.rgnr_txt = x.rgnr_txt and k.status in ('1', '2', '3') returning k.rgnr_txt`;
    if (r.length) rg = ` Die Rechnung ${r[0].rgnr_txt} ist ausgebucht.`;
    return `Bestellung ${g.nummer} storniert.${rg}`;
  }
  if (g.adrnr) await offeneRechnungenVerrechnen(tx, g.adrnr as string);
  return `Gutschein ${g.nummer} storniert.`;
}

export async function zahlungVermerken(tx: Db, id: number, d: { bezahlt_am: string | null; zahlart: Zahlart | null }): Promise<void> {
  if (d.bezahlt_am && d.bezahlt_am > heute()) throw new BusinessError('Das Zahlungsdatum liegt in der Zukunft.');
  const [g] = await tx`select zahlart, status, rgnr_txt from tco.gs_gutscheine where id = ${id} for update`;
  if (g?.status === 'BESTELLT') throw new BusinessError(`Die Bestellung wird über die Rechnung ${g.rgnr_txt} bezahlt – die Zahlung im FI-Beleg dieser Rechnung zuordnen, dann wird der Gutschein gültig.`);
  if (g?.zahlart === 'ONLINE') throw new BusinessError('Der Gutschein ist online bezahlt – die Zahlung ist in FI gebucht und lässt sich hier nicht ändern.');
  const r = await tx`update tco.gs_gutscheine set bezahlt_am = ${d.bezahlt_am}, zahlart = ${d.bezahlt_am ? d.zahlart : null} where id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Gutschein nicht gefunden.', 404);
}

/** Vermerk „versendet bzw. übergeben am“ setzen oder zurücknehmen – nur Anzeige (Fortschritt), ohne Wirkung auf Gültigkeit und Verrechnung */
export async function versandVermerken(tx: Db, id: number, am: string | null): Promise<void> {
  if (am && am > heute()) throw new BusinessError('Das Versanddatum liegt in der Zukunft.');
  const g = await sperren(tx, { id });
  if (!g) throw new BusinessError('Gutschein nicht gefunden.', 404);
  if (g.status === 'STORNIERT') throw new BusinessError(`Der Gutschein ${g.nummer} ist storniert.`);
  if (g.status === 'BESTELLT') throw new BusinessError(`Der Gutschein ${g.nummer} ist bestellt, aber noch nicht bezahlt – versendet wird er nach dem Zahlungseingang.`);
  await tx`update tco.gs_gutscheine set versendet_am = ${am} where id = ${id}`;
}

/** Guthaben einer Person (Mein Bereich): eingelöste, nicht stornierte Gutscheine mit Rest und Verbrauch */
export async function meineLesen(db: Db, adrnr: string): Promise<Gutschein[]> {
  return (await db`select ${SQL(db)} from tco.gs_gutscheine g where g.adrnr = ${adrnr} and g.status = 'EINGELOEST' order by g.gueltig_bis, g.id`).map(aus);
}

/** Online gekaufte Gutscheine eines Benutzers (Mein Bereich): mit Code, solange noch nicht eingelöst – der Käufer verschenkt ihn */
export async function gekaufteLesen(db: Db, benutzerId: string): Promise<(Gutschein & { code: string | null })[]> {
  return (await db`select ${SQL(db)}, g.code from tco.gs_gutscheine g where g.kaeufer_id = ${benutzerId} order by g.id desc`)
    .map((r) => ({ ...aus(r), code: r.status === 'AUSGESTELLT' ? (r.code as string) : null }));
}

/** Personen zur Auswahl beim Zuordnen: aktive Mitglieder und Hallenkunden mit Zugang */
export async function personenLesen(db: Db): Promise<{ adrnr: string; name: string }[]> {
  const m = await db`select adrnr, vorname, nachname from tco.mitglieder where austritt is null or austritt >= current_date order by lower(nachname), lower(vorname)`;
  const k = await db`select zuid, vorname, nachname, zalias from tco.kunden where benutzer_id is not null
                       and not exists (select 1 from tco.mitgliedera a where a.zuid = tco.kunden.zuid) order by lower(nachname), lower(vorname)`;
  return [
    ...m.map((x) => ({ adrnr: x.adrnr as string, name: condense(`${x.nachname ?? ''}, ${x.vorname ?? ''}`).replace(/^, |, $/g, '') })),
    ...k.filter((x) => /^\d+$/.test(String(x.zuid))).map((x) => ({ adrnr: `99${String(Number(x.zuid)).padStart(8, '0')}`, name: `${condense(`${x.nachname ?? ''}, ${x.vorname ?? ''}`).replace(/^, |, $/g, '') || x.zalias} (Hallennutzer)` })),
  ];
}
