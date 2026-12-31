import { BusinessError } from '../../../../server/src/errors.js';
import { PaperlessError } from '../../../../server/src/lib/paperless.js';
import { heute } from '../format.js';
import { paperless, plAktiv, type Db, type Verein } from '../verein.js';
import { nachtragen, zuordnen } from '../../../../server/src/lib/paperless-mapping.js';
import { K } from '../paperless-kontexte.js';
import { optionWert, type Option } from '../fi/ueberweisung-regeln.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { PUSH } from '../push.js';

/**
 * Dokumenten-Upload – Port von Z2UI5_CL_TCO_UPLOAD_MULTI / Z2UI5_CL_TCO_FILEUPLOAD.
 * Mehrere Belege werden mit gemeinsamen Metadaten (Dokumenttyp, Korrespondent, Datum, Tags)
 * und eigenem Titel nach Paperless übertragen; je Datei entsteht eine Statuszeile.
 */

/** Dateitypen wie das UploadSet in SAP (fileTypes) */
export const DATEITYPEN = ['pdf', 'png', 'jpg', 'jpeg', 'csv', 'txt', 'doc', 'docx', 'xls', 'xlsx'] as const;
/** Größenbegrenzung wie maxFileSize = 50 (MB) */
export const MAX_BYTES = 50 * 1024 * 1024;

const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', csv: 'text/csv', txt: 'text/plain',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const endung = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();

/** SIZE_FORMAT: 512 B, 12,3 KB, 1,2 MB */
export function groesseText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1048576).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/**
 * DETECT_FILE_TARGET: Vorschlag für den Bereich aus dem Dateinamen – wird in der Statusliste
 * als Hinweis gezeigt (CSV-Dateien gehören in die jeweiligen Apps, nicht nach Paperless).
 */
export function zielBereich(name: string): string {
  const n = name.toLowerCase();
  const e = endung(n);
  if (e === 'csv') {
    if (n.includes('jugend')) return 'Jugendabrechnung';
    if (n.includes('mitglied')) return 'Mitglieder';
    if (n.includes('halle')) return 'Rechnungen verwalten';
    if (n.includes('clubhaus')) return 'Clubhausabrechnung';
    return 'CSV (Bereich unklar)';
  }
  if (e === 'pdf' || e === 'jpg' || e === 'jpeg' || e === 'png') return 'FI Belege';
  return 'Unbekannt';
}

/** Daten-URL oder Base64 → Buffer und MIME-Typ */
export function dekodieren(datei: string, inhalt: string): { daten: Buffer; mime: string } {
  const m = /^data:([^;,]*)(;base64)?,/.exec(inhalt);
  const daten = Buffer.from(inhalt.replace(/^data:[^,]*,/, ''), 'base64');
  const mime = (m?.[1] && m[1] !== 'application/octet-stream' ? m[1] : MIME[endung(datei)]) || 'application/octet-stream';
  return { daten, mime };
}

export function dateiPruefen(datei: string, bytes: number) {
  const e = endung(datei);
  if (!(DATEITYPEN as readonly string[]).includes(e)) throw new BusinessError(`Dateityp „${e || '?'}“ wird nicht unterstützt (erlaubt: ${DATEITYPEN.join(', ')}).`);
  if (!bytes) throw new BusinessError('Die Datei ist leer.');
  if (bytes > MAX_BYTES) throw new BusinessError(`Die Datei ist größer als 50 MB (${groesseText(bytes)}).`);
  if (datei.length > 100) throw new BusinessError('Der Dateiname darf höchstens 100 Zeichen lang sein.');
}

export interface Meta {
  titel: string; datum: string; doktyp: number | null; korrespondent: number | null; korrespondentNeu: string;
  tags: number[]; tagsNeu: string[]; speicherpfad: number | null; notiz: string;
  /** was mit dem Dokument zu tun ist – Custom Field „Folgeaktion“ in Paperless */
  folgeaktion?: string;
}

