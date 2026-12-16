/**
 * Vereinshandbuch mit Notfallplan (Issue 715, docs/tco/vereinshandbuch.md).
 *
 * Kapitel in drei Teilen (1 Organisation, 2 Abläufe, 3 Notfallplan). Der Text steht im Format der Vorstandssitzungen
 * (vorstand/format.ts: fett, kursiv, Farben, Aufzählungen, Verknüpfungen) und enthält Platzhalter, die beim Lesen gefüllt
 * werden – so stimmt das Handbuch auch nach einer Vorstandswahl, ohne dass jemand es anfasst:
 *
 *   {{Ressort Finanzen}}              wer laut Zuständigkeiten gerade handelt (bei Abwesenheit die Vertretung)
 *   {{Ressort Finanzen: Vertretung}}  die hinterlegte Vertretung
 *   {{Ressort Finanzen: Telefon}}     Telefon der handelnden Person aus dem Mitgliederstamm – nie auf der öffentlichen Seite
 *   {{Zuständigkeiten}}               Liste aller Ressorts mit Person und Vertretung
 *   {{Pflichttermine}}                Punkte der jährlichen Checklisten mit Tag und Monat
 *   {{Verein: Name|Adresse|Telefon|E-Mail}}  aus den Vereinsdaten
 *
 * [offen: …] markiert eine fehlende Angabe, [prüfen: …] eine Annahme zum Bestätigen; beides erscheint orange und zählt als
 * „offene Angabe“ des Kapitels, ebenso ein Platzhalter, der sich nicht füllen lässt.
 *
 * Sichtbarkeit je Kapitel: OEFFENTLICH (Notfallseite /notfall ohne Anmeldung, QR-Code als Aushang), MITGLIEDER (Recht
 * tco.handbuch:display) oder VORSTAND (zusätzlich tco.vorstand:display; wer pflegt, sieht alles).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { dat, heute } from '../format.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { ressortsLesen, type Ressort } from '../vorstand/ressorts.js';

export const P_HB = { display: 'tco.handbuch:display', edit: 'tco.handbuch:edit' } as const;

export const TEILE: Record<number, string> = { 1: 'Organisation', 2: 'Abläufe', 3: 'Notfallplan' };
export const SICHTEN = ['OEFFENTLICH', 'MITGLIEDER', 'VORSTAND'] as const;
export type Sicht = typeof SICHTEN[number];
export const SICHT_TEXT: Record<Sicht, string> = { OEFFENTLICH: 'öffentlich (Notfallseite)', MITGLIEDER: 'Mitglieder', VORSTAND: 'nur Vorstand' };
export type Status = 'ENTWURF' | 'PRUEFEN' | 'AKTUELL';

/** Wer liest: öffentlich (ohne Anmeldung), Mitglied oder Vorstand bzw. Pflege */
export type Leser = 'OEFFENTLICH' | 'MITGLIED' | 'VORSTAND';
export const sichtbar = (sicht: Sicht, l: Leser) => sicht === 'OEFFENTLICH' || (sicht === 'MITGLIEDER' && l !== 'OEFFENTLICH') || l === 'VORSTAND';
const erlaubteSichten = (l: Leser): Sicht[] => SICHTEN.filter((s) => sichtbar(s, l));

export interface KapitelKurz {
  id: number; teil: number; titel: string; sicht: Sicht; position: number; status: Status; offen: number;
  ressort: { id: number; name: string } | null; geprueft_am: string | null; geprueft_von: string | null; pruefen_bis: string | null;
}
export interface Kapitel extends KapitelKurz {
  /** gefüllter Text zum Anzeigen (Format der Vorstandssitzungen) */
  text: string;
  /** Rohtext mit Platzhaltern – nur für die Pflege */
  inhalt?: string;
  pruef_monate: number; entwurf: boolean;
  checkliste: { id: number; titel: string } | null;
  ressort_handelt: string | null;
  /** offene bzw. zuletzt angelegte Aufgabe zur Prüfung (Job tco.handbuch.pruefung, pruefung.ts) */
  pruef_aufgabe: { id: number; status: string; verantwortlich: string; faellig: string | null } | null;
  geaendert_am: string; geaendert_von: string | null;
}

