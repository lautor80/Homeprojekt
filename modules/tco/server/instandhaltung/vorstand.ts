/**
 * „An den Vorstand geben“ (Zusammenspiel, Punkt 8): aus einer Schadensmeldung wird ein Thema im Themenparkplatz – mit Text,
 * Fotos (vorher), Ressort und voraussichtlichem Betrag. Die Meldung merkt sich das Thema und zeigt dessen Stand; im Verlauf
 * der Meldung steht der Schritt (auch für den Melder sichtbar). Das Thema ist ein ganz normales Thema.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, dat } from '../format.js';
import { themaAnlageAnlegen, themaAnlegen, themenLesen } from '../vorstand/themen.js';
import { AUSWIRKUNG, type Auswirkung } from './regeln.js';
import { fotosMitDaten, kopfLesen, protokoll, type Ich } from './logik.js';

export interface VorstandThemaKurz { id: number; titel: string; stand_text: string; ressort: string | null; eingereicht: string; sitzung: { id: number; nr: string } | null }

/** Thema zur Meldung (für die Anzeige „Beim Vorstand“); null = nicht übergeben oder Thema gelöscht */
export async function vorstandZurMeldung(db: Db, meldungId: number, stichtag: string): Promise<VorstandThemaKurz | null> {
  const [m] = await db`select thema_id from tco.ih_meldung where id = ${meldungId}`;
  if (!m?.thema_id) return null;
  const [t] = await themenLesen(db, { ids: [Number(m.thema_id)], stichtag });
  return t ? { id: t.id, titel: t.titel, stand_text: t.stand_text, ressort: t.ressort?.name ?? null, eingereicht: t.erstellt_am.slice(0, 10), sitzung: t.sitzung ? { id: t.sitzung.id, nr: t.sitzung.nr } : null } : null;
}

/** Ressort-Vorschlag: das aktive Ressort, dessen Name im Namen der Kategorie oder des Orts vorkommt – sonst „Anlage“/„Technik“, falls es eines gibt */
export async function ressortVorschlag(db: Db, m: { kategorie: string; anlage: string; gruppe: string | null }): Promise<number | null> {
  const rs = await db`select id, name from tco.vs_ressorts where aktiv order by position, id`;
  const text = `${m.kategorie} ${m.anlage} ${m.gruppe ?? ''}`.toLowerCase();
  const r = rs.find((x) => text.includes(String(x.name).toLowerCase())) ?? rs.find((x) => /anlage|platz|technik|haus/i.test(String(x.name)));
  return r ? Number(r.id) : null;
}

export async function anDenVorstand(tx: Db, meldungId: number, e: { titel?: string | null; ressort_id?: number | null; betrag?: number | null }, ich: Ich, heute: string): Promise<{ thema_id: number; titel: string }> {
  const m = await kopfLesen(tx, meldungId);
  const [alt] = await tx`select m.thema_id from tco.ih_meldung m join tco.vs_themen th on th.id = m.thema_id where m.id = ${meldungId} for update of m`;
  if (alt?.thema_id) throw new BusinessError('Die Meldung liegt schon beim Vorstand – das Thema steht an der Meldung.');
  const titel = (e.titel?.trim() || `${m.kategorie}: ${m.anlage}`).slice(0, 200);
  const beschreibung = [
    `Aus der Schadensmeldung ${m.nummer} vom ${dat(String(m.eingang instanceof Date ? m.eingang.toISOString() : m.eingang).slice(0, 10))}, gemeldet von ${m.melder_name}.`,
    `Wo: ${m.gruppe ? `${m.gruppe} · ` : ''}${m.anlage} · ${m.kategorie} · ${AUSWIRKUNG[m.auswirkung as Auswirkung] ?? m.auswirkung}`,
    '', String(m.beschreibung),
  ].join('\n');
  const wer = { name: ich.name, userId: ich.id };
  const themaId = await themaAnlegen(tx, { titel, beschreibung, prioritaet: m.auswirkung === 'SICHERHEIT' ? 1 : 2, von: heute, bis: addTage(heute, 30),
    ressort_id: e.ressort_id ?? null, betrag: e.betrag ?? (m.kosten as number | null) ?? null }, wer);
  // Fotos „vorher“ als Anlagen des Themas (Kopie – die Fotos der Meldung werden nach der Frist gelöscht)
  for (const f of (await fotosMitDaten(tx, meldungId)).filter((x) => x.art === 'VORHER').slice(0, 6)) {
    await themaAnlageAnlegen(tx, themaId, { dateiname: f.name, mime: f.mime, inhalt: f.daten }, { ...wer, alle: true });
  }
  await tx`update tco.ih_meldung set thema_id = ${themaId}, geaendert_am = now(), geaendert_von = ${ich.name} where id = ${meldungId}`;
  await protokoll(tx, meldungId, ich, 'VORSTAND', `An den Vorstand gegeben: Thema „${titel}“ im Themenparkplatz`, { fuerMelder: true });
  return { thema_id: themaId, titel };
}
