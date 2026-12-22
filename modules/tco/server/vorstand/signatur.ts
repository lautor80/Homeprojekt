import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { sitzungLesen, type SitzungDetail } from './logik.js';
import {
  aktuelleSignaturen, beschlussHash, protokollHash, signaturStand, stimmenZaehlen, ergebnisAus,
  type SignaturZeile, type Stimme, type StimmZeile, type Votum,
} from './signatur-regeln.js';

/**
 * Digitale Signatur des Protokolls und digitale Stimmen je Beschluss (Migration 165).
 *
 *  - Signieren darf nur ein Vorstandsmitglied aus der Teilnehmerliste, nur für sich selbst und nur, solange das Protokoll im
 *    Entwurf ist. Die Person (Mitglied) kommt immer aus der Anmeldung (tco.mitglied_benutzer), nie aus der Anfrage – auch ein
 *    Administrator kann für niemanden sonst signieren. Ändern oder löschen verweigert die Datenbank; Zeitpunkt und Hash-Kette
 *    setzt ein Trigger. Jede Signatur trägt den Fingerabdruck des Protokolls (protokollHash).
 *  - Abstimmen darf jede anwesende Person (Teilnehmerliste ohne entschuldigt/fehlt oder Anwesenheitsliste), solange die Sitzung
 *    läuft oder das Protokoll im Entwurf ist. Freiwillig: die Zahlen im Beschluss pflegt weiter die Sitzungsleitung, sie kann die
 *    digitalen Stimmen übernehmen.
 */

export interface Ich { adrnr: string; name: string; userId: string | null }

const zeit = (z: unknown) => new Date(z as string).toISOString();

async function signaturZeilen(db: Db, sitzungId: number): Promise<SignaturZeile[]> {
  return (await db`select id, adrnr, name, votum, kommentar, inhalt_hash, weg, erstellt_am from tco.vs_signaturen where sitzung_id = ${sitzungId} order by erstellt_am, id`)
    .map((r) => ({ id: Number(r.id), adrnr: r.adrnr as string, name: r.name as string, votum: r.votum as Votum, kommentar: (r.kommentar as string) ?? null,
      inhalt_hash: r.inhalt_hash as string, weg: r.weg as SignaturZeile['weg'], erstellt_am: zeit(r.erstellt_am) }));
}

/** Hash-Kette der Signaturen einer Sitzung prüfen (wie verlaufPruefen bei den Anmerkungen) */
export async function signaturenPruefen(db: Db, sitzungId: number): Promise<{ ok: boolean; anzahl: number }> {
  const rows = await db`
    select a.vorgaenger, a.hash, tco.vs_signatur_hash(a) as soll, coalesce(lag(a.hash) over (order by a.erstellt_am, a.id), '') as vorher
      from tco.vs_signaturen a where a.sitzung_id = ${sitzungId} order by a.erstellt_am, a.id`;
  return { ok: !rows.some((r) => r.hash !== r.soll || r.vorgaenger !== r.vorher), anzahl: rows.length };
}

/**
 * Fingerabdruck des Protokolls aus den gespeicherten Werten: Verantwortliche wie eingegeben (nicht die Anzeigeform mit Vornamen)
 * und Anwesende als Adressnummern – eine geänderte Anzeige oder ein geänderter Mitgliedsname macht Signaturen nicht ungültig.
 */
export async function inhaltHash(db: Db, s: SitzungDetail): Promise<string> {
  const roh = new Map((await db`select x.id, x.verantwortlich from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id where t.sitzung_id = ${s.id}`)
    .map((r) => [Number(r.id), (r.verantwortlich as string) ?? null]));
  const rohTop = new Map((await db`select id, verantwortlich from tco.vs_tops where sitzung_id = ${s.id}`).map((r) => [Number(r.id), (r.verantwortlich as string) ?? null]));
  const anwesende = (await db`select adrnr from tco.vs_anwesenheit where sitzung_id = ${s.id}`).map((r) => r.adrnr as string);
  return protokollHash({
    ...s, anwesende,
    tops: s.tops.map((t) => ({ ...t, verantwortlich: rohTop.get(t.id) ?? null, eintraege: t.eintraege.map((e) => ({ ...e, verantwortlich: roh.get(e.id) ?? null })) })),
  });
}