// ---------------------------------------------------------------- Platzhalter

export interface Kontext {
  ressorts: Ressort[];
  telefon: Map<string, string>;
  verein: { name: string; adresse: string | null; telefon: string | null; email: string | null };
  pflichttermine: { checkliste: string; titel: string; faellig: string | null }[];
}

export async function kontextLesen(db: Db): Promise<Kontext> {
  const ressorts = await ressortsLesen(db);
  const adr = [...new Set(ressorts.flatMap((r) => [r.handelt_adrnr, r.vertretung_adrnr, r.adrnr]).filter((x): x is string => !!x))];
  const tel = adr.length ? await db`select adrnr, coalesce(nullif(btrim(telefon6), ''), nullif(btrim(telefon), '')) as tel from tco.mitglieder where adrnr = any(${adr})` : [];
  const v = await vereinLesen(db);
  const vv = v as unknown as Record<string, string | null>;
  const pt = await db`
    select c.titel as checkliste, s.titel, s.faellig::text as faellig
      from tco.cl_checklisten c join tco.cl_schritte s on s.checkliste_id = c.id
     where c.jaehrlich is not null and not exists (select 1 from tco.cl_schritte u where u.parent_id = s.id)
     order by to_char(s.faellig, 'MM-DD') nulls last, c.titel, s.pos, s.id`;
  return {
    ressorts,
    telefon: new Map(tel.filter((t) => t.tel).map((t) => [t.adrnr as string, t.tel as string])),
    verein: { name: v.name, adresse: [v.strasse, v.plz_ort].filter(Boolean).join(', ') || null, telefon: vv.telefon ?? null, email: vv.email ?? null },
    pflichttermine: pt.map((p) => ({ checkliste: p.checkliste as string, titel: p.titel as string, faellig: (p.faellig as string) ?? null })),
  };
}

const OFFEN = /\[(offen|prüfen)(?::\s*([^\]\n]*))?\]/gi;
const PLATZ = /\{\{\s*([^{}\n]+?)\s*\}\}/g;

/** offene Angaben im Rohtext: [offen …], [prüfen …] */
export const offenZaehlen = (inhalt: string) => (inhalt.match(OFFEN) ?? []).length;

const sauber = (s: string) => s.replace(/[{}[\]*_~=]/g, '');

/**
 * Platzhalter füllen. markieren: gefüllte Angaben blau (App), sonst schlicht (Druck, Notfallseite). Öffentlich: keine
 * Telefonnummern aus dem Mitgliederstamm. Rückgabe: Text und Zahl der offenen Angaben (einschließlich nicht füllbarer Platzhalter).
 */