/** Custom Field in Paperless für die Folgeaktion; fehlt es, wird es beim ersten Ablegen als Textfeld angelegt */
export const FOLGEAKTION_FELD = 'Folgeaktion';
/** Rechnung an den Verein: der Verein zahlt sie direkt an den Lieferanten (Zahlungslauf, Quelle VEREIN) */
export const FOLGEAKTION_VEREIN = 'Zahlung durch Verein';
/** Auslage: der Einreicher hat bezahlt und bekommt das Geld zurück */
export const FOLGEAKTION_EINREICHER = 'Überweisung an Einreicher';
/** Vorschläge, wenn das Feld (noch) kein Auswahlfeld mit eigenen Werten ist */
export const FOLGEAKTION_VORSCHLAEGE = ['Keine (nur ablegen)', FOLGEAKTION_VEREIN, FOLGEAKTION_EINREICHER, 'Prüfen und freigeben', 'Buchen (FI-Beleg)', 'An Kassenwart weiterleiten', 'An Vorstand weiterleiten', 'Rückfrage klären', 'Wiedervorlage'];

/** Auswahlwerte eines Select-Felds (Paperless ≥ 2.13: {id,label}, älter: Texte) */
const optionen = (f: { extra_data?: { select_options?: (string | { id: string; label: string })[] } } | null) =>
  (f?.extra_data?.select_options ?? []).map((o) => (typeof o === 'string' ? o : o.label)).filter(Boolean);
/** „Zahlung durch Verein“ steht immer zur Wahl; fehlt der Wert im Auswahlfeld von Paperless, wird er beim ersten Gebrauch ergänzt */
const mitVerein = (l: string[]) => (l.some(istZahlungVerein) ? l : [...l, FOLGEAKTION_VEREIN]);
export interface UploadErgebnis { id: number | null; text: string; state: 'Positive' | 'Critical' | 'Negative' }

