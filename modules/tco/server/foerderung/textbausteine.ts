/**
 * Textbausteine der Förderschreiben (Einstellungen → Förderung → „Texte der Schreiben“): der Wortlaut von Antrag und
 * Verwendungsnachweis als geordnete Abschnitte. Jeder Abschnitt ist formatierter Text wie in den Protokollen der
 * Vorstandssitzungen (vorstand/format.ts) mit Platzhaltern wie {{verein.name}} – dieselben wie in den Word-Vorlagen.
 * Tabellen-, Listen- und Textbaustein-Platzhalter stehen allein in einer Zeile.
 *
 * Ohne eigene Zeilen gelten die mitgelieferten Texte (STANDARD, Wortlaut der bisherigen Word-Vorlagen des Vereins).
 * Für eine Förderstelle kann ein abweichender Satz gepflegt werden; sonst gilt der Satz für alle Förderstellen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';

export const TB_ARTEN = ['ANTRAG', 'NACHWEIS'] as const;
export type TbArt = (typeof TB_ARTEN)[number];
export const TB_ART_TEXT: Record<TbArt, string> = { ANTRAG: 'Antrag auf Zuschuss', NACHWEIS: 'Fertigstellung / Verwendungsnachweis' };
/** Schlüssel der Vorlage „aus den Textbausteinen“ im Dialog des Schreibens */
export const tbKey = (art: TbArt) => `tb:${art}`;
export const tbArtAus = (key: string): TbArt | null => (TB_ARTEN as readonly string[]).includes(key.replace(/^tb:/, '')) && key.startsWith('tb:') ? key.slice(3) as TbArt : null;

export interface Baustein {
  /** „betreff“ = Betreffzeile (Pflicht, ohne Überschrift, etwas größer); sonst frei */
  schluessel: string;
  ueberschrift: string;
  text: string;
  neue_seite: boolean;
  aktiv: boolean;
}
export const BETREFF = 'betreff';

const b = (schluessel: string, ueberschrift: string, text: string, neue_seite = false): Baustein => ({ schluessel, ueberschrift, text, neue_seite, aktiv: true });

export const STANDARD: Record<TbArt, Baustein[]> = {
  ANTRAG: [
    b(BETREFF, '', '**Antrag auf Zuschuss: {{projekt.bezeichnung}}**\n{{foerderung.bezug}}'),
    b('anschreiben', '', [
      '{{foerderung.anrede}}', '', '{{text.anlass}}', '', '{{eigenleistung.satz}}', '',
      'Im Anhang finden Sie die detaillierte Aufstellung aller Angebote der von uns ausgewählten Handwerksbetriebe sowie den Umfang der geplanten Eigenleistungen und der damit einhergehenden Materialkosten.', '',
      '{{foerderung.vergabe_satz}} Die Durchführbarkeit der aufgeführten Maßnahmen ist durch eigene Mittel sichergestellt.', '',
      'Wir bitten Sie, die Förderbarkeit unserer Maßnahme wohlwollend zu prüfen und uns den Eingang unseres Antrages zu bestätigen. {{foerderung.vorzeitig_satz}}',
    ].join('\n')),
    b('gruss', '', 'Mit freundlichen Grüßen\n\n{{unterschrift}}\n\n{{unterzeichner.name}}\n{{unterzeichner.funktion}}\n\n{{unterzeichner.rueckantwort}}'),
    b('verein', 'Angaben zum Verein', [
      'Weitere Informationen zu unserem Verein und dem beschriebenen Vorhaben:', '',
      '**Vereinszweck:** {{verein.zweck}}', '**Gemeinnützigkeit:** {{gemeinnuetzigkeit.kurz}}', '',
      '**Anzahl der Mannschaften**', '{{tabelle.mannschaften}}', '',
      '**Mitgliederzahl** (Stand {{mitglieder.stichtag}})', '{{tabelle.mitglieder}}', '',
      '**Eigentums-/Besitzverhältnisse der Sportanlage**', '{{verein.sportanlage}}',
    ].join('\n'), true),
    b('bericht', 'Erläuterungsbericht mit Baubeschreibung und Bauzeitplan', [
      '{{text.baubeschreibung}}', '', '{{eigenleistung.satz}}', '',
      'Geplant ist die Maßnahme vom {{projekt.termin_beginn}} bis {{projekt.termin_ende}}:', '{{tabelle.terminplan}}',
    ].join('\n')),
    b('kosten', 'Qualifizierte Kostenaufstellung', '{{tabelle.kosten}}'),
    b('finanzierung', 'Finanzierung für das Projekt', '{{tabelle.finanzierung}}\n{{finanzierung.folge_satz}}\n\n{{text.finanzierung}}'),
    b('verantwortliche', 'Benennung der Verantwortlichen', [
      'Seitens {{verein.name}}:', '{{unterzeichner.name}}, {{unterzeichner.anschrift}}', '{{unterzeichner.kontakt}}', '{{unterzeichner.funktion}}',
    ].join('\n')),
    b('gemeinnuetzigkeit', 'Gemeinnützigkeitsbescheinigung', '{{gemeinnuetzigkeit.satz}}'),
    b('beschluss', 'Beschluss der zuständigen Vereinsgremien', '{{beschluss.satz}}'),
    b('anlagen', 'Anlagen', '{{liste.anlagen}}'),
  ],
  NACHWEIS: [
    b(BETREFF, '', '**Abschluss der Maßnahme „{{projekt.bezeichnung}}“**\n{{foerderung.bezug}}'),
    b('anschreiben', '', [
      '{{foerderung.anrede}}', '',
      'wir konnten die Maßnahme „{{projekt.bezeichnung}}“ am {{projekt.fertigstellung}} erfolgreich fertigstellen.', '',
      'Anbei übersenden wir Ihnen die Dokumentation der Ausgaben und Helferstunden einschließlich der Überweisungsbelege zur Nachvollziehbarkeit der Geschäftsvorfälle.', '',
      '{{foerderung.auszahlung_satz}}', '',
      'Für weitere Fragen stehen wir Ihnen jederzeit gerne zur Verfügung.',
    ].join('\n')),
    b('gruss', '', 'Mit freundlichen Grüßen\n\n{{unterschrift}}\n\n{{unterzeichner.name}}\n{{unterzeichner.funktion}}\n\n{{unterzeichner.rueckantwort}}'),
    b('anlagen', 'Anlagen', '{{liste.anlagen}}'),
    b('kosten', 'Qualifizierte Kostenaufstellung', '{{tabelle.kosten_ist}}', true),
    b('buchungen', 'Ausgaben laut Buchhaltung', '{{tabelle.ist_buchungen}}'),
    b('kommentierung', 'Kommentierung', '{{text.kommentierung}}\n\n{{liste.abweichungen}}'),
    b('helfer', 'Eigenleistung', 'Die Eigenleistungen wurden erbracht von:\n{{tabelle.helfer}}'),
  ],
};