export function aufloesen(inhalt: string, k: Kontext, o: { oeffentlich?: boolean; markieren?: boolean } = {}): { text: string; offen: number } {
  let offen = 0;
  const blau = (s: string) => (o.markieren ? `{blau}${sauber(s)}{/blau}` : sauber(s));
  const fehlt = (s: string) => { offen++; return `{orange}${sauber(s)}{/orange}`; };
  const ressort = (name: string) => k.ressorts.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;

  let text = inhalt.replace(PLATZ, (_, roh: string) => {
    const [kopf, feldRoh] = roh.split(':').map((x) => x.trim());
    const feld = (feldRoh ?? '').toLowerCase();
    const m = /^ressort\s+(.+)$/i.exec(kopf);
    if (m) {
      const r = ressort(m[1]);
      if (!r) return fehlt(`offen: Ressort „${m[1]}“ in den Zuständigkeiten anlegen`);
      if (feld === 'vertretung') return r.vertretung ? blau(r.vertretung) : fehlt(`offen: Vertretung für ${r.name}`);
      if (feld === 'telefon') {
        if (o.oeffentlich) return 'über den Vorstand';
        const t = r.handelt_adrnr ? k.telefon.get(r.handelt_adrnr) : null;
        return t ? blau(t) : fehlt(`offen: Telefon ${r.handelt ?? r.name} im Mitgliederstamm`);
      }
      if (feld) return fehlt(`unbekannte Angabe „${feldRoh}“ bei Ressort ${r.name}`);
      if (!r.handelt) return fehlt(`offen: Ressort ${r.name} ohne zuständige Person`);
      return blau(r.vertretung_aktiv ? `${r.handelt} (vertritt ${r.zustaendig ?? r.name})` : r.handelt);
    }
    if (/^verein$/i.test(kopf)) {
      const w = feld === 'name' ? k.verein.name : feld === 'adresse' ? k.verein.adresse : feld === 'telefon' ? k.verein.telefon : feld === 'e-mail' || feld === 'email' ? k.verein.email : undefined;
      if (w === undefined) return fehlt(`unbekannte Angabe „${feldRoh ?? ''}“ bei Verein`);
      return w ? blau(w) : fehlt(`offen: ${feldRoh} in den Vereinsdaten`);
    }
    if (/^zuständigkeiten$/i.test(kopf)) {
      if (!k.ressorts.length) return fehlt('offen: noch keine Ressorts in den Zuständigkeiten');
      return k.ressorts.map((r) => `- **${sauber(r.name)}:** ${r.handelt ? blau(r.handelt) : fehlt('offen: niemand zuständig')}`
        + `${r.vertretung_aktiv ? ` (vertritt ${sauber(r.zustaendig ?? '')})` : ''}${r.vertretung && !r.vertretung_aktiv ? `, Vertretung: ${blau(r.vertretung)}` : ''}`
        + `${r.beschreibung ? ` – ${sauber(r.beschreibung)}` : ''}`).join('\n');
    }
    if (/^pflichttermine$/i.test(kopf)) {
      if (!k.pflichttermine.length) return fehlt('offen: noch keine jährliche Checkliste (Vorstand → Checklisten → Wiederholung)');
      return k.pflichttermine.map((p) => `- ${p.faellig ? `**${dat(p.faellig).slice(0, 6)}** ` : ''}${sauber(p.titel)} (${sauber(p.checkliste)})`).join('\n');
    }
    return fehlt(`unbekannter Platzhalter „${roh}“`);
  });
  text = text.replace(OFFEN, (_, art: string, was?: string) => fehlt(`${art.toLowerCase()}${was ? `: ${was}` : ''}`));
  return { text, offen };
}

// ---------------------------------------------------------------- lesen

const status = (r: Record<string, unknown>, stichtag: string): Status =>
  r.entwurf ? 'ENTWURF' : !r.pruefen_bis || (r.pruefen_bis as string) < stichtag ? 'PRUEFEN' : 'AKTUELL';

async function zeilen(db: Db, l: Leser, id?: number) {
  return db`
    select k.*, k.geprueft_am::text as gepr, (k.geprueft_am + make_interval(months => k.pruef_monate))::date::text as pruefen_bis,
           r.name as r_name, c.titel as c_titel,
           pa.status as pa_status, pa.verantwortlich as pa_wer, pa.faellig::text as pa_faellig
      from tco.hb_kapitel k
      left join tco.vs_schritte pa on pa.id = k.pruef_aufgabe_id
      left join tco.vs_ressorts r on r.id = k.ressort_id
      left join tco.cl_checklisten c on c.id = k.checkliste_id
     where k.sicht = any(${erlaubteSichten(l)}) and (${id ?? null}::int is null or k.id = ${id ?? null}::int)
     order by k.teil, k.position, k.id`;
}

const pruefAufgabe = (r: Record<string, unknown>) => (r.pruef_aufgabe_id ? {
  id: Number(r.pruef_aufgabe_id), status: r.pa_status as string, verantwortlich: r.pa_wer as string, faellig: (r.pa_faellig as string) ?? null,
} : null);

