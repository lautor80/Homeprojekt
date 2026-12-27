import { withChange } from '../../../../server/src/db.js';
import { zeitpunkt } from '../../../../server/src/datum.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat } from '../format.js';
import { minuten } from '../halle/preis.js';
import { DB, type Db } from '../verein.js';
import { cfgLesen, empfaengerVon, hatPushGeraet, PUSH_ART, senden, still, type Benachrichtigung } from './benachrichtigung.js';
import { hallenSperre } from './hallensperre.js';
import { belegungLesen, geschlossen, hhmm, ichLesen, jetzt, minutenBis, offenGrenze, plaetzeLesen, regelnPruefen, sperren, wochentagText, type Belegung, type Ich, type Platz } from './logik.js';
import { uhrzeit } from './vorkasse.js';
import { angebotsFrist } from './warteliste-regeln.js';

/**
 * Platz buchen → Warteliste („Sag mir, wenn frei wird“) und „Freie Zeit suchen“.
 *
 * Warteliste: Ein Mitglied tippt eine belegte Zeit an und trägt sich ein – für diesen Platz oder (jeder_platz) irgendeinen Platz
 * derselben Art. Wird die Zeit frei, bekommt sie der Erste (Reihenfolge des Eintragens) für eine Frist angeboten; so lange ist sie
 * für ihn reserviert (belegungLesen) und er bucht sie ganz normal – mit Preis, Familie und Vorkasse. Lehnt er ab oder läuft die
 * Frist ab, ist der Nächste dran. Kurz vor Buchungsschluss (oder Frist 0) erfahren es alle Wartenden gleichzeitig, reserviert wird
 * dann nichts. Fristen: warteliste-regeln.ts, Werte und Nachrichtenweg: Einstellungen (Anlass „frei“, „aus“ = keine Warteliste).
 *
 * Geprüft wird nach jedem Storno, vor jeder Buchung (die Warteliste geht vor), beim Öffnen des Kalenders (abgelaufene Angebote)
 * und als Job „tco.platz.frei“ (alle 5 Min. – fängt auch abgesagtes Training und aufgehobene Sperren).
 *
 * Suchen: freie Zeiten in einem Zeitraum (Wochentage, Uhrzeit, Dauer, Art) – mit denselben Regeln wie beim Buchen.
 */

export const MAX_VORMERKUNGEN = 5;

export interface WunschZeit { platz_id: number; datum: string; von: string; bis: string }
export interface VormerkEingabe extends WunschZeit { jeder_platz?: boolean }
export interface Vormerkung {
  id: number; platz_id: number; platz: string; art: string; jeder_platz: boolean; datum: string; von: string; bis: string;
  /** Platz in der Reihe aller, die zu dieser Zeit warten (1 = als Nächster dran) */
  position: number;
  /** laufendes Angebot: Platz und Zeit sind bis zur Frist (Text) für mich reserviert */
  angebot: { platz_id: number; platz: string; von: string; bis: string; frist: string } | null;
}

const bisMin = (s: string) => (s === '24:00' || s === '00:00' ? 1440 : minuten(s));
const bisText = (m: number) => (m >= 1440 ? '24:00' : hhmm(m));
const kurz = (platz: string, datum: string, von: string, bis: string) => `${platz}, ${wochentagText(datum).slice(0, 2)} ${dat(datum)}, ${von}–${bis} Uhr`;

