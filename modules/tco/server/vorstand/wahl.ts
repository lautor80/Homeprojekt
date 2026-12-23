/**
 * Generalversammlung: Blockwahl des Vorstands (Issue #806).
 *
 * Ablauf am Tagesordnungspunkt „Neuwahlen“ einer ordentlichen Generalversammlung:
 *  1. Wahlvorschlag: je Amt eine Person – vorbelegt mit den bisherigen Amtsinhabern (Rollen in der Vorstandsgruppe), in der
 *     Versammlung angepasst (Bewerbungen vorab sind nicht nötig). Ein Amt kann auf Verlangen aus dem Block genommen und
 *     einzeln gewählt werden.
 *  2. Abstimmung: „Abstimmung vorbereiten“ legt am TOP einen Beschluss für den Block und je Einzelwahl einen weiteren an. Das
 *     Ergebnis (Ja/Nein/Enthaltung) wird dort per Handzeichen eingetragen oder per QR-Code abgestimmt; gewählt ist bei mehr
 *     Ja- als Nein-Stimmen. Stimmberechtigt sind die Anwesenden (keine Prüfung nach Alter o. Ä.).
 *  3. Annahme: je gewählter Person „nimmt die Wahl an“ (auch schriftlich erklärt).
 *  4. Übernahme: Gewählte kommen mit ihrem Amt als Rolle in die Vorstandsgruppe, bisherige Amtsinhaber der gewählten Ämter,
 *     die nicht wiedergewählt sind, gehen aus der Gruppe; das Jahr der letzten Wahl wird gesetzt. Vorher gibt es eine Vorschau.
 * Das Ergebnis steht über die Beschlüsse automatisch im Protokoll.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { beruehren, cfgLesen, eintragAendern, eintragAnlegen, eintragLoeschen, sitzungFuerAenderung, vorstandLesen } from './logik.js';
import { TOP_NEUWAHLEN, ergebnisAus, istGv } from './regeln.js';
import { beschlussText, gewaehlt, uebernahmePlan, type Aenderung, type Ergebnis } from './wahl-regeln.js';

export type { Aenderung, Ergebnis };

/** Reihenfolge bekannter Ämter in der Vorbelegung */
const AMT_REIHE = ['präsident', 'vorsitz', 'vize', 'stellv', 'kassen', 'schatz', 'schrift', 'sport', 'jugend', 'pressewart', 'beisitz'];
const rang = (amt: string) => { const a = amt.toLowerCase(); const i = AMT_REIHE.findIndex((x) => a.includes(x)); return i < 0 ? 99 : i; };

export interface WahlAmt {
  id: number; pos: number; amt: string; adrnr: string | null; name: string | null; bisher_adrnr: string | null; bisher_name: string | null;
  einzel: boolean; eintrag_id: number | null; angenommen: boolean; annahme_text: string | null;
  /** Ergebnis des Wahlgangs, in dem das Amt gewählt wird (Block bzw. Einzelwahl) */
  ergebnis: Ergebnis | null; gewaehlt: boolean;
}
export interface Wahl {
  id: number; sitzung_id: number; top_id: number | null; status: 'ENTWURF' | 'ABSTIMMUNG' | 'UEBERNOMMEN'; wahlleiter: string | null;
  eintrag_id: number | null; block: Ergebnis | null; aemter: WahlAmt[]; uebernommen_am: string | null; uebernommen_von: string | null;
}

// ---------------------------------------------------------------- Lesen

async function ergebnisLesen(db: Db, ids: (number | null)[]): Promise<Map<number, Ergebnis>> {
  const l = ids.filter((x): x is number => x != null);
  if (!l.length) return new Map();
  const rows = await db`select id, ja, nein, enthaltung, ergebnis, nr_jahr, nr_lfd from tco.vs_eintraege where id = any(${l})`;
  return new Map(rows.map((r) => [Number(r.id), {
    ja: r.ja, nein: r.nein, enthaltung: r.enthaltung, ergebnis: r.ergebnis ?? ergebnisAus(r.ja, r.nein),
    nr: r.nr_lfd ? `${r.nr_jahr}/${r.nr_lfd}` : null,
  }]));
}