/** Vorstandsmitglieder der Teilnehmerliste, die signieren dürfen */
const berechtigte = (s: SitzungDetail) => s.teilnehmer.filter((t) => t.art === 'VORSTAND' && t.adrnr);

export type Signaturen = Awaited<ReturnType<typeof signaturenLesen>>;

/** Signaturen einer Sitzung: je Vorstandsmitglied die letzte (mit „aktuell“ = zur heutigen Fassung), Verlauf, Stand, Prüfung */
export async function signaturenLesen(db: Db, sitzungId: number, o: { ich?: Ich | null; s?: SitzungDetail } = {}) {
  const s = o.s ?? await sitzungLesen(db, sitzungId);
  const hash = await inhaltHash(db, s);
  const zeilen = await signaturZeilen(db, sitzungId);
  const aktuelle = aktuelleSignaturen(zeilen, hash);
  const liste = berechtigte(s);
  const mitglieder = liste.map((t) => ({ adrnr: t.adrnr!, name: t.name, rolle: t.rolle, teilnahme: t.status, signatur: aktuelle.find((a) => a.adrnr === t.adrnr) ?? null }));
  // wer signiert hat und nicht mehr in der Liste steht, bleibt sichtbar
  for (const a of aktuelle) if (!mitglieder.some((m) => m.adrnr === a.adrnr)) mitglieder.push({ adrnr: a.adrnr, name: a.name, rolle: null, teilnahme: 'OFFEN', signatur: a });
  const ich = o.ich ? liste.find((t) => t.adrnr === o.ich!.adrnr) : undefined;
  return {
    hash, offen: s.status === 'ENTWURF', mitglieder, verlauf: zeilen.map((z) => ({ ...z, aktuell: z.inhalt_hash === hash })),
    stand: signaturStand(aktuelle, liste.length), pruefung: await signaturenPruefen(db, sitzungId),
    /** darf der Angemeldete selbst signieren (Vorstandsmitglied der Liste) */
    ich: ich ? { adrnr: ich.adrnr!, name: ich.name, signatur: aktuelle.find((a) => a.adrnr === ich.adrnr) ?? null } : null,
  };
}

/** Eigene Signatur abgeben – `ich` kommt aus der Anmeldung */
export async function signieren(tx: Db, sitzungId: number, ich: Ich, votum: Votum, kommentar: string | null, weg: 'PORTAL' | 'QR'): Promise<string> {
  const [k] = await tx`select status from tco.vs_sitzungen where id = ${sitzungId} for update`;
  if (!k) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  if (k.status !== 'ENTWURF') {
    throw new BusinessError(k.status === 'FREIGEGEBEN' ? 'Das Protokoll ist freigegeben – signiert wird vorher, im Entwurf.' : 'Signiert wird das fertige Protokoll – es ist noch nicht im Entwurf.');
  }
  const s = await sitzungLesen(tx, sitzungId);
  const t = berechtigte(s).find((x) => x.adrnr === ich.adrnr);
  if (!t) throw new BusinessError('Signieren können nur die Vorstandsmitglieder aus der Teilnehmerliste dieser Sitzung – und nur für sich selbst.', 403);
  const text = (kommentar ?? '').replace(/\r\n/g, '\n').trim() || null;
  if (text && text.length > 2000) throw new BusinessError('Der Kommentar ist zu lang (höchstens 2.000 Zeichen).');
  const hash = await inhaltHash(tx, s);
  const [letzte] = await tx`select votum, kommentar, inhalt_hash from tco.vs_signaturen where sitzung_id = ${sitzungId} and adrnr = ${ich.adrnr} order by erstellt_am desc, id desc limit 1`;
  if (letzte && letzte.votum === votum && (letzte.kommentar ?? null) === text && letzte.inhalt_hash === hash) return 'Deine Signatur steht bereits so im Protokoll.';
  await tx`insert into tco.vs_signaturen (sitzung_id, adrnr, name, votum, kommentar, inhalt_hash, weg, erstellt_von_user)
           values (${sitzungId}, ${ich.adrnr}, ${t.name || ich.name}, ${votum}, ${text}, ${hash}, ${weg}, ${ich.userId})`;
  return letzte ? 'Deine neue Signatur ist gespeichert – die frühere bleibt im Verlauf.' : 'Danke – deine Signatur ist gespeichert.';
}