export async function vormerkungenLesen(db: Db, benutzerId: string): Promise<Vormerkung[]> {
  const rows = await db`
    select v.id, v.platz_id, p.name as platz, p.art, v.jeder_platz, v.datum::text as datum, to_char(v.von, 'HH24:MI') as von, to_char(v.bis, 'HH24:MI') as bis,
           v.status, v.angebot_platz_id, a.name as angebot_platz, to_char(v.angebot_von, 'HH24:MI') as a_von, to_char(v.angebot_bis, 'HH24:MI') as a_bis, v.angebot_frist,
           1 + (select count(*)::int from tco.platz_vormerkung x join tco.plaetze q on q.id = x.platz_id
                 where x.status in ('WARTET', 'ANGEBOTEN') and x.datum = v.datum and x.von < v.bis and x.bis > v.von
                   and q.art = p.art and (x.platz_id = v.platz_id or x.jeder_platz or v.jeder_platz)
                   and (x.angelegt, x.id) < (v.angelegt, v.id)) as position
      from tco.platz_vormerkung v join tco.plaetze p on p.id = v.platz_id left join tco.plaetze a on a.id = v.angebot_platz_id
     where v.benutzer_id = ${benutzerId} and v.status in ('WARTET', 'ANGEBOTEN') and v.datum >= ${jetzt().datum}::date
     order by (v.status = 'ANGEBOTEN') desc, v.datum, v.von`;
  return rows.map((r) => ({
    id: r.id, platz_id: r.platz_id, platz: r.platz, art: r.art, jeder_platz: r.jeder_platz, datum: r.datum, von: r.von, bis: bisText(bisMin(r.bis)), position: r.position,
    angebot: r.status === 'ANGEBOTEN' && r.angebot_platz_id
      ? { platz_id: r.angebot_platz_id, platz: r.angebot_platz, von: r.a_von, bis: bisText(bisMin(r.a_bis)), frist: uhrzeit(new Date(r.angebot_frist)) } : null,
  }));
}

/** mir gerade angebotene Zeiten eines Tages (Kalender) */
export async function wartelisteAngebote(db: Db, benutzerId: string, datum: string): Promise<{ id: number; platz_id: number; von: string; bis: string; frist_text: string }[]> {
  const rows = await db`
    select id, angebot_platz_id as platz_id, to_char(angebot_von, 'HH24:MI') as von, to_char(angebot_bis, 'HH24:MI') as bis, angebot_frist from tco.platz_vormerkung
     where benutzer_id = ${benutzerId} and datum = ${datum} and status = 'ANGEBOTEN' and angebot_frist > now() and angebot_platz_id is not null`;
  return rows.map((r) => ({ id: r.id, platz_id: r.platz_id, von: r.von, bis: bisText(bisMin(r.bis)), frist_text: uhrzeit(new Date(r.angebot_frist)) }));
}

/** wie viele andere zu dieser Zeit (auf diesem Platz oder mit „jeder Platz“ der Art) schon warten */
export async function wartelisteStand(db: Db, benutzerId: string, e: WunschZeit): Promise<number> {
  const [{ n }] = await db`
    select count(distinct x.benutzer_id)::int as n from tco.platz_vormerkung x join tco.plaetze q on q.id = x.platz_id join tco.plaetze p on p.id = ${e.platz_id}
     where x.status in ('WARTET', 'ANGEBOTEN') and x.datum = ${e.datum} and x.von < ${e.bis}::time and x.bis > ${e.von}::time
       and q.art = p.art and (x.platz_id = p.id or x.jeder_platz) and x.benutzer_id <> ${benutzerId}`;
  return n;
}

/** Kommt die Nachricht der Warteliste bei der Person an (Push-Gerät ohne Abwahl bzw. E-Mail-Adresse, je nach Einstellung)? */
export async function erreichbar(db: Db, benutzerId: string, cfg: Benachrichtigung): Promise<boolean> {
  const k = cfg.frei;
  const geraet = await hatPushGeraet(db, benutzerId);
  if (geraet && k !== 'mail') {
    const [ab] = await db`select 1 from core.push_abwahl where user_id = ${benutzerId} and art = ${PUSH_ART.frei}`;
    if (!ab) return true;
  }
  const mail = k === 'mail' || k === 'beide' || (k === 'push_mail' && !geraet);
  return mail && !!(await empfaengerVon(db, { benutzer_id: benutzerId, kunde: null }))?.email;
}

