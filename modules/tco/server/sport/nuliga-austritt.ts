/**
 * nuLiga-Austritte (Sportwart, einmal im Jahr im Januar): ausgetretene Mitglieder gesammelt in nuLiga entfernen.
 *
 *  1. Kandidaten: Austrittsdatum überschritten (höchstens fünf Jahre zurück), noch nicht abgeschlossen
 *     (abgeschlossen = in nuLiga gelöscht, dort nicht gefunden oder von Hand als erledigt markiert).
 *  2. Prüfung: die namentlichen Mannschaftsmeldungen der laufenden und kommenden Saisons des TC Oberthal und der
 *     SG Altenkessel/Oberthal werden von stb.liga.nu gelesen (öffentlich, ohne Anmeldung). Wer gemeldet ist, bleibt.
 *  3. Freigabe: der Sportwart wählt aus und kopiert den Lauf; das Browser-Skript (nuliga-austrittslauf.ts) löscht in nuLiga
 *     die Spiellizenz, beendet die Mitgliedschaft und meldet das Ergebnis mit dem Einmal-Schlüssel des Laufs zurück.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { can } from '../../../../server/src/auth.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql, withChange } from '../../../../server/src/db.js';
import type { Db } from '../verein.js';
import { condense, heute as heuteIso } from '../format.js';
import {
  ABGESCHLOSSEN, ERGEBNIS_TEXT, LISTE_TAGE, bewerten, imLoeschzeitraum, listeAktuell, meldungenAbrufen, type Bewertet, type Ergebnis, type GemeldeterSpieler, type Kandidat,
} from './nuliga-austritt-logik.js';
import { listeLesen } from './nuliga.js';

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');
const leer = (s: unknown) => (s == null ? '' : String(s).trim());

async function holen(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'TC-Oberthal-Vereinsportal' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`nuLiga antwortet mit HTTP ${res.status}.`);
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
  return new TextDecoder(/8859|latin|1252/.test(charset) ? 'windows-1252' : 'utf-8').decode(new Uint8Array(await res.arrayBuffer()));
}

/** Kandidaten aus dem Portal (ohne abgeschlossene) */
export async function kandidatenLesen(db: Db): Promise<Kandidat[]> {
  const rows = await db`
    select m.adrnr, m.vorname, m.nachname, m.geburtsdatum::text as geburtsdatum, m.austritt::text as austritt, m.mitglnrn, a.id_nr,
           r.ergebnis, r.lizenz, r.text, to_char(r.am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am, r.von
      from tco.mitglieder m
      left join tco.mitgliedera a on a.adrnr = m.adrnr
      left join tco.nuliga_austritte r on r.adrnr = m.adrnr
     where m.austritt is not null and m.austritt < current_date and m.austritt >= current_date - interval '5 years'
       and (r.ergebnis is null or not (r.ergebnis = any(${[...ABGESCHLOSSEN]})))
     order by lower(m.nachname), lower(m.vorname), m.adrnr`;
  return rows.map((r) => ({
    adrnr: r.adrnr, nachname: leer(r.nachname), vorname: leer(r.vorname), geburtsdatum: r.geburtsdatum, austritt: r.austritt,
    id_nr: leer(r.id_nr) || null, mitglnrn: leer(r.mitglnrn),
    letztes: r.ergebnis ? { ergebnis: r.ergebnis as Ergebnis, lizenz: r.lizenz, text: r.text, am: r.am, von: r.von } : null,
  }));
}

/** Ergebnisse der letzten 13 Monate (Protokoll) */
export async function protokollLesen(db: Db) {
  const rows = await db`
    select r.adrnr, m.vorname, m.nachname, m.austritt::text as austritt, r.ergebnis, r.lizenz, r.text, r.von,
           to_char(r.am at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as am
      from tco.nuliga_austritte r left join tco.mitglieder m on m.adrnr = r.adrnr
     where r.am >= now() - interval '13 months'
     order by r.am desc, lower(m.nachname)`;
  return rows.map((r) => ({
    adrnr: r.adrnr, name: condense(`${leer(r.nachname)}, ${leer(r.vorname)}`), austritt: r.austritt, ergebnis: r.ergebnis as Ergebnis,
    ergebnisText: ERGEBNIS_TEXT[r.ergebnis as Ergebnis] ?? r.ergebnis, lizenz: r.lizenz, text: r.text, von: r.von, am: r.am,
  }));
}