// ---------------------------------------------------------------- Stimmen je Beschluss

/** darf `adrnr` in dieser Sitzung abstimmen? Anwesend laut Teilnehmerliste (nicht entschuldigt/fehlt) oder Anwesenheitsliste */
export async function anwesend(db: Db, sitzungId: number, adrnr: string): Promise<{ name: string } | null> {
  const [t] = await db`select name from tco.vs_teilnehmer where sitzung_id = ${sitzungId} and adrnr = ${adrnr} and status in ('ANWESEND', 'OFFEN')`;
  if (t) return { name: t.name as string };
  const [a] = await db`select trim(concat_ws(' ', m.vorname, m.nachname)) as name from tco.vs_anwesenheit a join tco.mitglieder m on m.adrnr = a.adrnr
                        where a.sitzung_id = ${sitzungId} and a.adrnr = ${adrnr}`;
  return a ? { name: (a.name as string) || adrnr } : null;
}

export interface StimmenEintrag { eintrag_id: number; ja: number; nein: number; enthaltung: number; abgegeben: number; veraltet: number; namen: { name: string; stimme: Stimme }[]; meine: Stimme | null;
  /** Kommentare zu den gültigen Stimmen (Abstimmung per QR-Code, beschluss-qr.ts) */
  kommentare: { name: string; stimme: Stimme; kommentar: string; zeit: string }[] }

/** digitale Stimmen aller Beschlüsse einer Sitzung; `meine` = eigene gültige Stimme */
export async function stimmenLesen(db: Db, sitzungId: number, adrnr?: string | null): Promise<StimmenEintrag[]> {
  const beschl = await db`select x.id, x.text from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id where t.sitzung_id = ${sitzungId} and x.art = 'BESCHLUSS'`;
  if (!beschl.length) return [];
  const rows = await db`select id, eintrag_id, adrnr, name, stimme, text_hash, kommentar, erstellt_am from tco.vs_stimmen where eintrag_id in ${db(beschl.map((b) => Number(b.id)))}`;
  return beschl.map((b) => {
    const h = beschlussHash(b.text as string);
    const z: StimmZeile[] = rows.filter((r) => Number(r.eintrag_id) === Number(b.id)).map((r) => ({ id: Number(r.id), adrnr: r.adrnr as string, name: r.name as string,
      stimme: r.stimme as Stimme, text_hash: r.text_hash as string, erstellt_am: zeit(r.erstellt_am) }));
    const c = stimmenZaehlen(z, h);
    const eigene = adrnr ? z.filter((x) => x.adrnr === adrnr).sort((a, c2) => c2.erstellt_am.localeCompare(a.erstellt_am) || c2.id - a.id)[0] : undefined;
    // je Person die letzte Stimme; Kommentar nur, wenn sie zum aktuellen Wortlaut gehört
    const letzte = new Map<string, { r: (typeof rows)[number]; z: StimmZeile }>();
    for (const z2 of [...z].sort((a, c2) => a.erstellt_am.localeCompare(c2.erstellt_am) || a.id - c2.id)) letzte.set(z2.adrnr, { r: rows.find((r) => Number(r.id) === z2.id)!, z: z2 });
    const kommentare = [...letzte.values()].filter((x) => x.z.text_hash === h && x.r.kommentar)
      .map((x) => ({ name: x.z.name, stimme: x.z.stimme, kommentar: x.r.kommentar as string, zeit: x.z.erstellt_am }));
    return { eintrag_id: Number(b.id), ...c, meine: eigene && eigene.text_hash === h ? eigene.stimme : null, kommentare };
  });
}

