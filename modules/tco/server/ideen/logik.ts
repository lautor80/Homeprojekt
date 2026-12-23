/**
 * Ideenbox (Issue #809): Daten und Abläufe.
 *
 * Anonymität: Der Einreicher steht nur in tco.idee_einreicher – die API gibt ihn nie heraus (weder Name noch Benutzer),
 * nur das Kennzeichen „mein“ für den Einreicher selbst. Anonyme Ideen legt die Route ohne Änderungsbeleg an.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, condense, heute } from '../format.js';
import { fotoLesen } from '../instandhaltung/regeln.js';
import { themaAnlegen } from '../vorstand/themen.js';
import { aenderungGesperrt, einreicherAnzeige, KATEGORIEN, sortieren, standFehler, STATUS, type Kategorie, type Sortierung, type Status } from './regeln.js';

export interface Wer { id: string | null; name: string }

export interface Idee {
  id: number; titel: string; text: string; kategorie: Kategorie; kategorie_text: string; anonym: boolean; einreicher: string;
  status: Status; status_text: string; begruendung: string | null; stimmen: number; ich_gestimmt: boolean; mein: boolean; foto: boolean;
  eingereicht_am: string; bearbeitet_am: string | null;
  /** eigene Idee, auf die der Vorstand noch nicht reagiert hat: ändern und löschen erlaubt */
  aenderbar: boolean;
  antworten: { id: number; text: string; von: string; am: string }[];
  thema_id: number | null; ausgeblendet: boolean; ausgeblendet_grund: string | null;
  /** nur Vorstand */
  verlauf?: { am: string; von: string; aktion: string; text: string }[];
}

export interface IdeeNeu { titel: string; text: string; kategorie: Kategorie; anonym: boolean; foto?: { name: string; data: string } | null }
/** Ändern: ohne „anonym“ (bleibt, wie eingereicht); foto fehlt = unverändert, null = entfernen */
export type IdeeAenderung = Omit<IdeeNeu, 'anonym'>;

function eingabePruefen(d: IdeeAenderung) {
  const titel = condense(d.titel), text = d.text.trim();
  if (titel.length < 3) throw new BusinessError('Bitte einen kurzen Titel angeben.');
  if (text.length < 3) throw new BusinessError('Bitte die Idee kurz beschreiben.');
  let foto: { mime: string; daten: Buffer } | null = null;
  if (d.foto) { try { foto = fotoLesen(d.foto.data); } catch (e) { throw new BusinessError((e as Error).message); } }
  return { titel, text, foto };
}

export async function einreichen(tx: Db, d: IdeeNeu, wer: Wer): Promise<{ id: number; text: string }> {
  if (!wer.id) throw new BusinessError('Bitte anmelden.', 401);
  const { titel, text, foto } = eingabePruefen(d);
  const [i] = await tx`insert into tco.idee (titel, text, kategorie, anonym, einreicher_name, foto_mime, foto)
                       values (${titel}, ${text}, ${d.kategorie}, ${d.anonym}, ${d.anonym ? null : wer.name}, ${foto?.mime ?? null}, ${foto?.daten ?? null}) returning id`;
  await tx`insert into tco.idee_einreicher (idee_id, user_id) values (${i.id}, ${wer.id})`;
  await tx`insert into tco.idee_verlauf (idee_id, von, aktion, text) values (${i.id}, ${d.anonym ? 'anonym' : wer.name}, 'EINGANG', 'Idee eingereicht')`;
  return { id: Number(i.id), text: d.anonym ? 'Danke! Deine Idee ist anonym eingereicht – unter „Meine Ideen“ siehst nur du, dass sie von dir ist.' : 'Danke! Deine Idee ist eingereicht.' };
}

/** Eigene Idee zum Ändern oder Löschen sperren; fremde Ideen gibt es hier nicht (404) */
async function eigeneSperren(tx: Db, id: number, wer: Wer) {
  if (!wer.id) throw new BusinessError('Bitte anmelden.', 401);
  const i = await ideeSperren(tx, id);
  const [e] = await tx`select 1 as da from tco.idee_einreicher where idee_id = ${id} and user_id = ${wer.id}`;
  if (!e) throw new BusinessError('Idee nicht gefunden.', 404);
  const [n] = await tx`select count(*)::int as n from tco.idee_antwort where idee_id = ${id}`;
  const grund = aenderungGesperrt({ ...i, antworten: Number(n.n) });
  if (grund) throw new BusinessError(grund, 409);
  return i;
}

