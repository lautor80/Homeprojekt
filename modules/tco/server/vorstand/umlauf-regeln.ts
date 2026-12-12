import { addTage, dat, eur } from '../format.js';
import { beschlussHash } from './signatur-regeln.js';

/**
 * Umlaufbeschluss (Online-Freigabe zwischen den Sitzungen) – Regeln ohne Datenbank (auch für Tests und die Oberfläche).
 *
 * Rechtlicher Rahmen: Ohne Sitzung ist ein Vorstandsbeschluss nur gültig, wenn alle Vorstandsmitglieder in Textform zustimmen
 * (§ 28 i. V. m. § 32 Abs. 3 BGB). Die Satzung oder eine Geschäftsordnung kann anderes regeln (§ 40 BGB) – dann „Mehrheit“
 * mit Angabe der Grundlage. Die Regel wird beim Start in den Umlauf übernommen; spätere Änderungen der Einstellung wirken nicht.
 *
 *  - EINSTIMMIG: angenommen, sobald alle Berechtigten zugestimmt haben. Ablehnung, Enthaltung oder fehlende Stimme bei
 *    Fristende = nicht zustande gekommen. Haben alle abgestimmt, steht das Ergebnis sofort fest.
 *  - MEHRHEIT: Ergebnis, wenn alle abgestimmt haben oder die Frist vorbei ist: angenommen bei mehr Zustimmung als Ablehnung,
 *    wenn mindestens die Hälfte der Berechtigten abgestimmt hat (sonst nicht zustande gekommen).
 *  - „In Sitzung besprechen“ (SITZUNG) von irgendeinem Berechtigten beendet den Umlauf sofort: Das Thema geht in die Sitzung.
 */
export type UmlaufStimme = 'ZUSTIMMUNG' | 'ABLEHNUNG' | 'ENTHALTUNG' | 'SITZUNG';
export type UmlaufRegel = 'EINSTIMMIG' | 'MEHRHEIT';
export type UmlaufStatus = 'OFFEN' | 'ANGENOMMEN' | 'NICHT_ZUSTANDE' | 'SITZUNG' | 'ZURUECKGEZOGEN';

export const UMLAUF_STIMMEN: UmlaufStimme[] = ['ZUSTIMMUNG', 'ABLEHNUNG', 'ENTHALTUNG', 'SITZUNG'];
export const UMLAUF_STIMME_TEXT: Record<UmlaufStimme, string> = {
  ZUSTIMMUNG: 'Zustimmung', ABLEHNUNG: 'Ablehnung', ENTHALTUNG: 'Enthaltung', SITZUNG: 'In Sitzung besprechen',
};
export const UMLAUF_STATUS_TEXT: Record<UmlaufStatus, string> = {
  OFFEN: 'läuft', ANGENOMMEN: 'angenommen', NICHT_ZUSTANDE: 'nicht zustande gekommen', SITZUNG: 'in die Sitzung verschoben', ZURUECKGEZOGEN: 'zurückgezogen',
};
export const UMLAUF_REGEL_TEXT: Record<UmlaufRegel, string> = {
  EINSTIMMIG: 'einstimmig – alle Vorstandsmitglieder müssen zustimmen (§ 32 Abs. 3 BGB)',
  MEHRHEIT: 'Mehrheit – mehr Zustimmung als Ablehnung, mindestens die Hälfte stimmt ab',
};
/** Titel des Tagesordnungspunkts im nächsten Protokoll */
export const UMLAUF_TOP = 'Umlaufbeschlüsse seit der letzten Sitzung';
/** Frist: mindestens 2, höchstens 60 Tage */
export const FRIST_MIN = 2, FRIST_MAX = 60;

/** Fingerabdruck des Wortlauts – wie bei den Stimmen je Beschluss */
export const umlaufHash = (text: string) => beschlussHash(text);

export interface Berechtigter { adrnr: string; name: string; rolle: string | null }
export interface UmlaufStimmZeile { id: number; adrnr: string; name: string; stimme: UmlaufStimme; kommentar: string | null; erstellt_am: string; weg: string }

/** je Person die letzte Stimme (frühere bleiben im Verlauf) */
export function letzteStimmen(z: UmlaufStimmZeile[]): Map<string, UmlaufStimmZeile> {
  const m = new Map<string, UmlaufStimmZeile>();
  for (const s of [...z].sort((a, b) => a.erstellt_am.localeCompare(b.erstellt_am) || a.id - b.id)) m.set(s.adrnr, s);
  return m;
}

export interface Zaehlung { zustimmung: number; ablehnung: number; enthaltung: number; sitzung: number; abgegeben: number; berechtigt: number; fehlen: string[] }