export interface Vorschau {
  heute: string; zeitraum: boolean; personen: Bewertet[]; listen: string[]; fehler: string | null;
  /** gespeicherte nuLiga-Mitgliederliste aus Spielerdaten: Stand, Anzahl Personen, ob sie ausgewertet wurde */
  mitgliederliste: { stand: string; anzahl: number; aktuell: boolean; tage: number } | null;
  anzahl: { gesamt: number; bereit: number; ohne_id: number; gemeldet: number; zeitraum: number; nicht_in_nuliga: number };
}

/** Kandidaten bewerten; sind die Meldelisten nicht lesbar, ist nichts auswählbar (Sicherheit vor Bequemlichkeit) */
export async function vorschau(db: Db, heute = heuteIso(), lesen?: (url: string) => Promise<string>): Promise<Vorschau> {
  const kandidaten = await kandidatenLesen(db);
  let gemeldet: GemeldeterSpieler[] = [], listen: string[] = [], fehler: string | null = null;
  if (kandidaten.length) {
    try { ({ spieler: gemeldet, listen } = await meldungenAbrufen(heute, lesen ?? holen)); } catch (e) { fehler = `Meldelisten aus nuLiga nicht lesbar: ${(e as Error).message}`; }
  }
  const liste = await listeLesen(db);
  const personen = bewerten(kandidaten, gemeldet, heute, liste).map((p) => (fehler ? { ...p, auswaehlbar: false } : p));
  const n = (s: string) => personen.filter((p) => p.status === s).length;
  return {
    heute, zeitraum: imLoeschzeitraum(heute), personen, listen, fehler,
    mitgliederliste: liste ? { stand: liste.stand, anzahl: liste.personen.length, aktuell: listeAktuell(liste.stand, heute), tage: LISTE_TAGE } : null,
    anzahl: { gesamt: personen.length, bereit: n('bereit'), ohne_id: n('ohne_id'), gemeldet: n('gemeldet'), zeitraum: n('zeitraum'), nicht_in_nuliga: n('nicht_in_nuliga') },
  };
}

export interface AustrittsLauf {
  typ: 'tco-austrittslauf'; v: 1; token: string; rueckmeldung: string; gueltig_bis: string;
  personen: { adrnr: string; nachname: string; vorname: string; geburtsdatum: string | null; id_nr: string | null }[];
}

/** Lauf anlegen: nur auswählbare Personen der frischen Vorschau; Einmal-Schlüssel zwei Tage gültig */
export async function laufAnlegen(tx: Db, v: Vorschau, adrnrs: string[], wer: { id: string | null; name: string }, portal: string): Promise<AustrittsLauf> {
  if (v.fehler) throw new BusinessError(v.fehler);
  if (!v.zeitraum) throw new BusinessError('nuLiga nimmt Lizenzlöschungen nur vom 1. Dezember bis 15. März an – bitte in diesem Zeitraum (am besten im Januar) ausführen.');
  const wahl = [...new Set(adrnrs)];
  const personen = wahl.map((a) => v.personen.find((p) => p.adrnr === a));
  const fehlt = personen.findIndex((p) => !p);
  if (fehlt >= 0) throw new BusinessError('Mindestens eine ausgewählte Person ist kein offener Kandidat mehr – bitte neu prüfen.');
  const weg = personen.filter((p) => p!.status === 'nicht_in_nuliga');
  if (weg.length) throw new BusinessError(`${condense(`${weg[0]!.nachname}, ${weg[0]!.vorname}`)}: steht nicht mehr in der nuLiga-Mitgliederliste – bitte als erledigt markieren statt in den Lauf zu nehmen.`);
  const gesperrt = personen.filter((p) => !p!.auswaehlbar);
  if (gesperrt.length) throw new BusinessError(`${condense(`${gesperrt[0]!.nachname}, ${gesperrt[0]!.vorname}`)}: ${gesperrt[0]!.meldung ? `gemeldet (${gesperrt[0]!.meldung})` : 'nicht freigebbar'} – bitte abwählen.`);
  if (personen.length > 300) throw new BusinessError('Höchstens 300 Personen je Lauf.');
  const token = randomBytes(24).toString('base64url');
  const [l] = await tx`insert into tco.nuliga_austritt_laeufe (token_hash, adrnrs, erstellt_von_id, erstellt_von, gueltig_bis)
                       values (${sha256(token)}, ${wahl}::text[], ${wer.id}, ${wer.name}, now() + interval '2 days') returning gueltig_bis::text`;
  await tx`delete from tco.nuliga_austritt_laeufe where gueltig_bis < now() - interval '7 days'`;
  return {
    typ: 'tco-austrittslauf', v: 1, token, rueckmeldung: `${portal}/api/m/tco/sport/nuliga-austritte/rueckmeldung`, gueltig_bis: l.gueltig_bis,
    personen: personen.map((p) => ({ adrnr: p!.adrnr, nachname: p!.nachname, vorname: p!.vorname, geburtsdatum: p!.geburtsdatum, id_nr: p!.id_nr })),
  };
}