/** für eine belegte Zeit auf die Warteliste; ist sie schon frei, gleich buchen */
export async function vormerken(tx: Db, ich: Ich, e: VormerkEingabe): Promise<string> {
  if ((await cfgLesen(tx)).frei === 'aus') throw new BusinessError('Die Warteliste ist ausgeschaltet.');
  const p = (await plaetzeLesen(tx, true)).find((x) => x.id === e.platz_id);
  if (!p) throw new BusinessError('Platz nicht gefunden.', 404);
  const von = minuten(e.von);
  const bis = bisMin(e.bis);
  if (bis <= von) throw new BusinessError('Das Ende liegt vor dem Beginn.');
  if (minutenBis(e.datum, von) < p.vorlauf_min * 60) throw new BusinessError('Diese Zeit lässt sich nicht mehr buchen – die Warteliste ist dafür geschlossen.');
  const bel = await belegungLesen(tx, [p], e.datum, e.datum);
  if (!bel.some((b) => b.von < bis && b.bis > von)) throw new BusinessError('Die Zeit ist frei – du kannst sie gleich buchen.');
  const [{ n }] = await tx`select count(*)::int as n from tco.platz_vormerkung where benutzer_id = ${ich.benutzerId} and status in ('WARTET', 'ANGEBOTEN') and datum >= ${jetzt().datum}::date`;
  const [gleich] = await tx`select id from tco.platz_vormerkung where benutzer_id = ${ich.benutzerId} and status in ('WARTET', 'ANGEBOTEN') and platz_id = ${p.id}
                             and datum = ${e.datum} and von = ${e.von} and bis = ${e.bis}`;
  if (gleich) {
    await tx`update tco.platz_vormerkung set jeder_platz = ${!!e.jeder_platz} where id = ${gleich.id}`;
    return 'Du stehst schon auf der Warteliste.';
  }
  if (n >= MAX_VORMERKUNGEN) throw new BusinessError(`Du kannst höchstens auf ${MAX_VORMERKUNGEN} Wartelisten gleichzeitig stehen – bitte erst eine verlassen (Meine Buchungen).`);
  const [neu] = await tx`insert into tco.platz_vormerkung (benutzer_id, platz_id, jeder_platz, datum, von, bis)
                         values (${ich.benutzerId}, ${p.id}, ${!!e.jeder_platz}, ${e.datum}, ${e.von}, ${e.bis}) returning id`;
  const position = (await vormerkungenLesen(tx, ich.benutzerId)).find((v) => v.id === neu.id)?.position ?? 1;
  return `Auf der Warteliste (Position ${position}): ${kurz(e.jeder_platz ? (p.art === 'HALLE' ? 'Halle' : 'ein Freiplatz') : p.name, e.datum, e.von, e.bis)}. Du bekommst eine Nachricht, sobald du an der Reihe bist.`;
}

/** Warteliste verlassen bzw. ein laufendes Angebot ablehnen */
export async function vormerkungLoeschen(tx: Db, benutzerId: string, id: number): Promise<string> {
  const [r] = await tx`select status from tco.platz_vormerkung where id = ${id} and benutzer_id = ${benutzerId} and status in ('WARTET', 'ANGEBOTEN') for update`;
  if (!r) throw new BusinessError('Eintrag auf der Warteliste nicht gefunden.', 404);
  if (r.status === 'ANGEBOTEN') {
    await tx`update tco.platz_vormerkung set status = 'ABGELEHNT' where id = ${id}`;
    return 'Angebot abgelehnt – die Zeit geht an den Nächsten.';
  }
  await tx`delete from tco.platz_vormerkung where id = ${id}`;
  return 'Du stehst nicht mehr auf der Warteliste.';
}

/** Nach einer Buchung (gleiche Transaktion): das genutzte Angebot und Einträge, deren Wunschzeit damit ganz erfüllt ist, sind erledigt */
export async function wartelisteErledigt(tx: Db, benutzerId: string, s: { platz: Platz; datum: string; von: number; bis: number }): Promise<void> {
  const von = hhmm(s.von);
  const bis = bisText(s.bis);
  await tx`
    update tco.platz_vormerkung v set status = 'ANGENOMMEN'
     where v.benutzer_id = ${benutzerId} and v.datum = ${s.datum}
       and ((v.status = 'ANGEBOTEN' and v.angebot_platz_id = ${s.platz.id} and v.angebot_von < ${bis}::time and (v.angebot_bis > ${von}::time or v.angebot_bis = '00:00'))
         or (v.status in ('WARTET', 'ANGEBOTEN') and v.von >= ${von}::time and v.bis <= ${bis}::time
             and (v.platz_id = ${s.platz.id} or (v.jeder_platz and (select art from tco.plaetze where id = v.platz_id) = ${s.platz.art}))))`;
}

// ---------------------------------------------------------------------------
// Anbieten und Nachrücken
// ---------------------------------------------------------------------------