function kurz(r: Record<string, unknown>, offen: number, stichtag: string): KapitelKurz {
  return {
    id: Number(r.id), teil: Number(r.teil), titel: r.titel as string, sicht: r.sicht as Sicht, position: Number(r.position),
    status: status(r, stichtag), offen,
    ressort: r.ressort_id ? { id: Number(r.ressort_id), name: r.r_name as string } : null,
    geprueft_am: (r.gepr as string) ?? null, geprueft_von: (r.geprueft_von as string) ?? null, pruefen_bis: (r.pruefen_bis as string) ?? null,
  };
}

export async function kapitelListe(db: Db, l: Leser, stichtag = heute()): Promise<KapitelKurz[]> {
  const rows = await zeilen(db, l);
  const k = rows.length ? await kontextLesen(db) : null;
  return rows.map((r) => kurz(r, k ? aufloesen(r.inhalt as string, k).offen : 0, stichtag));
}

export async function kapitelLesen(db: Db, id: number, l: Leser, o: { pflege?: boolean; markieren?: boolean } = {}, stichtag = heute()): Promise<Kapitel> {
  const [r] = await zeilen(db, l, id);
  if (!r) throw new BusinessError('Das Kapitel gibt es nicht oder es ist für dich nicht sichtbar.', 404);
  const k = await kontextLesen(db);
  const a = aufloesen(r.inhalt as string, k, { oeffentlich: l === 'OEFFENTLICH', markieren: o.markieren });
  const rs = r.ressort_id ? k.ressorts.find((x) => x.id === Number(r.ressort_id)) : null;
  return {
    ...kurz(r, a.offen, stichtag), text: a.text, ...(o.pflege ? { inhalt: r.inhalt as string } : {}),
    pruef_monate: Number(r.pruef_monate), entwurf: !!r.entwurf,
    checkliste: r.checkliste_id ? { id: Number(r.checkliste_id), titel: r.c_titel as string } : null,
    ressort_handelt: rs?.handelt ?? null, pruef_aufgabe: pruefAufgabe(r),
    geaendert_am: new Date(r.geaendert_am as string).toISOString(), geaendert_von: (r.geaendert_von as string) ?? null,
  };
}

/** alle sichtbaren Kapitel mit gefülltem Text (Druck, Notfallseite) */
export async function kapitelAlle(db: Db, l: Leser, o: { teil?: number; markieren?: boolean } = {}, stichtag = heute()): Promise<Kapitel[]> {
  const rows = (await zeilen(db, l)).filter((r) => !o.teil || Number(r.teil) === o.teil);
  if (!rows.length) return [];
  const k = await kontextLesen(db);
  return rows.map((r) => {
    const a = aufloesen(r.inhalt as string, k, { oeffentlich: l === 'OEFFENTLICH', markieren: o.markieren });
    const rs = r.ressort_id ? k.ressorts.find((x) => x.id === Number(r.ressort_id)) : null;
    return {
      ...kurz(r, a.offen, stichtag), text: a.text, pruef_monate: Number(r.pruef_monate), entwurf: !!r.entwurf,
      checkliste: r.checkliste_id ? { id: Number(r.checkliste_id), titel: r.c_titel as string } : null,
      ressort_handelt: rs?.handelt ?? null, pruef_aufgabe: pruefAufgabe(r), geaendert_am: new Date(r.geaendert_am as string).toISOString(), geaendert_von: (r.geaendert_von as string) ?? null,
    };
  });
}

// ---------------------------------------------------------------- pflegen

export interface KapitelEingabe {
  teil: number; titel: string; inhalt: string; sicht: Sicht; entwurf: boolean; ressort_id?: number | null; checkliste_id?: number | null;
  position?: number | null; pruef_monate?: number | null;
}

async function bezuegePruefen(tx: Db, e: KapitelEingabe) {
  if (e.ressort_id) { const [r] = await tx`select 1 from tco.vs_ressorts where id = ${e.ressort_id}`; if (!r) throw new BusinessError('Das Ressort gibt es nicht (mehr).'); }
  if (e.checkliste_id) { const [c] = await tx`select 1 from tco.cl_checklisten where id = ${e.checkliste_id}`; if (!c) throw new BusinessError('Die Checkliste gibt es nicht (mehr).'); }
}