export type Rueckmeldung = Exclude<Ergebnis, 'erledigt'>;
/** Rückmeldung des Browser-Skripts – ohne Anmeldung, nur mit dem Einmal-Schlüssel; im Namen dessen, der den Lauf angelegt hat */
export async function rueckmeldungVerarbeiten(token: string, adrnr: string, ergebnis: Rueckmeldung, lizenz: string | null, text: string): Promise<string> {
  const [l] = await sql`
    select erstellt_von_id::text as uid, erstellt_von from tco.nuliga_austritt_laeufe
     where token_hash = ${sha256(token)} and gueltig_bis > now() and ${adrnr} = any(adrnrs)`;
  if (!l) throw new BusinessError('Der Austrittslauf ist abgelaufen oder gehört nicht zu diesem Mitglied – bitte im Portal neu kopieren.', 403);
  const wer = `${l.erstellt_von} (nuLiga-Austrittslauf)`;
  return withChange({ userId: l.uid ?? null, username: wer, sitzung: null, action: 'NULIGA_AUSTRITT', reason: ergebnis }, async (tx) => {
    await tx`insert into tco.nuliga_austritte (adrnr, ergebnis, lizenz, text, von) values (${adrnr}, ${ergebnis}, ${lizenz}, ${condense(text).slice(0, 300) || null}, ${wer})
             on conflict (adrnr) do update set ergebnis = excluded.ergebnis, lizenz = excluded.lizenz, text = excluded.text, am = now(), von = excluded.von`;
    return ERGEBNIS_TEXT[ergebnis];
  });
}

/** von Hand als erledigt markieren (z. B. in nuLiga selbst entfernt) bzw. das Ergebnis zurücksetzen (wieder Kandidat) */
export async function markieren(tx: Db, adrnrs: string[], erledigt: boolean, wer: string): Promise<string> {
  const ids = [...new Set(adrnrs)];
  const da = await tx`select adrnr from tco.mitglieder where adrnr = any(${ids}) and austritt is not null`;
  if (da.length !== ids.length) throw new BusinessError('Mindestens ein Mitglied wurde nicht gefunden oder ist nicht ausgetreten – bitte neu laden.');
  if (erledigt) {
    for (const a of ids) {
      await tx`insert into tco.nuliga_austritte (adrnr, ergebnis, text, von) values (${a}, 'erledigt', 'von Hand als erledigt markiert', ${wer})
               on conflict (adrnr) do update set ergebnis = 'erledigt', lizenz = null, text = excluded.text, am = now(), von = excluded.von`;
    }
    return `${ids.length} als erledigt markiert.`;
  }
  await tx`delete from tco.nuliga_austritte where adrnr = any(${ids})`;
  return `${ids.length} zurückgesetzt – wieder offen.`;
}

/**
 * Arbeitsvorrat (Sportwart): vom 1. Januar bis 15. März, solange ausgetretene Mitglieder noch nicht in nuLiga entfernt sind.
 * Aus dem Portal berechnet (ohne Abruf der Meldelisten); verschwindet, wenn alle abgeschlossen sind.
 */
export async function aufgaben(db: Db, req: FastifyRequest): Promise<Aufgabe[]> {
  if (!can(req, 'tco.nuligaaustritt:execute')) return [];
  const h = heuteIso();
  if (h.slice(5, 10) > '03-15') return [];
  const k = await kandidatenLesen(db);
  if (!k.length) return [];
  const offen = k.filter((x) => !x.letztes || x.letztes.ergebnis === 'uebersprungen' || x.letztes.ergebnis === 'fehler').length;
  return [{
    key: 'NULIGA_AUSTRITT', bereich: 'Sportwart', icon: 'employee-rejections', state: 'Information',
    titel: `${k.length} ausgetretene Mitglieder in nuLiga entfernen`,
    text: `${offen} noch nicht versucht, ${k.length - offen} vorgemerkt oder gemeldet. Sport → Spielerdaten (nuLiga) → Austritte: prüfen, freigeben, dann in nuLiga den Austrittslauf starten (bis 15.03.).`,
    datum: `${h.slice(0, 4)}-01-01`, pfad: '/tco/spielerdaten?sicht=austritte',
  }];
}