export async function wahlLesen(db: Db, sid: number): Promise<{ moeglich: boolean; grund: string | null; wahl: Wahl | null; plan: Aenderung[] }> {
  const [s] = await db`select art from tco.vs_sitzungen where id = ${sid}`;
  if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  const [top] = await db`select id from tco.vs_tops where sitzung_id = ${sid} and lower(trim(titel)) = lower(${TOP_NEUWAHLEN}) order by pos limit 1`;
  const grund = !istGv(String(s.art)) ? 'Wahlen gibt es nur in Generalversammlungen.' : !top ? `Die Tagesordnung hat keinen Punkt „${TOP_NEUWAHLEN}“.` : null;
  const [w] = await db`select * from tco.vs_wahl where sitzung_id = ${sid}`;
  if (!w) return { moeglich: !grund, grund, wahl: null, plan: [] };
  const rows = await db`select * from tco.vs_wahl_amt where wahl_id = ${w.id} order by pos, id`;
  const erg = await ergebnisLesen(db, [w.eintrag_id, ...rows.map((r) => r.eintrag_id)]);
  const block = w.eintrag_id ? erg.get(Number(w.eintrag_id)) ?? null : null;
  const aemter: WahlAmt[] = rows.map((r) => {
    const e = r.einzel ? (r.eintrag_id ? erg.get(Number(r.eintrag_id)) ?? null : null) : block;
    return {
      id: r.id, pos: r.pos, amt: r.amt, adrnr: r.adrnr, name: r.name, bisher_adrnr: r.bisher_adrnr, bisher_name: r.bisher_name,
      einzel: r.einzel, eintrag_id: r.eintrag_id, angenommen: r.angenommen, annahme_text: r.annahme_text, ergebnis: e, gewaehlt: gewaehlt({ adrnr: r.adrnr, angenommen: r.angenommen }, e),
    };
  });
  const wahl: Wahl = {
    id: w.id, sitzung_id: sid, top_id: w.top_id, status: w.status, wahlleiter: w.wahlleiter, eintrag_id: w.eintrag_id, block, aemter,
    uebernommen_am: w.uebernommen_am ? new Date(w.uebernommen_am).toISOString() : null, uebernommen_von: w.uebernommen_von,
  };
  const cfg = await cfgLesen(db);
  const gruppe = cfg.gruppe_id ? await db`select gm.adrnr, gm.rolle, trim(concat_ws(' ', m.vorname, m.nachname)) as name
                                            from tco.kal_gruppe_mitglieder gm join tco.mitglieder m on m.adrnr = gm.adrnr where gm.gruppe_id = ${cfg.gruppe_id}` : [];
  const plan = w.status === 'ABSTIMMUNG' ? uebernahmePlan(aemter, gruppe as never) : [];
  return { moeglich: !grund, grund, wahl, plan };
}

// ---------------------------------------------------------------- Ändern

async function wahlFuerAenderung(tx: Db, sid: number, status?: Wahl['status'][]) {
  await sitzungFuerAenderung(tx, sid);
  const [w] = await tx`select * from tco.vs_wahl where sitzung_id = ${sid} for update`;
  if (!w) throw new BusinessError('Für diese Sitzung gibt es noch keinen Wahlvorschlag.');
  if (status && !status.includes(w.status)) {
    throw new BusinessError(w.status === 'UEBERNOMMEN' ? 'Das Wahlergebnis ist bereits übernommen.'
      : w.status === 'ABSTIMMUNG' ? 'Die Abstimmung ist vorbereitet – für Änderungen am Wahlvorschlag die Abstimmung zurücksetzen.'
        : 'Bitte zuerst die Abstimmung vorbereiten.');
  }
  return w;
}

