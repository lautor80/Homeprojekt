/**
 * Vereinsunterlagen (docs/tco/vereinsunterlagen.md): das Register der wichtigen Dokumente des Vereins – Freistellungs-
 * bzw. Feststellungsbescheid, Satzung, Vereinsregisterauszug, Vorstandsliste, Versicherungsnachweis, Bankbestätigung.
 * Die Datei liegt in Paperless, das Portal führt Art, Bezeichnung, Datum, Gültigkeit und die Verknüpfung. Gültige
 * Unterlagen stehen im Förderschreiben als Anlage zur Auswahl; läuft eine ab, steht sie im Arbeitsvorrat des Vorstands.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { addTage, dat } from '../format.js';
import type { Db } from '../verein.js';
import { BESCHEID } from '../zuwendung/logik.js';

export const P_UL = { display: 'tco.unterlagen:display', edit: 'tco.unterlagen:edit' } as const;
export const UL_ARTEN = ['FREISTELLUNG', 'FESTSTELLUNG', 'SATZUNG', 'REGISTER', 'VORSTAND', 'VERSICHERUNG', 'BANK', 'SONSTIGES'] as const;
export type UlArt = (typeof UL_ARTEN)[number];
export const UL_ART_TEXT: Record<UlArt, string> = {
  FREISTELLUNG: 'Freistellungsbescheid', FESTSTELLUNG: 'Feststellungsbescheid (§ 60a AO)', SATZUNG: 'Satzung', REGISTER: 'Vereinsregisterauszug',
  VORSTAND: 'Vorstandsliste', VERSICHERUNG: 'Versicherungsnachweis', BANK: 'Bankbestätigung', SONSTIGES: 'Sonstiges',
};
/** so viele Tage vor dem Ablauf steht die Unterlage im Arbeitsvorrat */
export const UL_VORLAUF_TAGE = 90;
/** Vorschlag für „gültig bis“ bei Bescheiden: dieselbe Dauer wie bei den Zuwendungsbestätigungen (zuwendung/logik.ts, BESCHEID) */
export const UL_GUELTIG_JAHRE: Partial<Record<UlArt, number>> = { FREISTELLUNG: BESCHEID.FREISTELLUNG.jahre, FESTSTELLUNG: BESCHEID.FESTSTELLUNG.jahre };
export const SEITE = '/admin/einstellungen?kapitel=tco.unterlagen';

export type UlStand = 'GUELTIG' | 'LAEUFT_AB' | 'ABGELAUFEN' | 'INAKTIV';
export interface Unterlage {
  id: number; art: UlArt; art_text: string; bezeichnung: string; datum: string | null; gueltig_bis: string | null; notiz: string | null;
  paperless_id: number | null; dateiname: string | null; groesse: number | null; aktiv: boolean;
  erstellt_am: string; erstellt_von: string | null; geaendert_am: string; geaendert_von: string | null;
  stand: UlStand;
  /** Text für die Anlagenliste eines Schreibens, z. B. „Freistellungsbescheid vom 25.11.2024“ */
  anlage: string;
}
export interface UnterlageAuswahl { id: number; art: UlArt; art_text: string; bezeichnung: string; anlage: string; datum: string | null; gueltig_bis: string | null; paperless_id: number | null; laeuft_ab: boolean }

export const standVon = (u: { aktiv: boolean; gueltig_bis: string | null }, stichtag: string): UlStand =>
  !u.aktiv ? 'INAKTIV' : u.gueltig_bis && u.gueltig_bis < stichtag ? 'ABGELAUFEN' : u.gueltig_bis && u.gueltig_bis <= addTage(stichtag, UL_VORLAUF_TAGE) ? 'LAEUFT_AB' : 'GUELTIG';

/** Bezeichnung in der Anlagenliste: die Bezeichnung, ergänzt um das Datum, wenn es darin nicht schon steht */
export function anlageText(u: { art: UlArt; bezeichnung: string; datum: string | null }): string {
  const b = u.bezeichnung.trim();
  return u.datum && !b.includes(dat(u.datum)) && !b.includes(u.datum.slice(0, 4)) ? `${b} vom ${dat(u.datum)}` : b;
}