/** gültige Stimmen der Berechtigten zählen (Stimmen anderer zählen nicht) */
export function zaehlen(berechtigte: Berechtigter[], stimmen: UmlaufStimmZeile[]): Zaehlung {
  const l = letzteStimmen(stimmen.filter((s) => berechtigte.some((b) => b.adrnr === s.adrnr)));
  const n = (st: UmlaufStimme) => [...l.values()].filter((s) => s.stimme === st).length;
  return {
    zustimmung: n('ZUSTIMMUNG'), ablehnung: n('ABLEHNUNG'), enthaltung: n('ENTHALTUNG'), sitzung: n('SITZUNG'), abgegeben: l.size,
    berechtigt: berechtigte.length, fehlen: berechtigte.filter((b) => !l.has(b.adrnr)).map((b) => b.name),
  };
}

export interface Auswertung { status: UmlaufStatus; text: string }

/** Ergebnis nach Regel und Stand; OFFEN = noch nicht entschieden */
export function auswerten(regel: UmlaufRegel, z: Zaehlung, fristVorbei: boolean): Auswertung {
  if (z.sitzung) return { status: 'SITZUNG', text: `${z.sitzung === 1 ? 'Ein Vorstandsmitglied möchte' : `${z.sitzung} Vorstandsmitglieder möchten`} das Thema in der Sitzung besprechen.` };
  const alle = z.abgegeben >= z.berechtigt;
  if (regel === 'EINSTIMMIG') {
    if (z.berechtigt > 0 && z.zustimmung === z.berechtigt) return { status: 'ANGENOMMEN', text: `Einstimmig angenommen (${z.zustimmung} von ${z.berechtigt} Zustimmungen).` };
    if (!alle && !fristVorbei) return { status: 'OFFEN', text: '' };
    const gruende = [
      z.ablehnung && `${z.ablehnung} Ablehnung${z.ablehnung === 1 ? '' : 'en'}`, z.enthaltung && `${z.enthaltung} Enthaltung${z.enthaltung === 1 ? '' : 'en'}`,
      z.fehlen.length && `keine Stimme von ${z.fehlen.join(', ')}`,
    ].filter(Boolean).join(', ');
    return { status: 'NICHT_ZUSTANDE', text: `Nicht zustande gekommen – ein Umlaufbeschluss braucht die Zustimmung aller (${gruende}).` };
  }
  if (!alle && !fristVorbei) return { status: 'OFFEN', text: '' };
  const zahlen = `Zustimmung ${z.zustimmung}, Ablehnung ${z.ablehnung}, Enthaltung ${z.enthaltung}${z.fehlen.length ? `, ohne Stimme ${z.fehlen.length}` : ''}`;
  if (z.abgegeben * 2 < z.berechtigt) return { status: 'NICHT_ZUSTANDE', text: `Nicht zustande gekommen – weniger als die Hälfte hat abgestimmt (${zahlen}).` };
  if (z.zustimmung > z.ablehnung) return { status: 'ANGENOMMEN', text: `Mit Mehrheit angenommen (${zahlen}).` };
  return { status: 'NICHT_ZUSTANDE', text: `Abgelehnt – keine Mehrheit (${zahlen}).` };
}

/** Frist vorbei: der letzte Tag (bis 24 Uhr) liegt vor heute */
export const fristVorbei = (frist: string, heute: string) => frist < heute;

/** Frist prüfen (Fehlertext oder null) */
export function fristFehler(frist: string, heute: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(frist)) return 'Frist im Format JJJJ-MM-TT.';
  if (frist < addTage(heute, FRIST_MIN)) return `Die Frist muss mindestens ${FRIST_MIN} Tage lang sein (frühestens ${dat(addTage(heute, FRIST_MIN))}).`;
  if (frist > addTage(heute, FRIST_MAX)) return `Die Frist darf höchstens ${FRIST_MAX} Tage lang sein (spätestens ${dat(addTage(heute, FRIST_MAX))}).`;
  return null;
}

/** Betragsgrenze für „Kleinigkeiten“ (Fehlertext oder null) */
export function betragFehler(betrag: number | null, max: number | null): string | null {
  if (betrag == null || max == null) return null;
  if (betrag > max) return `Der Betrag ${eur(betrag)} liegt über der Grenze für Umlaufbeschlüsse (${eur(max)}) – bitte in der Sitzung beschließen.`;
  return null;
}

/** Wer nicht online abstimmen kann (kein Portalzugang): bei „einstimmig“ wäre der Umlauf aussichtslos */
export function ohneZugangFehler(regel: UmlaufRegel, ohne: string[]): string | null {
  if (!ohne.length) return null;
  const wer = ohne.join(', ');
  return regel === 'EINSTIMMIG'
    ? `${wer} ${ohne.length === 1 ? 'hat' : 'haben'} keinen Portalzugang und ${ohne.length === 1 ? 'kann' : 'können'} nicht online abstimmen – ein einstimmiger Umlauf käme nie zustande. Bitte zuerst den Zugang einrichten oder in der Sitzung beschließen.`
    : null;
}