/** Wahlvorschlag anlegen, vorbelegt mit den bisherigen Amtsinhabern (Rollen der Vorstandsgruppe) */
export async function wahlAnlegen(tx: Db, sid: number, wer: string): Promise<string> {
  const l = await wahlLesen(tx, sid);
  if (!l.moeglich) throw new BusinessError(l.grund ?? 'Keine Wahl möglich.');
  if (l.wahl) throw new BusinessError('Es gibt bereits einen Wahlvorschlag.');
  await sitzungFuerAenderung(tx, sid);
  const [top] = await tx`select id from tco.vs_tops where sitzung_id = ${sid} and lower(trim(titel)) = lower(${TOP_NEUWAHLEN}) order by pos limit 1`;
  const cfg = await cfgLesen(tx);
  const vorstand = (await vorstandLesen(tx, cfg.gruppe_id)).filter((v) => v.rolle?.trim());
  const [w] = await tx`insert into tco.vs_wahl (sitzung_id, top_id, angelegt_von) values (${sid}, ${top.id}, ${wer}) returning id`;
  const aemter = vorstand.flatMap((v) => v.rolle!.split(',').map((r) => ({ amt: r.trim(), adrnr: v.adrnr, name: `${v.vorname} ${v.nachname}`.trim() })))
    .filter((a) => a.amt).sort((a, b) => rang(a.amt) - rang(b.amt) || a.amt.localeCompare(b.amt, 'de'));
  let pos = 0;
  for (const a of aemter) {
    await tx`insert into tco.vs_wahl_amt (wahl_id, pos, amt, adrnr, name, bisher_adrnr, bisher_name)
             values (${w.id}, ${pos++}, ${a.amt}, ${a.adrnr}, ${a.name}, ${a.adrnr}, ${a.name})`;
  }
  await beruehren(tx, sid, wer);
  return aemter.length ? `Wahlvorschlag mit ${aemter.length} Ämtern aus der Vorstandsgruppe angelegt – bitte in der Versammlung anpassen.`
    : 'Wahlvorschlag angelegt – die Vorstandsgruppe hat keine Rollen; bitte die Ämter eintragen.';
}

export interface AmtEingabe { id?: number | null; amt: string; adrnr: string | null; einzel: boolean }

/** Wahlvorschlag sichern: Ämter mit Person, Einzelwahl, Wahlleiter (nur im Entwurf) */
export async function wahlSichern(tx: Db, sid: number, e: { wahlleiter: string | null; aemter: AmtEingabe[] }, wer: string): Promise<string> {
  const w = await wahlFuerAenderung(tx, sid, ['ENTWURF']);
  const namen = new Set<string>();
  for (const a of e.aemter) {
    const n = a.amt.trim().toLowerCase();
    if (!n) throw new BusinessError('Bitte jedes Amt benennen.');
    if (namen.has(n)) throw new BusinessError(`Das Amt „${a.amt.trim()}“ steht doppelt im Wahlvorschlag.`);
    namen.add(n);
  }
  const adrnrs = e.aemter.map((a) => a.adrnr).filter((x): x is string => !!x);
  const pers = adrnrs.length ? await tx`select adrnr, trim(concat_ws(' ', vorname, nachname)) as name from tco.mitglieder where adrnr = any(${adrnrs})` : [];
  const name = (adrnr: string | null) => (adrnr ? pers.find((p) => p.adrnr === adrnr)?.name ?? null : null);
  if (adrnrs.some((x) => !pers.some((p) => p.adrnr === x))) throw new BusinessError('Eine vorgeschlagene Person gibt es im Mitgliederstamm nicht.');
  const alt = await tx`select id, adrnr from tco.vs_wahl_amt where wahl_id = ${w.id}`;
  const bleiben = new Set(e.aemter.map((a) => a.id).filter(Boolean));
  await tx`delete from tco.vs_wahl_amt where wahl_id = ${w.id} and not (id = any(${[...bleiben] as number[]}::int[]))`;
  let pos = 0;
  for (const a of e.aemter) {
    const vorher = a.id ? alt.find((x) => x.id === a.id) : null;
    const personNeu = !vorher || (vorher.adrnr ?? null) !== (a.adrnr ?? null);
    if (vorher) {
      await tx`update tco.vs_wahl_amt set pos = ${pos++}, amt = ${a.amt.trim()}, adrnr = ${a.adrnr}, name = ${name(a.adrnr)}, einzel = ${a.einzel},
                      angenommen = case when ${personNeu} then false else angenommen end, annahme_text = case when ${personNeu} then null else annahme_text end
                where id = ${a.id!} and wahl_id = ${w.id}`;
    } else {
      await tx`insert into tco.vs_wahl_amt (wahl_id, pos, amt, adrnr, name, einzel) values (${w.id}, ${pos++}, ${a.amt.trim()}, ${a.adrnr}, ${name(a.adrnr)}, ${a.einzel})`;
    }
  }
  await tx`update tco.vs_wahl set wahlleiter = ${e.wahlleiter?.trim() || null} where id = ${w.id}`;
  await beruehren(tx, sid, wer);
  return 'Wahlvorschlag gesichert.';
}