interface Versand { benutzer_id: string; platz: string; datum: string; von: string; bis: string; frist: Date | null }
export interface LaufOptionen {
  /** nur diesen Tag prüfen */
  datum?: string;
  /** eigene Sitzung des Auslösers: seine noch offene Platzauswahl (Dialog) blockiert nicht */
  sitzung?: string | null;
  jetzt?: Date;
}

/** der buchbare Abschnitt ab Beginn der Wunschzeit (Mindestdauer, höchstens die gewünschte Länge), wenn er ganz frei ist – sonst null */
function freierAbschnitt(p: Platz, bel: Belegung[], datum: string, von: number, bis: number, j: { datum: string; min: number }): { von: number; bis: number } | null {
  if (geschlossen(p, datum)) return null;
  const ende = von + Math.max(p.dauer_min, Math.min(bis - von, p.dauer_max));
  if (regelnPruefen({ platz: p, datum, von, bis: ende }, false, j) !== null) return null;
  return bel.some((b) => b.platzId === p.id && b.datum === datum && b.von < Math.max(bis, ende) && b.bis > von) ? null : { von, bis: ende };
}

/**
 * Ein Durchgang: abgelaufene Angebote verfallen, dann der Reihe nach je freier Zeit ein Angebot (bzw. kurz vor Buchungsschluss eine
 * Meldung an alle). Je Eintrag eine eigene Transaktion mit Sperre – zwei Läufe zugleich oder eine gleichzeitige Buchung vergeben
 * dieselbe Zeit nicht doppelt. Verschickt wird noch nichts; das Ergebnis sind die Nachrichten.
 */
async function anbieten(db: Db, cfg: Benachrichtigung, o: LaufOptionen): Promise<{ versand: Versand[]; offen: number }> {
  const d = o.jetzt ?? new Date();
  const j = jetzt(d);
  await db`update tco.platz_vormerkung set status = 'VERFALLEN' where status = 'ANGEBOTEN' and angebot_frist <= ${d}`;
  if (cfg.frei === 'aus') return { versand: [], offen: 0 };
  const eintraege = await db`
    select id, benutzer_id::text as benutzer_id, platz_id, jeder_platz, status, datum::text as datum, to_char(von, 'HH24:MI') as von, to_char(bis, 'HH24:MI') as bis,
           angebot_platz_id, to_char(angebot_von, 'HH24:MI') as a_von, to_char(angebot_bis, 'HH24:MI') as a_bis
      from tco.platz_vormerkung
     where status in ('WARTET', 'ANGEBOTEN') and datum >= ${j.datum}::date ${o.datum ? db`and datum = ${o.datum}` : db``}
     order by angelegt, id`;
  if (!eintraege.length) return { versand: [], offen: 0 };
  const plaetze = await plaetzeLesen(db, true);
  const tage = eintraege.map((v) => v.datum as string).sort();
  let bel = await belegungLesen(db, plaetze, tage[0], tage[tage.length - 1], o.sitzung);
  // angebotene Zeit inzwischen anders vergeben (z. B. Platzsperre): das Angebot gilt nicht mehr, der Eintrag wartet weiter
  for (const v of eintraege) {
    if (v.status !== 'ANGEBOTEN') continue;
    if (!bel.some((b) => !b.reserviert && b.platzId === v.angebot_platz_id && b.datum === v.datum && b.von < bisMin(v.a_bis) && b.bis > minuten(v.a_von))) continue;
    await db`update tco.platz_vormerkung set status = 'WARTET', angebot_platz_id = null, angebot_von = null, angebot_bis = null, angebot_frist = null where id = ${v.id} and status = 'ANGEBOTEN'`;
    v.status = 'WARTET';
  }
  const versand: Versand[] = [];
  let offen = 0;
  for (const v of eintraege) {
    if (v.status !== 'WARTET') { offen++; continue; }
    const von = minuten(v.von);
    const bis = bisMin(v.bis);
    if (minutenBis(v.datum, von, j) <= 0) continue;
    offen++;
    const eigen = plaetze.find((p) => p.id === v.platz_id);
    if (!eigen) continue;
    const frei = (b: Belegung[], p: Platz) => freierAbschnitt(p, b, v.datum, von, bis, j);
    for (const p of v.jeder_platz ? [eigen, ...plaetze.filter((x) => x.art === eigen.art && x.id !== eigen.id)] : [eigen]) {
      if (!frei(bel, p)) continue;
      const r = await withChange({ userId: null, username: 'Warteliste', action: 'PLATZ_WARTELISTE', sitzung: o.sitzung ?? null }, async (tx) => {
        await sperren(tx, p.id, v.datum);
        const [noch] = await tx`select 1 from tco.platz_vormerkung where id = ${v.id} and status = 'WARTET' for update`;
        const a = noch ? frei(await belegungLesen(tx, [p], v.datum, v.datum), p) : null;
        if (!a) return null;
        const ich = await empfaengerVon(tx, { benutzer_id: v.benutzer_id, kunde: null }) ? await ichLesen(tx, v.benutzer_id) : null;
        // Zugang gesperrt oder keine Zuordnung mehr: kann nicht buchen
        if (!ich) { await tx`update tco.platz_vormerkung set status = 'VERFALLEN' where id = ${v.id}`; return null; }
        // darf hier gerade nicht buchen (offene Rechnungen, Höchstzahl erreicht): übersprungen, bleibt auf der Liste
        if (await hallenSperre(tx, ich, p.id) || await offenGrenze(tx, ich.benutzerId, p)) return null;
        const f = angebotsFrist(j, { datum: v.datum, min: von }, p.vorlauf_min, { frist: cfg.warteliste_frist, kurz: cfg.warteliste_kurz, alle_stunden: cfg.warteliste_alle_stunden });
        const frist = f && zeitpunkt(f.datum, f.min);
        await tx`update tco.platz_vormerkung set status = ${frist ? 'ANGEBOTEN' : 'GEMELDET'}, gemeldet = now(), angebot_platz_id = ${p.id},
                        angebot_von = ${hhmm(a.von)}, angebot_bis = ${bisText(a.bis)}, angebot_frist = ${frist} where id = ${v.id}`;
        return { a, frist };
      });
      if (!r) continue;
      versand.push({ benutzer_id: v.benutzer_id, platz: p.name, datum: v.datum, von: hhmm(r.a.von), bis: bisText(r.a.bis), frist: r.frist });
      if (r.frist) bel = await belegungLesen(db, plaetze, tage[0], tage[tage.length - 1], o.sitzung);
      break;
    }
  }
  return { versand, offen };
}