/** Vorschlag „gültig bis“ aus Art und Datum (nur Bescheide) */
export function gueltigVorschlag(art: UlArt, datum: string | null): string | null {
  const j = UL_GUELTIG_JAHRE[art];
  return j && datum ? `${Number(datum.slice(0, 4)) + j}${datum.slice(4)}` : null;
}

export async function unterlagenLesen(db: Db, stichtag: string): Promise<Unterlage[]> {
  const r = await db`select id, art, bezeichnung, datum::text as datum, gueltig_bis::text as gueltig_bis, notiz, paperless_id, dateiname, groesse, aktiv,
                            erstellt_am::text as erstellt_am, erstellt_von, geaendert_am::text as geaendert_am, geaendert_von
                       from tco.vereinsunterlagen order by aktiv desc, art, datum desc nulls last, id desc`;
  return r.map((x) => {
    const u = {
      id: Number(x.id), art: x.art as UlArt, art_text: UL_ART_TEXT[x.art as UlArt] ?? String(x.art), bezeichnung: x.bezeichnung as string, datum: (x.datum as string) ?? null,
      gueltig_bis: (x.gueltig_bis as string) ?? null, notiz: (x.notiz as string) ?? null, paperless_id: x.paperless_id == null ? null : Number(x.paperless_id),
      dateiname: (x.dateiname as string) ?? null, groesse: x.groesse == null ? null : Number(x.groesse), aktiv: !!x.aktiv,
      erstellt_am: x.erstellt_am as string, erstellt_von: (x.erstellt_von as string) ?? null, geaendert_am: x.geaendert_am as string, geaendert_von: (x.geaendert_von as string) ?? null,
    };
    return { ...u, stand: standVon(u, stichtag), anlage: anlageText(u) };
  });
}

/** Unterlagen, die am Stichtag gelten (aktiv, nicht abgelaufen) – zur Auswahl als Anlage; je Art die neueste zuerst */
export async function unterlagenZurAuswahl(db: Db, stichtag: string): Promise<UnterlageAuswahl[]> {
  return (await unterlagenLesen(db, stichtag)).filter((u) => u.stand === 'GUELTIG' || u.stand === 'LAEUFT_AB')
    .map((u) => ({ id: u.id, art: u.art, art_text: u.art_text, bezeichnung: u.bezeichnung, anlage: u.anlage, datum: u.datum, gueltig_bis: u.gueltig_bis, paperless_id: u.paperless_id, laeuft_ab: u.stand === 'LAEUFT_AB' }));
}

export interface UnterlageEingabe { art: UlArt; bezeichnung: string; datum?: string | null; gueltig_bis?: string | null; notiz?: string | null; aktiv?: boolean }
const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

export async function unterlageSichern(tx: Db, id: number | null, e: UnterlageEingabe, wer: string): Promise<number> {
  const bezeichnung = e.bezeichnung.trim();
  if (!bezeichnung) throw new BusinessError('Bitte die Unterlage bezeichnen.');
  const datum = leer(e.datum), bis = leer(e.gueltig_bis);
  if (datum && bis && bis < datum) throw new BusinessError('„Gültig bis“ liegt vor dem Datum der Unterlage.');
  if (id) {
    const [r] = await tx`update tco.vereinsunterlagen set art = ${e.art}, bezeichnung = ${bezeichnung}, datum = ${datum}, gueltig_bis = ${bis}, notiz = ${leer(e.notiz)},
                           aktiv = ${e.aktiv !== false}, geaendert_am = now(), geaendert_von = ${wer} where id = ${id} returning id`;
    if (!r) throw new BusinessError('Die Unterlage gibt es nicht (mehr).', 404);
    return id;
  }
  const [r] = await tx`insert into tco.vereinsunterlagen (art, bezeichnung, datum, gueltig_bis, notiz, aktiv, erstellt_von, geaendert_von)
                       values (${e.art}, ${bezeichnung}, ${datum}, ${bis}, ${leer(e.notiz)}, ${e.aktiv !== false}, ${wer}, ${wer}) returning id`;
  return Number(r.id);
}