/** Abstimmung vorbereiten: Beschluss für den Block und je Einzelwahl am TOP „Neuwahlen“ */
export async function abstimmungVorbereiten(tx: Db, sid: number, wer: string): Promise<string> {
  const w = await wahlFuerAenderung(tx, sid, ['ENTWURF']);
  if (!w.top_id) throw new BusinessError(`Der Tagesordnungspunkt „${TOP_NEUWAHLEN}“ fehlt.`);
  const aemter = await tx`select * from tco.vs_wahl_amt where wahl_id = ${w.id} order by pos, id`;
  if (!aemter.length) throw new BusinessError('Der Wahlvorschlag hat keine Ämter.');
  const block = aemter.filter((a) => !a.einzel);
  let blockId: number | null = null;
  if (block.length) blockId = await eintragAnlegen(tx, w.top_id, { art: 'BESCHLUSS', text: beschlussText(aemter as never) }, wer);
  for (const a of aemter.filter((x) => x.einzel)) {
    const id = await eintragAnlegen(tx, w.top_id, { art: 'BESCHLUSS', text: beschlussText([], { amt: a.amt, name: a.name }) }, wer);
    await tx`update tco.vs_wahl_amt set eintrag_id = ${id} where id = ${a.id}`;
  }
  await tx`update tco.vs_wahl set status = 'ABSTIMMUNG', eintrag_id = ${blockId} where id = ${w.id}`;
  const n = (blockId ? 1 : 0) + aemter.filter((x) => x.einzel).length;
  return `${n} Wahl${n === 1 ? 'gang' : 'gänge'} als Beschluss am Punkt „${TOP_NEUWAHLEN}“ angelegt – Ergebnis per Handzeichen eintragen oder per QR-Code abstimmen.`;
}

/** Abstimmung zurücksetzen: Beschlüsse der Wahl löschen, Wahlvorschlag wieder bearbeitbar */
export async function abstimmungZuruecksetzen(tx: Db, sid: number, wer: string): Promise<string> {
  const w = await wahlFuerAenderung(tx, sid, ['ABSTIMMUNG']);
  const ids = [w.eintrag_id, ...(await tx`select eintrag_id from tco.vs_wahl_amt where wahl_id = ${w.id}`).map((r) => r.eintrag_id)].filter((x) => x != null);
  for (const id of ids) await eintragLoeschen(tx, Number(id), wer);
  await tx`update tco.vs_wahl_amt set eintrag_id = null, angenommen = false, annahme_text = null where wahl_id = ${w.id}`;
  await tx`update tco.vs_wahl set status = 'ENTWURF', eintrag_id = null where id = ${w.id}`;
  return 'Abstimmung zurückgesetzt – die Beschlüsse der Wahl sind gelöscht, der Wahlvorschlag ist wieder bearbeitbar.';
}