/** Zeile für das Protokoll (TOP-Text) je abgeschlossenem Umlauf */
export function protokollZeile(u: {
  nr: string | null; titel: string; status: UmlaufStatus; start: string; ende: string; regel: UmlaufRegel; ergebnis_text: string | null;
  stimmen: { name: string; stimme: UmlaufStimme; am: string }[]; paperless_id: number | null;
}): string {
  const kopf = u.nr ? `**${u.nr} „${u.titel}“**` : `**„${u.titel}“**`;
  const zeitraum = `im Umlauf vom ${dat(u.start)} bis ${dat(u.ende)} (${u.regel === 'EINSTIMMIG' ? 'einstimmig erforderlich' : 'Mehrheit'})`;
  const namen = (st: UmlaufStimme) => u.stimmen.filter((s) => s.stimme === st).map((s) => s.name);
  const teile = UMLAUF_STIMMEN.map((st) => (namen(st).length ? `${UMLAUF_STIMME_TEXT[st]}: ${namen(st).join(', ')}` : '')).filter(Boolean);
  return [
    `${kopf} – ${zeitraum}: ${UMLAUF_STATUS_TEXT[u.status]}.`,
    u.ergebnis_text ? `- ${u.ergebnis_text}` : '',
    teile.length ? `- ${teile.join(' · ')}` : '',
    u.paperless_id ? `- Stimmliste mit Zeitpunkten in Paperless (DOKID ${String(u.paperless_id).padStart(6, '0')})` : '',
  ].filter(Boolean).join('\n');
}

/** Adresse der Abstimmung (Handy, E-Mail, Push) – die Person kommt aus der Anmeldung, der Link trägt kein Geheimnis */
export const umlaufPfad = (id: number) => `/tco/umlauf?u=${id}`;
export const umlaufLink = (portal: string, id: number) => `${portal.replace(/\/+$/, '')}${umlaufPfad(id)}`;

// ---------------------------------------------------------------- Generalversammlung: Liste der Umlaufbeschlüsse

/** Tagesordnungspunkt der GV mit den angenommenen Umlaufbeschlüssen seit der letzten GV (nach dem Bericht des Präsidenten) */
export const UMLAUF_GV_TOP = 'Umlaufbeschlüsse des Vorstands seit der letzten Generalversammlung';
export const UMLAUF_GV_ANFANG = '<!-- Umlaufbeschlüsse -->';
export const UMLAUF_GV_ENDE = '<!-- /Umlaufbeschlüsse -->';

/** Zeitraum: nach der letzten ordentlichen GV bis einschließlich dieser; ohne frühere GV im Portal das Jahr davor */
export function gvUmlaufZeitraum(datum: string, letzteGv: string | null): { von: string; bis: string } {
  if (letzteGv && letzteGv < datum) return { von: addTage(letzteGv, 1), bis: datum };
  return { von: addTage(`${Number(datum.slice(0, 4)) - 1}${datum.slice(4)}`, 1), bis: datum };
}

/** Block für den Text des GV-Punkts: je angenommenem Umlaufbeschluss eine Zeile, ältester zuerst */
export function gvUmlaufBlock(z: { von: string; bis: string }, l: { nr: string | null; titel: string; ende: string; sitzung: string | null }[]): string {
  const kopf = `Angenommene Umlaufbeschlüsse vom ${dat(z.von)} bis ${dat(z.bis)} (zur Kenntnis):`;
  const zeilen = l.length
    ? l.map((u) => `- ${u.nr ? `**${u.nr}** ` : ''}„${u.titel}“ – beschlossen am ${dat(u.ende)}${u.sitzung ? `, im Protokoll ${u.sitzung}` : ''}`)
    : ['- keine Umlaufbeschlüsse in diesem Zeitraum'];
  return [UMLAUF_GV_ANFANG, kopf, '', ...zeilen, UMLAUF_GV_ENDE].join('\n');
}

/** Block im Text ersetzen bzw. anhängen – übriger Text des Punkts bleibt */
export function gvUmlaufEinsetzen(text: string | null | undefined, block: string): string {
  const t = text ?? '';
  const a = t.indexOf(UMLAUF_GV_ANFANG);
  const e = t.indexOf(UMLAUF_GV_ENDE);
  if (a >= 0 && e > a) return `${t.slice(0, a)}${block}${t.slice(e + UMLAUF_GV_ENDE.length)}`;
  return t.trim() ? `${t.trimEnd()}\n\n${block}` : block;
}