export async function kapitelSpeichern(tx: Db, id: number | null, e: KapitelEingabe, wer: string): Promise<number> {
  await bezuegePruefen(tx, e);
  if (id) {
    const r = await tx`
      update tco.hb_kapitel set teil = ${e.teil}, titel = ${e.titel.trim()}, inhalt = ${e.inhalt}, sicht = ${e.sicht}, entwurf = ${e.entwurf},
             ressort_id = ${e.ressort_id ?? null}, checkliste_id = ${e.checkliste_id ?? null}, position = coalesce(${e.position ?? null}::int, position),
             pruef_monate = coalesce(${e.pruef_monate ?? null}::int, pruef_monate), geaendert_am = now(), geaendert_von = ${wer}
       where id = ${id} returning id`;
    if (!r.length) throw new BusinessError('Das Kapitel gibt es nicht (mehr).', 404);
    return id;
  }
  const [n] = await tx`
    insert into tco.hb_kapitel (teil, titel, inhalt, sicht, entwurf, ressort_id, checkliste_id, position, pruef_monate, erstellt_von, geaendert_von)
    values (${e.teil}, ${e.titel.trim()}, ${e.inhalt}, ${e.sicht}, ${e.entwurf}, ${e.ressort_id ?? null}, ${e.checkliste_id ?? null},
            coalesce(${e.position ?? null}::int, (select coalesce(max(position), 0) + 10 from tco.hb_kapitel where teil = ${e.teil})),
            ${e.pruef_monate ?? 12}, ${wer}, ${wer})
    returning id`;
  return Number(n.id);
}

export async function kapitelLoeschen(tx: Db, id: number): Promise<string> {
  const [r] = await tx`delete from tco.hb_kapitel where id = ${id} returning titel`;
  if (!r) throw new BusinessError('Das Kapitel gibt es nicht (mehr).', 404);
  return r.titel as string;
}

/** Kapitel geprüft: gilt dann als aktuell (kein Entwurf mehr) bis zur nächsten Prüfung */
export async function kapitelGeprueft(tx: Db, id: number, wer: string, stichtag = heute()) {
  const r = await tx`update tco.hb_kapitel set geprueft_am = ${stichtag}, geprueft_von = ${wer}, entwurf = false, geaendert_am = now(), geaendert_von = ${wer}
                      where id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Das Kapitel gibt es nicht (mehr).', 404);
}

/** Platzhalter zur Hilfe im Editor: was es gibt und was gerade drinsteht */
export async function platzhalterLesen(db: Db = DB) {
  const k = await kontextLesen(db);
  const r = k.ressorts.flatMap((x) => [
    { platzhalter: `{{Ressort ${x.name}}}`, wert: x.handelt ?? 'niemand zuständig' },
    { platzhalter: `{{Ressort ${x.name}: Vertretung}}`, wert: x.vertretung ?? 'keine Vertretung' },
    { platzhalter: `{{Ressort ${x.name}: Telefon}}`, wert: x.handelt_adrnr ? (k.telefon.get(x.handelt_adrnr) ? 'hinterlegt' : 'fehlt im Mitgliederstamm') : '–' },
  ]);
  return [
    ...r,
    { platzhalter: '{{Zuständigkeiten}}', wert: `${k.ressorts.length} Ressorts als Liste` },
    { platzhalter: '{{Pflichttermine}}', wert: `${k.pflichttermine.length} Termine aus jährlichen Checklisten` },
    { platzhalter: '{{Verein: Name}}', wert: k.verein.name }, { platzhalter: '{{Verein: Adresse}}', wert: k.verein.adresse ?? 'fehlt' },
    { platzhalter: '{{Verein: Telefon}}', wert: k.verein.telefon ?? 'fehlt' }, { platzhalter: '{{Verein: E-Mail}}', wert: k.verein.email ?? 'fehlt' },
    { platzhalter: '[offen: …]', wert: 'fehlende Angabe, erscheint orange' }, { platzhalter: '[prüfen: …]', wert: 'Annahme zum Bestätigen, erscheint orange' },
  ];
}