/** Der frühere Wortlaut bleibt im Verlauf (sieht nur der Vorstand); Stimmen bleiben, alle sehen „bearbeitet am“ */
export async function aendern(tx: Db, id: number, d: IdeeAenderung, wer: Wer): Promise<string> {
  const i = await eigeneSperren(tx, id, wer);
  const { titel, text, foto } = eingabePruefen(d);
  const vorher: string[] = [];
  if (titel !== i.titel) vorher.push(`Titel vorher: „${i.titel}“`);
  if (d.kategorie !== i.kategorie) vorher.push(`Kategorie vorher: ${KATEGORIEN[i.kategorie]}`);
  if (text !== i.text) vorher.push(`Text vorher: „${i.text}“`);
  if (foto) vorher.push(i.foto ? 'Foto ersetzt' : 'Foto ergänzt');
  else if (d.foto === null && i.foto) vorher.push('Foto entfernt');
  if (!vorher.length) return 'Unverändert.';
  await tx`update tco.idee set titel = ${titel}, text = ${text}, kategorie = ${d.kategorie}, bearbeitet_am = now() where id = ${id}`;
  if (d.foto !== undefined) await tx`update tco.idee set foto_mime = ${foto?.mime ?? null}, foto = ${foto?.daten ?? null} where id = ${id}`;
  await verlauf(tx, id, { id: null, name: i.anonym ? 'anonym' : wer.name }, 'BEARBEITET', `Vom Einreicher bearbeitet. ${vorher.join(' · ')}`);
  return 'Deine Idee ist geändert.';
}

/** Löschen samt Stimmen und Verlauf */
export async function loeschen(tx: Db, id: number, wer: Wer): Promise<string> {
  await eigeneSperren(tx, id, wer);
  await tx`delete from tco.idee where id = ${id}`;
  return 'Deine Idee ist gelöscht.';
}

/** für die Route: anonyme Ideen ändern und löschen ohne Änderungsbeleg der Person */
export async function istAnonym(db: Db, id: number): Promise<boolean> {
  const [i] = await db`select anonym from tco.idee where id = ${id}`;
  if (!i) throw new BusinessError('Idee nicht gefunden.', 404);
  return !!i.anonym;
}

/** Liste: Mitglieder ohne ausgeblendete (außer den eigenen), der Vorstand alle mit Verlauf */
export async function listeLesen(db: Db, o: { benutzer: string | null; vorstand: boolean; sortierung?: Sortierung }): Promise<Idee[]> {
  const rows = await db`
    select i.id, i.titel, i.text, i.kategorie, i.anonym, i.einreicher_name, i.status, i.begruendung, i.thema_id, i.ausgeblendet, i.ausgeblendet_grund,
           i.foto is not null as foto, i.eingereicht_am, i.bearbeitet_am,
           (select count(*)::int from tco.idee_stimme s where s.idee_id = i.id) as stimmen,
           exists (select 1 from tco.idee_stimme s where s.idee_id = i.id and s.user_id = ${o.benutzer}) as ich_gestimmt,
           exists (select 1 from tco.idee_einreicher e where e.idee_id = i.id and e.user_id = ${o.benutzer}) as mein
      from tco.idee i order by i.id`;
  const sicht = rows.filter((r) => o.vorstand || !r.ausgeblendet || r.mein);
  const ids = sicht.map((r) => Number(r.id));
  const antworten = ids.length ? await db`select id, idee_id, text, von, am from tco.idee_antwort where idee_id = any(${ids}::int[]) order by am, id` : [];
  const verlauf = o.vorstand && ids.length ? await db`select idee_id, am, von, aktion, text from tco.idee_verlauf where idee_id = any(${ids}::int[]) order by am, id` : [];
  const jeIdee = (id: number) => antworten.filter((a) => Number(a.idee_id) === id);
  const liste: Idee[] = sicht.map((r) => ({
    id: Number(r.id), titel: r.titel, text: r.text, kategorie: r.kategorie, kategorie_text: KATEGORIEN[r.kategorie as Kategorie], anonym: !!r.anonym,
    einreicher: einreicherAnzeige({ anonym: !!r.anonym, einreicher_name: r.einreicher_name }), status: r.status, status_text: STATUS[r.status as Status],
    begruendung: r.begruendung ?? null, stimmen: Number(r.stimmen), ich_gestimmt: !!r.ich_gestimmt, mein: !!r.mein, foto: !!r.foto,
    eingereicht_am: new Date(r.eingereicht_am).toISOString(), thema_id: r.thema_id ?? null, ausgeblendet: !!r.ausgeblendet, ausgeblendet_grund: r.ausgeblendet_grund ?? null,
    bearbeitet_am: r.bearbeitet_am ? new Date(r.bearbeitet_am).toISOString() : null,
    aenderbar: !!r.mein && !aenderungGesperrt({ status: r.status, thema_id: r.thema_id, ausgeblendet: r.ausgeblendet, antworten: jeIdee(Number(r.id)).length }),
    antworten: jeIdee(Number(r.id)).map((a) => ({ id: Number(a.id), text: a.text, von: a.von, am: new Date(a.am).toISOString() })),
    ...(o.vorstand ? { verlauf: verlauf.filter((v) => Number(v.idee_id) === Number(r.id)).map((v) => ({ am: new Date(v.am).toISOString(), von: v.von, aktion: v.aktion, text: v.text })) } : {}),
  }));
  return sortieren(liste, o.sortierung ?? 'datum');
}