/** Ergebnis eines Wahlgangs per Handzeichen eintragen (Beschluss des Blocks bzw. einer Einzelwahl) */
export async function ergebnisEintragen(tx: Db, sid: number, e: { eintrag_id: number; ja: number; nein: number; enthaltung: number }, wer: string): Promise<string> {
  const w = await wahlFuerAenderung(tx, sid, ['ABSTIMMUNG']);
  const eigene = [w.eintrag_id, ...(await tx`select eintrag_id from tco.vs_wahl_amt where wahl_id = ${w.id}`).map((r) => r.eintrag_id)].filter((x) => x != null).map(Number);
  if (!eigene.includes(e.eintrag_id)) throw new BusinessError('Der Beschluss gehört nicht zu dieser Wahl.');
  const [x] = await tx`select text from tco.vs_eintraege where id = ${e.eintrag_id}`;
  await eintragAendern(tx, e.eintrag_id, { art: 'BESCHLUSS', text: x.text, ja: e.ja, nein: e.nein, enthaltung: e.enthaltung }, wer);
  return `Ergebnis eingetragen: ${e.ja} Ja, ${e.nein} Nein, ${e.enthaltung} Enthaltungen – ${ergebnisAus(e.ja, e.nein) === 'ANGENOMMEN' ? 'gewählt' : 'nicht gewählt'}.`;
}

/** „nimmt die Wahl an“ je Amt */
export async function annahmeSetzen(tx: Db, sid: number, amtId: number, e: { angenommen: boolean; text: string | null }, wer: string): Promise<string> {
  const w = await wahlFuerAenderung(tx, sid, ['ABSTIMMUNG']);
  const r = await tx`update tco.vs_wahl_amt set angenommen = ${e.angenommen}, annahme_text = ${e.angenommen ? e.text?.trim() || null : null}
                      where id = ${amtId} and wahl_id = ${w.id} and adrnr is not null returning amt, name`;
  if (!r.length) throw new BusinessError('Das Amt gibt es nicht oder es ist niemand vorgeschlagen.');
  await beruehren(tx, sid, wer);
  return `${r[0].name} (${r[0].amt}): ${e.angenommen ? 'nimmt die Wahl an' : 'Annahme zurückgenommen'}.`;
}

/** Wahlergebnis in die Vorstandsgruppe übernehmen (Rollen = Ämter), Jahr der letzten Wahl setzen */
export async function uebernehmen(tx: Db, sid: number, wer: string): Promise<string> {
  await wahlFuerAenderung(tx, sid, ['ABSTIMMUNG']);
  const l = await wahlLesen(tx, sid);
  const w = l.wahl!;
  if (!w.aemter.some((a) => a.gewaehlt)) throw new BusinessError('Noch niemand ist gewählt und hat die Wahl angenommen.');
  const offen = w.aemter.filter((a) => a.adrnr && a.ergebnis?.ergebnis === 'ANGENOMMEN' && !a.angenommen);
  if (offen.length) throw new BusinessError(`Bitte zuerst die Annahme festhalten: ${offen.map((a) => `${a.amt} (${a.name})`).join(', ')}.`);
  const cfg = await cfgLesen(tx);
  if (!cfg.gruppe_id) throw new BusinessError('In den Einstellungen der App ist keine Vorstandsgruppe gewählt.');
  for (const a of l.plan) {
    if (a.art === 'RAUS') await tx`delete from tco.kal_gruppe_mitglieder where gruppe_id = ${cfg.gruppe_id} and adrnr = ${a.adrnr}`;
    else await tx`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${cfg.gruppe_id}, ${a.adrnr}, ${a.amt})
                  on conflict (gruppe_id, adrnr) do update set rolle = excluded.rolle`;
  }
  // Portalrollen folgen den neuen Ämtern (mitglieder/rollen.ts)
  await (await import('../mitglieder/rollen.js')).vorstandsRollenNachziehen(tx, [cfg.gruppe_id]);
  const [s] = await tx`select jahr from tco.vs_sitzungen where id = ${sid}`;
  await tx`update tco.vs_cfg set wahl_letzte = ${Number(s.jahr)} where id = 1`;
  await tx`update tco.vs_wahl set status = 'UEBERNOMMEN', uebernommen_am = now(), uebernommen_von = ${wer} where id = ${w.id}`;
  await beruehren(tx, sid, wer);
  const n = (art: Aenderung['art']) => l.plan.filter((x) => x.art === art).length;
  return `Wahlergebnis übernommen: ${n('NEU')} neu im Vorstand, ${n('ROLLE')} mit neuem Amt, ${n('RAUS')} ausgeschieden; letzte Wahl ${s.jahr}.`;
}