async function beschlussSitzung(db: Db, eintragId: number) {
  const [e] = await db`select x.id, x.art, x.text, t.sitzung_id, s.status from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id
                        join tco.vs_sitzungen s on s.id = t.sitzung_id where x.id = ${eintragId}`;
  if (!e) throw new BusinessError('Den Beschluss gibt es nicht (mehr).', 404);
  if (e.art !== 'BESCHLUSS') throw new BusinessError('Abgestimmt wird nur über Beschlüsse.');
  return { sitzungId: Number(e.sitzung_id), status: e.status as string, text: e.text as string };
}

/** Eigene Stimme zu einem Beschluss abgeben – `ich` kommt aus der Anmeldung; die letzte Stimme gilt */
export async function abstimmen(tx: Db, eintragId: number, ich: Ich, stimme: Stimme, weg: 'PORTAL' | 'QR'): Promise<string> {
  const b = await beschlussSitzung(tx, eintragId);
  if (b.status !== 'LAEUFT' && b.status !== 'ENTWURF') throw new BusinessError('Abgestimmt wird, während die Sitzung läuft (bis zur Freigabe des Protokolls).');
  const p = await anwesend(tx, b.sitzungId, ich.adrnr);
  if (!p) throw new BusinessError('Abstimmen können nur Anwesende dieser Sitzung – und nur für sich selbst.', 403);
  await tx`insert into tco.vs_stimmen (eintrag_id, adrnr, name, stimme, text_hash, weg, erstellt_von_user)
           values (${eintragId}, ${ich.adrnr}, ${p.name || ich.name}, ${stimme}, ${beschlussHash(b.text)}, ${weg}, ${ich.userId})`;
  return `Deine Stimme „${stimme === 'JA' ? 'Ja' : stimme === 'NEIN' ? 'Nein' : 'Enthaltung'}“ ist gezählt.`;
}

/**
 * Digitale Stimmen in den Beschluss übernehmen (Sitzungsleitung): `dazu` sind Stimmen, die von Hand gezählt wurden (z. B. ohne
 * Handy). Ergebnis nach einfacher Mehrheit der Ja- gegen die Nein-Stimmen.
 */
export async function stimmenUebernehmen(tx: Db, eintragId: number, dazu: { ja: number; nein: number; enthaltung: number }, wer: string): Promise<string> {
  const b = await beschlussSitzung(tx, eintragId);
  if (b.status === 'FREIGEGEBEN') throw new BusinessError('Das Protokoll ist freigegeben und kann nicht mehr geändert werden.');
  const c = (await stimmenLesen(tx, b.sitzungId)).find((x) => x.eintrag_id === eintragId)!;
  const ja = c.ja + dazu.ja, nein = c.nein + dazu.nein, enthaltung = c.enthaltung + dazu.enthaltung;
  if (!ja && !nein && !enthaltung) throw new BusinessError('Es gibt noch keine Stimmen zu übernehmen.');
  const ergebnis = ergebnisAus(ja, nein);
  await tx`update tco.vs_eintraege set ja = ${ja}, nein = ${nein}, enthaltung = ${enthaltung}, ergebnis = ${ergebnis} where id = ${eintragId}`;
  await tx`update tco.vs_sitzungen set geaendert_am = now(), geaendert_von = ${wer} where id = ${b.sitzungId}`;
  return `Übernommen: Ja ${ja} · Nein ${nein} · Enthaltung ${enthaltung} – ${ergebnis === 'ANGENOMMEN' ? 'angenommen' : 'abgelehnt'}.`;
}