async function verschicken(db: Db, cfg: Benachrichtigung, liste: Versand[]): Promise<void> {
  for (const v of liste) {
    const an = await empfaengerVon(db, { benutzer_id: v.benutzer_id, kunde: null });
    if (!an) continue;
    const was = kurz(v.platz, v.datum, v.von, v.bis);
    await senden(db, 'frei', an, v.frist ? {
      betreff: `Für dich reserviert: ${was}`,
      text: `Du bist an der Reihe – bitte bis ${uhrzeit(v.frist)} Uhr buchen.\n${was} ist frei geworden und bis dahin für dich reserviert. Danach bekommt der Nächste auf der Warteliste die Zeit.`
        + '\n\nPasst es dir nicht mehr? Dann lehne das Angebot in „Platz buchen“ bitte ab, damit der Nächste schneller an die Reihe kommt.',
      pfad: `/tco/platz-buchen?datum=${v.datum}`,
    } : {
      betreff: `Platz frei: ${was}`,
      text: `Deine Wunschzeit ist frei geworden: ${was}.\nAlle auf der Warteliste haben diese Nachricht bekommen. Wer zuerst bucht, bekommt den Platz.`,
      pfad: `/tco/platz-buchen?datum=${v.datum}`,
    }, cfg);
  }
}

/** Warteliste prüfen, anbieten und benachrichtigen (nach einem Storno, Job). Ergebnis: angebotene Zeiten, ohne Reservierung Gemeldete, Einträge */
export async function freiPruefen(db: Db, o: LaufOptionen = {}): Promise<{ angeboten: number; gemeldet: number; offen: number }> {
  const cfg = await cfgLesen(db);
  await db`delete from tco.platz_vormerkung where datum < ${jetzt(o.jetzt).datum}::date - 7`;
  const { versand, offen } = await anbieten(db, cfg, o);
  await verschicken(db, cfg, versand);
  const angeboten = versand.filter((v) => v.frist).length;
  return { angeboten, gemeldet: versand.length - angeboten, offen };
}