/** Verknüpfung zum Paperless-Dokument setzen (null = lösen; das Dokument bleibt in Paperless) */
export async function dokumentSetzen(tx: Db, id: number, d: { paperless_id: number; dateiname: string | null; groesse: number | null } | null, wer: string): Promise<void> {
  const [r] = await tx`update tco.vereinsunterlagen set paperless_id = ${d?.paperless_id ?? null}, dateiname = ${d?.dateiname ?? null}, groesse = ${d?.groesse ?? null},
                         geaendert_am = now(), geaendert_von = ${wer} where id = ${id} returning id`;
  if (!r) throw new BusinessError('Die Unterlage gibt es nicht (mehr).', 404);
}

/** Eintrag im Register löschen – das Dokument in Paperless bleibt */
export async function unterlageLoeschen(tx: Db, id: number): Promise<string> {
  const [r] = await tx`delete from tco.vereinsunterlagen where id = ${id} returning bezeichnung`;
  if (!r) throw new BusinessError('Die Unterlage gibt es nicht (mehr).', 404);
  return r.bezeichnung as string;
}

/**
 * Hinweis zum Bescheid: Die Zuwendungsbestätigungen führen Finanzamt, Steuernummer und Datum des Bescheids selbst
 * (Einstellungen → Finanzen → Zuwendungsbestätigungen). Weicht das Datum des neuesten gültigen Bescheids im Register davon
 * ab, weist das Portal darauf hin – geändert wird dort nichts von selbst (die Angaben stehen auf Steuerbescheinigungen).
 */
export function bescheidAbgleich(unterlagen: Pick<Unterlage, 'art' | 'datum' | 'stand' | 'bezeichnung'>[], zuwendung: { bescheid_art: string | null; bescheid_datum: string | null }): string | null {
  const b = unterlagen.filter((u) => (u.art === 'FREISTELLUNG' || u.art === 'FESTSTELLUNG') && u.stand !== 'INAKTIV' && u.datum).sort((x, y) => (x.datum! < y.datum! ? 1 : -1))[0];
  if (!b) return null;
  if (!zuwendung.bescheid_datum) return `In den Zuwendungsbestätigungen ist noch kein Bescheid eingetragen – „${b.bezeichnung}“ ist vom ${dat(b.datum!)}.`;
  if (zuwendung.bescheid_datum !== b.datum) return `In den Zuwendungsbestätigungen steht der Bescheid vom ${dat(zuwendung.bescheid_datum)}, hier liegt „${b.bezeichnung}“ vom ${dat(b.datum!)} – bitte dort prüfen, welcher gilt.`;
  return null;
}

/** Arbeitsvorrat (Vorstand): Unterlagen, die ablaufen oder abgelaufen sind – ein Eintrag */
export async function aufgaben(db: Db, stichtag: string): Promise<Aufgabe[]> {
  const faellig = (await unterlagenLesen(db, stichtag)).filter((u) => u.stand === 'LAEUFT_AB' || u.stand === 'ABGELAUFEN');
  if (!faellig.length) return [];
  const abgelaufen = faellig.filter((u) => u.stand === 'ABGELAUFEN').length;
  const frueh = faellig.map((u) => u.gueltig_bis!).sort()[0];
  const text = (u: Unterlage) => `${u.bezeichnung} (${u.stand === 'ABGELAUFEN' ? 'abgelaufen am' : 'gültig bis'} ${dat(u.gueltig_bis!)})`;
  return [{
    key: 'UNTERLAGE_ABLAUF', bereich: 'Vorstand', icon: 'document-text', state: abgelaufen ? 'Negative' : 'Critical',
    titel: faellig.length === 1 ? `Vereinsunterlage ${faellig[0].stand === 'ABGELAUFEN' ? 'abgelaufen' : `läuft am ${dat(faellig[0].gueltig_bis!)} ab`}: ${faellig[0].bezeichnung}`
      : `${faellig.length} Vereinsunterlagen laufen ab${abgelaufen ? ` (${abgelaufen} schon abgelaufen)` : ''}`,
    text: `${faellig.length === 1 ? '' : `${faellig.map(text).join(', ')} · `}Neue Fassung besorgen und unter Einstellungen → Vereinsunterlagen ablegen; die alte auf „nicht mehr aktiv“ setzen (Vorlauf ${UL_VORLAUF_TAGE} Tage).`,
    datum: frueh, pfad: SEITE,
  }];
}
