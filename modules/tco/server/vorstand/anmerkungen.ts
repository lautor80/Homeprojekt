/**
 * Themenparkplatz – Anmerkungen: unveränderlicher Verlauf je Thema (und Schritt).
 *
 *  - Jede Anmerkung ist eine eigene Zeile in tco.vs_anmerkungen. Zeitpunkt (Uhr der Datenbank) und Hash-Kette setzt ein
 *    Trigger; ändern oder löschen verweigert die Datenbank (Migration 160). Die Anwendung bietet dafür auch keine Route an.
 *  - Name im Klartext und Benutzer-Id kommen aus der Anmeldung (bzw. beim Link aus dem Schritt), nie aus der Anfrage.
 *  - Korrektur und Rücknahme sind neue Zeilen mit Bezug auf die ursprüngliche; die ursprüngliche bleibt sichtbar.
 *  - Sichtbarkeit: INTERN nur Vorstand, GETEILT auch für Helfer – für den Helfer nur Anmerkungen zum Thema allgemein und
 *    zu seinen eigenen Schritten. Anmerkungen von Helfern sind immer geteilt.
 *  - SYSTEM: Einträge, die die Anwendung selbst schreibt (Statuswechsel, neuer Verantwortlicher, Termin, Abschluss).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { bezuege, fuerHelferSichtbar, type AnmerkungArt, type Sichtbarkeit } from './schritte-regeln.js';

export interface Anmerkung {
  id: number; thema_id: number; schritt_id: number | null; schritt_titel: string | null;
  art: AnmerkungArt; sichtbarkeit: Sichtbarkeit; text: string; bezug_id: number | null; weg: 'PORTAL' | 'LINK' | 'SYSTEM';
  erstellt_am: string; erstellt_von: string;
  /** zurückgenommen (durch eine spätere Rücknahme) bzw. Ids der Korrekturen dazu */
  zurueckgenommen: boolean; korrekturen: number[];
  /** darf der Leser sie zurücknehmen (eigene, noch nicht zurückgenommen) */
  eigene: boolean;
}

export interface Wer { name: string; userId: string | null; adrnr?: string | null }

const zeit = (z: unknown) => new Date(z as string).toISOString();

/**
 * Anmerkungen eines Themas, chronologisch. helfer: nur, was dieser Helfer sehen darf (geteilt, Thema allgemein oder seine Schritte).
 */
export async function anmerkungenLesen(db: Db, themaId: number, o: { helfer?: { schritte: number[] }; nurGeteilt?: boolean; userId?: string | null } = {}): Promise<Anmerkung[]> {
  const rows = await db`
    select a.id, a.thema_id, a.schritt_id, s.titel as schritt_titel, a.art, a.sichtbarkeit, a.text, a.bezug_id, a.weg, a.erstellt_am, a.erstellt_von, a.erstellt_von_user
      from tco.vs_anmerkungen a left join tco.vs_schritte s on s.id = a.schritt_id
     where a.thema_id = ${themaId}
     order by a.erstellt_am, a.id`;
  const b = bezuege(rows.map((r) => ({ id: Number(r.id), art: r.art as AnmerkungArt, bezug_id: r.bezug_id == null ? null : Number(r.bezug_id) })));
  const alle = rows.map((r): Anmerkung => {
    const id = Number(r.id);
    return {
      id, thema_id: Number(r.thema_id), schritt_id: r.schritt_id == null ? null : Number(r.schritt_id), schritt_titel: (r.schritt_titel as string) ?? null,
      art: r.art as AnmerkungArt, sichtbarkeit: r.sichtbarkeit as Sichtbarkeit, text: r.text as string, bezug_id: r.bezug_id == null ? null : Number(r.bezug_id),
      weg: r.weg as Anmerkung['weg'], erstellt_am: zeit(r.erstellt_am), erstellt_von: r.erstellt_von as string,
      zurueckgenommen: b.zurueckgenommen.has(id), korrekturen: b.korrekturen.get(id) ?? [],
      eigene: !!o.userId && r.erstellt_von_user === o.userId && r.art !== 'SYSTEM' && r.art !== 'RUECKNAHME' && !b.zurueckgenommen.has(id),
    };
  });
  // nurGeteilt: nur Geteiltes (z. B. für Wege ohne Anmeldung)
  if (o.nurGeteilt) return alle.filter((a) => a.sichtbarkeit === 'GETEILT');
  return o.helfer ? alle.filter((a) => fuerHelferSichtbar(a, o.helfer!.schritte)) : alle;
}

export interface AnmerkungNeu {
  thema_id: number; schritt_id?: number | null; art?: AnmerkungArt; sichtbarkeit: Sichtbarkeit; text: string; bezug_id?: number | null;
  weg?: 'PORTAL' | 'LINK' | 'SYSTEM';
}