/** Stammdaten aus Paperless für die Auswahlfelder */
export async function stammLesen(v: Verein) {
  const leer = { feld: FOLGEAKTION_FELD, vorhanden: false, auswahl: false, optionen: FOLGEAKTION_VORSCHLAEGE };
  if (!plAktiv(v)) return { paperless: false, dokumenttypen: [], korrespondenten: [], tags: [], speicherpfade: [], heute: heute(), folgeaktion: leer };
  const pl = paperless(v);
  const sort = (l: { id: number; name: string }[]) => l.map((x) => ({ id: x.id, name: x.name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const f = await pl.feldDetails(FOLGEAKTION_FELD).catch(() => null);
  const auswahl = f?.data_type === 'select' && optionen(f).length > 0;
  return {
    paperless: true, dokumenttypen: sort(await pl.dokumenttypen()), korrespondenten: sort(await pl.korrespondenten()),
    tags: sort(await pl.tags()), speicherpfade: sort(await pl.speicherpfade()), heute: heute(),
    folgeaktion: { feld: FOLGEAKTION_FELD, vorhanden: !!f, auswahl, optionen: auswahl ? mitVerein(optionen(f)) : FOLGEAKTION_VORSCHLAEGE },
  };
}

/** so lange wartet das Portal im Hintergrund auf ein langsames Paperless (großer Scan), bevor die Folgeaktion entfällt */
const NACHWARTEN = { versuche: 120, pauseMs: 5000 };

/**
 * Eine Datei nach Paperless übertragen; neue Korrespondenten/Tags werden angelegt. Ist Paperless nach 30 Sekunden noch nicht fertig,
 * geht die Antwort zurück und Notiz, Folgeaktion und Status folgen im Hintergrund; `nachgereicht` bekommt dann die Dokumentnummer.
 */
export async function hochladen(v: Verein, datei: string, inhalt: string, m: Meta, benutzer: string, nachgereicht?: (id: number) => Promise<void>): Promise<UploadErgebnis> {
  if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
  const name = datei.split(/[\\/]/).pop()!.trim();
  const { daten, mime } = dekodieren(name, inhalt);
  dateiPruefen(name, daten.length);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.datum)) throw new BusinessError('Bitte ein Dokumentdatum angeben.');
  const pl = paperless(v);
  let korr = m.korrespondent;
  if (!korr && m.korrespondentNeu.trim()) korr = await pl.korrespondent(m.korrespondentNeu);
  // Tags werden beim Upload nie gesetzt – übergebene Werte (z. B. aus alten Voreinstellungen) bleiben unbeachtet
  const tags: number[] = [];
  try {
    // Titel, Datum, Notiz und Custom Fields laut zentraler Paperless-Zuordnung (Kontext „Dokumenten-Upload“);
    // Dokumenttyp, Korrespondent, Speicherpfad und Tags kommen aus der Auswahl des Benutzers (IDs)
    const werte = { datei: name, titel: m.titel.trim() || name.replace(/\.[^.]+$/, ''), datum: m.datum, heute: heute(), benutzer, verein: v.name, dokid: '' };
    const z = await zuordnen(K.upload, 'tco', werte);
    const task = await pl.upload(daten, name, {
      title: z.title || werte.titel, created: z.created ?? m.datum, correspondent: korr ?? undefined, documentType: m.doktyp ?? undefined,
      storagePath: m.speicherpfad ?? undefined, tags, mime,
    });
    const ergaenzen = async (id: number): Promise<string[]> => {
      const warnungen: string[] = [];
      const z2 = await zuordnen(K.upload, 'tco', { ...werte, dokid: String(id).padStart(6, '0') });
      warnungen.push(...await nachtragen(pl, id, z2, undefined));
      if (m.notiz.trim()) await pl.notizAnlegen(id, `${m.notiz.trim()} (${benutzer}, Vereinsportal)`).catch(() => undefined);
      if (m.folgeaktion?.trim()) warnungen.push(...await folgeaktionEintragen(pl, id, m.folgeaktion.trim()));
      return warnungen;
    };
    const id = await pl.warteAufDokument(task, 30);
    const warnungen = id ? await ergaenzen(id) : [];
    if (!id) {
      void pl.warteAufDokument(task, NACHWARTEN.versuche, NACHWARTEN.pauseMs).then(async (spaet) => {
        if (!spaet) throw new Error('Paperless wurde nicht fertig');
        const w = await ergaenzen(spaet);
        if (w.length) console.warn(`Upload ${name}, Dokument ${spaet}: ${w.join('; ')}`);
        await nachgereicht?.(spaet);
      }).catch((e) => console.error(`Upload ${name}: Folgeaktion nicht nachgetragen – ${(e as Error).message}`));
    }
    return id
      ? { id, text: `Abgelegt als Dokument ${id}${warnungen.length ? ` – ${warnungen.join('; ')}` : ''}`, state: 'Positive' }
      : { id: null, text: 'Übertragen – Paperless verarbeitet die Datei noch', state: 'Critical' };
  } catch (e) {
    if (e instanceof PaperlessError) return { id: null, text: e.message, state: 'Negative' };
    throw e;
  }
}

/**
 * Folgeaktion als Custom Field setzen: Auswahlfeld → passende Option, sonst Text; fehlendes Feld wird als Textfeld angelegt. Ist
 * danach etwas zu zahlen, bekommt das Dokument auch den Status „Offen“ (nur wenn leer) – ohne ihn fehlte es in den Zahlungslisten.
 */
export async function folgeaktionEintragen(pl: ReturnType<typeof paperless>, id: number, wert: string): Promise<string[]> {
  try {
    let f = await pl.feldDetails(FOLGEAKTION_FELD);
    if (!f) f = await pl.feldAnlegen(FOLGEAKTION_FELD, 'string');
    let v: string | number | null = wert;
    if (f.data_type === 'select') {
      v = optionWert(f.extra_data?.select_options ?? [], wert);
      if (v === null && istZahlungVerein(wert)) v = optionWert(await pl.auswahlErgaenzen(f.id, FOLGEAKTION_VEREIN), FOLGEAKTION_VEREIN);
      if (v === null) return [`Folgeaktion „${wert}“ ist im Auswahlfeld „${FOLGEAKTION_FELD}“ nicht vorhanden`];
    }
    const felder: Record<string, string | number> = { [String(f.id)]: v };
    if (istZahlungVerein(wert) || istUeberweisungEinreicher(wert)) {
      const s = await pl.feldDetails('Status');
      const leer = s ? await pl.feldWert(await pl.dokument(id), String(s.id)) : null;
      const offen = s?.data_type === 'select' ? optionWert((s.extra_data?.select_options ?? []) as Option[], 'Offen') : 'Offen';
      if (s && offen !== null && (leer === null || leer === '')) felder[String(s.id)] = offen;
    }
    return await pl.metadatenSetzen(id, { customFields: felder });
  } catch (e) {
    return [`Folgeaktion nicht gesetzt: ${(e as Error).message}`];
  }
}

/** Rechnung, die der Verein direkt bezahlt */
export const istZahlungVerein = (folgeaktion: string) => /zahlung\s+durch\s+(den\s+)?verein/i.test(folgeaktion);

/** Folgeaktion, die beim Kassenwart im Arbeitsvorrat erscheint */
export const istUeberweisungEinreicher = (folgeaktion: string) => /überweisung\s+an\s+einreicher/i.test(folgeaktion);

/** Upload mit Folgeaktion merken (für den Arbeitsvorrat) – das Dokument liegt in Paperless */
export async function uploadMerken(tx: Db, e: { dok_id: number | null; titel: string; datei: string; folgeaktion: string; einreicher: string; benutzer_id?: string | null }): Promise<number | null> {
  if (!e.folgeaktion.trim()) return null;
  const [r] = await tx`insert into tco.upload_folge (dok_id, titel, datei, folgeaktion, einreicher, benutzer_id) values (${e.dok_id}, ${e.titel.trim() || e.datei}, ${e.datei}, ${e.folgeaktion.trim()}, ${e.einreicher}, ${e.benutzer_id || null}) returning id`;
  return Number(r.id);
}
/** Dokumentnummer nachtragen, sobald Paperless fertig ist */
export const uploadDokument = (db: Db, folge: number, dok: number) => db`update tco.upload_folge set dok_id = ${dok} where id = ${folge} and dok_id is null`;

/** als überwiesen gekennzeichneter Upload – für die Push-Nachricht an den Einreicher */
export interface Ueberwiesen { benutzer_id: string | null; titel: string }

export async function uploadErledigen(tx: Db, id: number | null, wer: string): Promise<{ text: string; erledigt: Ueberwiesen[] }> {
  const r = await tx`update tco.upload_folge set erledigt_am = now(), erledigt_von = ${wer}
                      where erledigt_am is null and folgeaktion ~* 'überweisung[[:space:]]+an[[:space:]]+einreicher' and (${id}::int is null or id = ${id}::int)
                      returning id, benutzer_id::text as benutzer_id, titel`;
  if (!r.length) throw new BusinessError('Der Eintrag ist bereits erledigt – bitte die Übersicht aktualisieren.', 404);
  return {
    text: r.length === 1 ? 'Überweisung als erledigt gekennzeichnet.' : `${r.length} Überweisungen als erledigt gekennzeichnet.`,
    erledigt: r.map((x) => ({ benutzer_id: x.benutzer_id as string | null, titel: x.titel as string })),
  };
}

/**
 * Push an den Einreicher, sobald der Kassenwart die Überweisung abgehakt hat (18.12.2026) – erst nach dem Speichern aufrufen.
 * Je Benutzer eine Nachricht (mehrere Belege zusammengefasst); Uploads ohne Benutzer (alte Einträge) gehen leer aus.
 */
export function ueberweisungMelden(erledigt: Ueberwiesen[]): void {
  const je = new Map<string, string[]>();
  for (const e of erledigt) if (e.benutzer_id) je.set(e.benutzer_id, [...(je.get(e.benutzer_id) ?? []), e.titel]);
  for (const [benutzer, titel] of je) {
    const text = titel.length === 1 ? `Der Verein hat dir den Betrag zu „${titel[0]}“ überwiesen.` : `Der Verein hat dir die Beträge zu ${titel.length} eingereichten Belegen überwiesen.`;
    pushStill(() => pushAnBenutzer([benutzer], PUSH.ueberwiesen, { titel: 'Überweisung erfolgt', text, pfad: '/tco/upload' }));
  }
}