async function ideeSperren(tx: Db, id: number) {
  const [i] = await tx<{ id: number; titel: string; text: string; kategorie: Kategorie; status: Status; anonym: boolean; einreicher_name: string | null; thema_id: number | null; ausgeblendet: boolean; foto_mime: string | null; foto: Buffer | null }[]>`
    select id, titel, text, kategorie, status, anonym, einreicher_name, thema_id, ausgeblendet, foto_mime, foto from tco.idee where id = ${id} for update`;
  if (!i) throw new BusinessError('Idee nicht gefunden.', 404);
  return i;
}
async function verlauf(tx: Db, id: number, wer: Wer, aktion: string, text: string) {
  await tx`insert into tco.idee_verlauf (idee_id, von, aktion, text) values (${id}, ${wer.name}, ${aktion}, ${text})`;
  await tx`update tco.idee set geaendert_am = now() where id = ${id}`;
}
/** Benutzer des Einreichers – nur für Nachrichten, nie in einer Antwort der API */
export async function einreicherBenutzer(db: Db, id: number): Promise<string | null> {
  const [e] = await db`select user_id from tco.idee_einreicher where idee_id = ${id}`;
  return (e?.user_id as string) ?? null;
}

/** „Daumen hoch“: eine Stimme je Mitglied und Idee, zurücknehmbar (ohne Änderungsbeleg) */
export async function stimmen(tx: Db, id: number, benutzer: string | null, an: boolean): Promise<number> {
  if (!benutzer) throw new BusinessError('Bitte anmelden.', 401);
  const [i] = await tx`select ausgeblendet, status from tco.idee where id = ${id}`;
  if (!i || i.ausgeblendet) throw new BusinessError('Idee nicht gefunden.', 404);
  if (an) await tx`insert into tco.idee_stimme (idee_id, user_id) values (${id}, ${benutzer}) on conflict do nothing`;
  else await tx`delete from tco.idee_stimme where idee_id = ${id} and user_id = ${benutzer}`;
  const [n] = await tx`select count(*)::int as n from tco.idee_stimme where idee_id = ${id}`;
  return Number(n.n);
}

export async function fotoLesenDb(db: Db, id: number, vorstand: boolean) {
  const [i] = await db`select foto_mime, foto, ausgeblendet from tco.idee where id = ${id}`;
  if (!i?.foto || (i.ausgeblendet && !vorstand)) throw new BusinessError('Foto nicht gefunden.', 404);
  return { mime: i.foto_mime as string, daten: i.foto as Buffer };
}

// ---------------------------------------------------------------- Vorstand