/**
 * Warteliste vor dem Buchen bzw. Anzeigen auf Stand bringen; die Nachrichten gehen im Hintergrund hinaus. `nurAbgelaufene`: nur wenn
 * gerade ein Angebot abgelaufen ist (Kalender – sonst wäre die Zeit bis zum nächsten Job scheinbar frei).
 */
export async function nachruecken(o: LaufOptionen & { nurAbgelaufene?: boolean } = {}): Promise<void> {
  if (o.nurAbgelaufene) {
    const [f] = await DB`select 1 from tco.platz_vormerkung where status = 'ANGEBOTEN' and angebot_frist <= now() limit 1`;
    if (!f) return;
  }
  const cfg = await cfgLesen(DB);
  const { versand } = await anbieten(DB, cfg, o);
  if (versand.length) still(() => verschicken(DB, cfg, versand));
}

// ---------------------------------------------------------------------------
// Freie Zeit suchen
// ---------------------------------------------------------------------------

export interface SuchEingabe {
  ab: string; tage: number; wochentage: string; zeit_von: string; zeit_bis: string; dauer: number; art: 'ALLE' | 'HALLE' | 'FREI';
}
export interface Treffer { platz_id: number; platz: string; art: string; datum: string; von: string; bis: string }

export const MAX_TREFFER = 40;

/**
 * Freie Zeiten: je Tag und Platz die Anfänge im Raster des Platzes, an denen die Dauer ganz frei ist und alle Regeln
 * (Öffnungszeit, Dauer, Vorlauf) passen. Je Platz und Tag höchstens alle vollen Rasterschritte; sortiert nach Tag und Uhrzeit.
 */
export async function freieZeiten(db: Db, e: SuchEingabe, j = jetzt(), benutzerId?: string): Promise<{ treffer: Treffer[]; mehr: boolean }> {
  if (e.tage < 1 || e.tage > 31) throw new BusinessError('Bitte höchstens 31 Tage durchsuchen.');
  const von = minuten(e.zeit_von);
  const bis = bisMin(e.zeit_bis);
  if (bis <= von) throw new BusinessError('Die Uhrzeit „bis“ liegt vor „ab“.');
  if (bis - von < e.dauer) throw new BusinessError('Der Zeitraum ist kürzer als die gewünschte Dauer.');
  const start = e.ab < j.datum ? j.datum : e.ab;
  const ende = addTage(start, e.tage - 1);
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => e.art === 'ALLE' || p.art === e.art);
  const bel = await belegungLesen(db, plaetze, start, ende, null, benutzerId);
  const treffer: Treffer[] = [];
  for (let d = start; d <= ende; d = addTage(d, 1)) {
    const wt = String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
    if (e.wochentage && !e.wochentage.includes(wt)) continue;
    const tag: Treffer[] = [];
    for (const p of plaetze) {
      if (geschlossen(p, d)) continue;
      const auf = minuten(p.zeit_von);
      // erster Rasterpunkt des Platzes ab der gewünschten Uhrzeit
      for (let m = auf + Math.max(0, Math.ceil((von - auf) / p.raster)) * p.raster; m + e.dauer <= bis; m += p.raster) {
        const s = { platz: p, datum: d, von: m, bis: m + e.dauer };
        if (regelnPruefen(s, false, j)) continue;
        if (bel.some((b) => b.platzId === p.id && b.datum === d && b.von < s.bis && b.bis > s.von)) continue;
        tag.push({ platz_id: p.id, platz: p.name, art: p.art, datum: d, von: hhmm(m), bis: s.bis >= 1440 ? '24:00' : hhmm(s.bis) });
      }
    }
    tag.sort((a, b) => a.von.localeCompare(b.von) || a.platz.localeCompare(b.platz, 'de'));
    treffer.push(...tag);
    if (treffer.length > MAX_TREFFER) break;
  }
  return { treffer: treffer.slice(0, MAX_TREFFER), mehr: treffer.length > MAX_TREFFER };
}