export type Quelle = 'STELLE' | 'ALLE' | 'STANDARD';

async function zeilen(db: Db, art: TbArt, stelleId: number | null): Promise<Baustein[]> {
  const r = stelleId === null
    ? await db`select schluessel, ueberschrift, text, neue_seite, aktiv from tco.foe_textbausteine where art = ${art} and stelle_id is null order by position, id`
    : await db`select schluessel, ueberschrift, text, neue_seite, aktiv from tco.foe_textbausteine where art = ${art} and stelle_id = ${stelleId} order by position, id`;
  return r.map((x) => ({ schluessel: x.schluessel as string, ueberschrift: x.ueberschrift as string, text: x.text as string, neue_seite: !!x.neue_seite, aktiv: !!x.aktiv }));
}

/**
 * Textbausteine für eine Art: der Satz der Förderstelle, sonst der für alle Förderstellen, sonst die mitgelieferten.
 * genau = nur den Satz dieser Auswahl suchen (Pflege in den Einstellungen): ohne eigenen Satz kommt der, der gilt.
 */
export async function bausteineLesen(db: Db, art: TbArt, stelleId: number | null): Promise<{ bausteine: Baustein[]; quelle: Quelle }> {
  if (stelleId !== null) {
    const s = await zeilen(db, art, stelleId);
    if (s.length) return { bausteine: s, quelle: 'STELLE' };
  }
  const a = await zeilen(db, art, null);
  if (a.length) return { bausteine: a, quelle: 'ALLE' };
  return { bausteine: STANDARD[art].map((x) => ({ ...x })), quelle: 'STANDARD' };
}

/** Satz ersetzen (Reihenfolge = Reihenfolge der Liste); der Betreff muss dabei sein */
export async function bausteineSichern(tx: Db, art: TbArt, stelleId: number | null, liste: Baustein[], wer: string): Promise<void> {
  if (!liste.some((x) => x.schluessel === BETREFF && x.aktiv && x.text.trim())) throw new BusinessError('Der Abschnitt „Betreff“ darf nicht fehlen oder leer sein.');
  if (new Set(liste.map((x) => x.schluessel)).size !== liste.length) throw new BusinessError('Ein Abschnitt kommt doppelt vor.');
  if (stelleId !== null) {
    const [s] = await tx`select id from tco.foe_stellen where id = ${stelleId}`;
    if (!s) throw new BusinessError('Die Förderstelle gibt es nicht (mehr).', 404);
    await tx`delete from tco.foe_textbausteine where art = ${art} and stelle_id = ${stelleId}`;
  } else await tx`delete from tco.foe_textbausteine where art = ${art} and stelle_id is null`;
  let pos = 0;
  for (const x of liste) {
    pos += 10;
    await tx`insert into tco.foe_textbausteine (art, stelle_id, position, schluessel, ueberschrift, text, neue_seite, aktiv, geaendert_von)
             values (${art}, ${stelleId}, ${pos}, ${x.schluessel.trim()}, ${x.schluessel === BETREFF ? '' : x.ueberschrift.trim()}, ${x.text.replace(/\r\n?/g, '\n').trim()},
                     ${x.schluessel === BETREFF ? false : x.neue_seite}, ${x.aktiv}, ${wer})`;
  }
}

/** eigenen Satz verwerfen: danach gilt wieder der übergeordnete (alle Förderstellen bzw. mitgeliefert) */
export async function bausteineZuruecksetzen(tx: Db, art: TbArt, stelleId: number | null): Promise<number> {
  const r = stelleId === null
    ? await tx`delete from tco.foe_textbausteine where art = ${art} and stelle_id is null returning id`
    : await tx`delete from tco.foe_textbausteine where art = ${art} and stelle_id = ${stelleId} returning id`;
  return r.length;
}