/** In ein Thema des Themenparkplatzes umwandeln (Text, Foto, Stimmenzahl, Kategorie) – die Idee bleibt verknüpft, Stand „im Vorstand“ */
export async function inThema(tx: Db, id: number, wer: Wer): Promise<{ text: string; thema_id: number; nachricht: string }> {
  const i = await ideeSperren(tx, id);
  if (i.thema_id) throw new BusinessError('Die Idee ist schon ein Thema im Themenparkplatz.');
  const [n] = await tx`select count(*)::int as n from tco.idee_stimme where idee_id = ${id}`;
  const beschreibung = `${i.text}\n\nAus der Ideenbox (Idee ${i.id}, ${KATEGORIEN[i.kategorie]}, ${n.n} Zustimmung${n.n === 1 ? '' : 'en'}, eingereicht von ${einreicherAnzeige(i)}).`;
  const h = heute();
  const themaId = await themaAnlegen(tx, { titel: i.titel.slice(0, 200), beschreibung, prioritaet: 2, von: h, bis: addTage(h, 90), einreicher: null }, { name: wer.name, userId: wer.id });
  if (i.foto && i.foto_mime) {
    const endung = i.foto_mime.split('/')[1] === 'jpeg' ? 'jpg' : i.foto_mime.split('/')[1];
    await tx`insert into tco.vs_themen_anlagen (thema_id, dateiname, mime, groesse, inhalt, erstellt_von)
             values (${themaId}, ${`Idee-${i.id}.${endung}`}, ${i.foto_mime}, ${i.foto.length}, ${i.foto}, ${wer.name})`;
  }
  await tx`update tco.idee set thema_id = ${themaId}, status = 'VORSTAND' where id = ${id}`;
  await verlauf(tx, id, wer, 'THEMA', 'In ein Thema des Themenparkplatzes umgewandelt – Stand „im Vorstand“');
  return { text: `Thema „${i.titel}“ im Themenparkplatz angelegt.`, thema_id: themaId, nachricht: `Deine Idee „${i.titel}“ ist jetzt im Vorstand.` };
}

export async function antworten(tx: Db, id: number, text: string, wer: Wer): Promise<{ text: string; nachricht: string }> {
  const i = await ideeSperren(tx, id);
  const t = text.trim();
  if (t.length < 2) throw new BusinessError('Bitte eine Antwort schreiben.');
  await tx`insert into tco.idee_antwort (idee_id, text, von) values (${id}, ${t}, ${wer.name})`;
  await verlauf(tx, id, wer, 'ANTWORT', 'Öffentlich geantwortet');
  return { text: 'Antwort veröffentlicht.', nachricht: `Antwort des Vorstands zu „${i.titel}“: ${t.slice(0, 140)}` };
}

export async function standSetzen(tx: Db, id: number, status: Status, begruendung: string | null, wer: Wer): Promise<{ text: string; nachricht: string | null }> {
  const fehler = standFehler(status, begruendung);
  if (fehler) throw new BusinessError(fehler);
  const i = await ideeSperren(tx, id);
  const b = begruendung?.trim() || null;
  if (i.status === status && !b) return { text: 'Unverändert.', nachricht: null };
  await tx`update tco.idee set status = ${status}, begruendung = ${b} where id = ${id}`;
  await verlauf(tx, id, wer, 'STAND', `Stand: ${STATUS[i.status]} → ${STATUS[status]}${b ? ` (${b})` : ''}`);
  return { text: `Stand: ${STATUS[status]}.`, nachricht: `Deine Idee „${i.titel}“: ${STATUS[status]}${b ? ` – ${b}` : ''}` };
}

export async function ausblenden(tx: Db, id: number, aus: boolean, grund: string | null, wer: Wer): Promise<string> {
  const i = await ideeSperren(tx, id);
  const g = grund?.trim() || null;
  if (aus && !g) throw new BusinessError('Bitte begründen, warum der Beitrag ausgeblendet wird.');
  await tx`update tco.idee set ausgeblendet = ${aus}, ausgeblendet_grund = ${aus ? g : null} where id = ${id}`;
  await verlauf(tx, id, wer, aus ? 'AUSGEBLENDET' : 'EINGEBLENDET', aus ? `Ausgeblendet: ${g}` : 'Wieder eingeblendet');
  return aus ? `„${i.titel}“ ist ausgeblendet.` : `„${i.titel}“ ist wieder sichtbar.`;
}

/** Arbeitsvorrat (Vorstand): neue, noch nicht gesichtete Ideen – je Idee */
export async function aufgaben(db: Db) {
  const rows = await db`select id, titel, kategorie, to_char(eingereicht_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am,
                               (select count(*)::int from tco.idee_stimme s where s.idee_id = i.id) as stimmen
                          from tco.idee i where status = 'EINGEREICHT' and not ausgeblendet order by eingereicht_am`;
  return rows.map((r) => ({
    key: `IDEE:${r.id}`, bereich: 'Vorstand', icon: 'lightbulb', state: 'Information' as const, titel: `Neue Idee: ${r.titel}`,
    text: `${KATEGORIEN[r.kategorie as Kategorie]} · ${r.stimmen} Zustimmung${r.stimmen === 1 ? '' : 'en'} – in Thema umwandeln, antworten oder Stand setzen.`,
    datum: r.am as string, pfad: '/tco/vorstand?tab=ideen',
  }));
}