/** Anmerkung anfügen – Zeitpunkt und Hash setzt die Datenbank */
export async function anmerkungAnlegen(tx: Db, e: AnmerkungNeu, wer: Wer): Promise<number> {
  const text = e.text.replace(/\r\n/g, '\n').trim();
  if (!text) throw new BusinessError('Bitte einen Text für die Anmerkung angeben.');
  if (text.length > 10_000) throw new BusinessError('Die Anmerkung ist zu lang (höchstens 10.000 Zeichen).');
  const art = e.art ?? 'NOTIZ';
  if (e.schritt_id) {
    const [s] = await tx`select 1 from tco.vs_schritte where id = ${e.schritt_id} and thema_id = ${e.thema_id}`;
    if (!s) throw new BusinessError('Der Schritt gehört nicht zu diesem Thema.');
  }
  if (art === 'KORREKTUR' || art === 'RUECKNAHME') {
    if (!e.bezug_id) throw new BusinessError('Bitte die Anmerkung angeben, auf die sich das bezieht.');
    const [b] = await tx`select id, art, erstellt_von_user, schritt_id, sichtbarkeit from tco.vs_anmerkungen where id = ${e.bezug_id} and thema_id = ${e.thema_id}`;
    if (!b) throw new BusinessError('Die Anmerkung gibt es in diesem Thema nicht.', 404);
    if (b.art === 'SYSTEM' || b.art === 'RUECKNAHME') throw new BusinessError('Systemeinträge und Rücknahmen lassen sich nicht korrigieren oder zurücknehmen.');
    if (art === 'RUECKNAHME') {
      if (!wer.userId || b.erstellt_von_user !== wer.userId) throw new BusinessError('Zurücknehmen kann nur, wer die Anmerkung geschrieben hat – sonst bitte eine Korrektur erfassen.', 403);
      const [schon] = await tx`select 1 from tco.vs_anmerkungen where bezug_id = ${e.bezug_id} and art = 'RUECKNAHME'`;
      if (schon) throw new BusinessError('Die Anmerkung ist bereits zurückgenommen.');
    }
    // Korrektur und Rücknahme gehören zum selben Schritt und sind mindestens so sichtbar wie das Original
    e = { ...e, schritt_id: (b.schritt_id as number | null) ?? null, sichtbarkeit: b.sichtbarkeit === 'GETEILT' ? 'GETEILT' : e.sichtbarkeit };
  } else if (e.bezug_id) {
    throw new BusinessError('Nur Korrektur und Rücknahme beziehen sich auf eine Anmerkung.');
  }
  const [r] = await tx`
    insert into tco.vs_anmerkungen (thema_id, schritt_id, art, sichtbarkeit, text, bezug_id, weg, erstellt_von, erstellt_von_user, adrnr)
    values (${e.thema_id}, ${e.schritt_id ?? null}, ${art}, ${e.sichtbarkeit}, ${text}, ${e.bezug_id ?? null}, ${e.weg ?? 'PORTAL'},
            ${wer.name}, ${wer.userId}, ${wer.adrnr ?? null})
    returning id`;
  return Number(r.id);
}

/** Systemeintrag (Statuswechsel, Zuweisung, Abschluss …) */
export function systemEintrag(tx: Db, themaId: number, text: string, wer: Wer, o: { schritt_id?: number | null; sichtbarkeit?: Sichtbarkeit; weg?: 'PORTAL' | 'LINK' | 'SYSTEM' } = {}) {
  return anmerkungAnlegen(tx, { thema_id: themaId, schritt_id: o.schritt_id ?? null, art: 'SYSTEM', sichtbarkeit: o.sichtbarkeit ?? 'INTERN', text, weg: o.weg ?? 'PORTAL' }, wer);
}

/**
 * Hash-Kette eines Themas prüfen: Jede Zeile muss den Hash ihres Vorgängers tragen und ihr eigener Hash muss zum Inhalt passen.
 * Ergebnis: ok, Anzahl und – bei einem Bruch – die erste Anmerkung, ab der etwas nicht stimmt.
 */
export async function verlaufPruefen(db: Db, themaId: number): Promise<{ ok: boolean; anzahl: number; fehler_ab: number | null }> {
  const rows = await db`
    select a.id, a.vorgaenger, a.hash, tco.vs_anmerkung_hash(a) as soll,
           coalesce(lag(a.hash) over (order by a.erstellt_am, a.id), '') as vorher
      from tco.vs_anmerkungen a where a.thema_id = ${themaId}
     order by a.erstellt_am, a.id`;
  const bruch = rows.find((r) => r.hash !== r.soll || r.vorgaenger !== r.vorher);
  return { ok: !bruch, anzahl: rows.length, fehler_ab: bruch ? Number(bruch.id) : null };
}

/** Gibt es zu einem Thema schon Anmerkungen? (dann kein Löschen mehr) */
export async function hatAnmerkungen(db: Db, themaId: number): Promise<boolean> {
  const [r] = await db`select 1 from tco.vs_anmerkungen where thema_id = ${themaId} limit 1`;
  return !!r;
}
