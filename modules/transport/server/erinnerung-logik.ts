/**
 * Erinnerung an die Frachtführer am Lade- und Entladetag – reine Regeln ohne Datenbank (Test: server/test/transport_erinnerung.test.ts).
 * Doku: docs/transport/erinnerung-an-frachtfuehrer.md
 *
 *  - eine E-Mail je Frachtführer (gleiche E-Mail-Adresse) mit allen seinen Fahrten, die heute laden oder entladen
 *  - wer für den Termin schon „in Ordnung“ gemeldet hat oder schon erinnert wurde, bekommt keine weitere
 *  - eine Rückmeldung gilt für ihren Termin: Wird er verschoben, ist sie hinfällig und am neuen Tag wird wieder erinnert
 */
import { antwortBlock } from './erinnerung-antwort-logik.js';
import { adressListe, anrede, sprache, type Empfaenger, type MailtextVorlage } from './sammelversand-logik.js';

export type TerminArt = 'L' | 'E';
export type RueckmeldungStatus = 'offen' | 'ok' | 'problem';
export interface StopTermine {
  plzort: string | null; datum: string | null; zeit: string | null;
  plzort_e: string | null; datum_e: string | null; zeit_e: string | null;
}
export interface TerminOrt { datum: string | null; zeit: string | null; ort: string | null }

/** gespeicherte Zeile aus transport.rueckmeldungen */
export interface RueckmeldungZeile {
  pos: number; art: TerminArt; datum: string | null; status: RueckmeldungStatus; notiz: string | null;
  gemeldetAm: string | null; gemeldetVon: string | null; erinnertAm: string | null; erinnertModus: 'entwurf' | 'senden' | null; fehler: string | null;
  quelle: 'hand' | 'link' | 'mail' | null; antwort: string | null;
}

/** eine Fahrt mit allem, was die Erinnerung braucht */
export interface ErinnerungFahrt {
  auftragsnr: string; pos: number; kennung: string; kennzeichen: string | null;
  /** weder fakturiert noch ohne Rechnung abgeschlossen */
  offen: boolean;
  nichtErinnern: boolean;
  empfaenger: Empfaenger | null;
  laden: TerminOrt; entladen: TerminOrt;
  zeilen: RueckmeldungZeile[];
}

/** Stelle, an der zuletzt entladen wird: der zweite Stop, wenn er eine Entladestelle hat, sonst der erste (wie ladeTermine) */
export const letzteEntladung = (stops: StopTermine[]): number => {
  const s = stops[1];
  return s && (s.plzort_e?.trim() || s.datum_e || s.zeit_e?.trim()) ? 1 : 0;
};

/**
 * Lade- und Entladetermin einer Fahrt. Abweichende Termine der Fahrt gehen vor. Lädt eine Fahrt später, als der Auftrag entlädt, und
 * hat kein eigenes Entladedatum, ist ihr Entladetag unbekannt – sonst ginge die Erinnerung am falschen Tag hinaus.
 */
export function fahrtTermine(stops: StopTermine[], f: { ladedatum: string | null; entladedatum: string | null }): { laden: TerminOrt; entladen: TerminOrt } {
  const s1 = stops[0];
  const e = stops[letzteEntladung(stops)];
  const laden = { datum: f.ladedatum ?? s1?.datum ?? null, zeit: s1?.zeit?.trim() || null, ort: s1?.plzort?.trim() || null };
  let datum = f.entladedatum ?? e?.datum_e ?? null;
  if (!f.entladedatum && f.ladedatum && datum && datum < f.ladedatum) datum = null;
  return { laden, entladen: { datum, zeit: e?.zeit_e?.trim() || null, ort: e?.plzort_e?.trim() || null } };
}

/** Rückmeldung zum aktuellen Termin; eine Zeile zu einem früheren Termin zählt nicht */
export function gueltig(f: Pick<ErinnerungFahrt, 'zeilen' | 'laden' | 'entladen'>, art: TerminArt): RueckmeldungZeile | null {
  const t = art === 'L' ? f.laden : f.entladen;
  return f.zeilen.find((z) => z.art === art && z.datum === t.datum) ?? null;
}

/** Rückmeldung für die Oberfläche; status null = noch nichts zu melden (nicht heute, nie erinnert) */
export interface RueckmeldungSicht {
  datum: string | null; faellig: boolean; status: RueckmeldungStatus | null; notiz: string | null; am: string | null; von: string | null;
  erinnertAm: string | null; entwurf: boolean; fehler: string | null;
  /** Antwort des Frachtführers, die jemand ansehen muss (nicht eindeutig oder von Hand schon etwas eingetragen) */
  antwort: string | null;
}
export interface FahrtRueckmeldung { pos: number; mail: boolean; laden: RueckmeldungSicht; entladen: RueckmeldungSicht }

export function sicht(f: ErinnerungFahrt, heute: string): FahrtRueckmeldung {
  const eine = (art: TerminArt): RueckmeldungSicht => {
    const datum = (art === 'L' ? f.laden : f.entladen).datum;
    const z = gueltig(f, art);
    const faellig = f.offen && !f.nichtErinnern && datum === heute;
    // Auftrag abgerechnet oder ausgeblendet: Fehlendes ist nicht mehr offen
    const status = z && (z.status !== 'offen' || f.offen) ? z.status : faellig ? 'offen' : null;
    return {
      datum, faellig, status, notiz: z?.notiz ?? null, am: z?.gemeldetAm ?? null, von: z?.gemeldetVon ?? null,
      erinnertAm: z?.erinnertAm ?? null, entwurf: z?.erinnertModus === 'entwurf', fehler: z?.fehler ?? null, antwort: z?.antwort ?? null,
    };
  };
  return { pos: f.pos, mail: !!adressListe(f.empfaenger?.email ?? '').length, laden: eine('L'), entladen: eine('E') };
}

export interface ErinnerungTermin { fahrt: ErinnerungFahrt; art: TerminArt; termin: TerminOrt }
export interface ErinnerungMail { an: string; empfaenger: Empfaenger; termine: ErinnerungTermin[]; objekt: string; betreff: string; text: string }
export interface ErinnerungPlan { mails: ErinnerungMail[]; ohneAdresse: ErinnerungTermin[] }

const tagMonat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const MONATE_E = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** „2026_0003-1 (WND-MT 101): Laden in 66111 Saarbrücken, geplant 07:00“ */
export function terminZeile(t: ErinnerungTermin, s: 'D' | 'E'): string {
  // „Bitte angeben“ ist die Vorbelegung neuer Aufträge, kein Kennzeichen
  const kz = t.fahrt.kennzeichen?.trim();
  const kopf = `${t.fahrt.kennung}${kz && kz !== 'Bitte angeben' ? ` (${kz})` : ''}`;
  const was = s === 'D' ? (t.art === 'L' ? 'Laden' : 'Entladen') : t.art === 'L' ? 'loading' : 'unloading';
  return `${kopf}: ${was}${t.termin.ort ? ` in ${t.termin.ort}` : ''}${t.termin.zeit ? `, ${s === 'D' ? 'geplant' : 'planned'} ${t.termin.zeit}` : ''}`;
}

export function mailBauen(empfaenger: Empfaenger, termine: ErinnerungTermin[], heute: string, vorlagen: MailtextVorlage[], o: { link: string | null; code: string | null } = { link: null, code: null }): Pick<ErinnerungMail, 'objekt' | 'betreff' | 'text'> {
  const s = sprache(empfaenger);
  const kennungen = [...new Set(termine.map((t) => t.fahrt.kennung))];
  const kurz = kennungen.length > 3 ? `${kennungen.slice(0, 3).join(', ')} +${kennungen.length - 3}` : kennungen.join(', ');
  const zeilen = termine.map((t) => terminZeile(t, s)).join('\n');
  const vorlage = vorlagen.find((v) => v.art === 'U' && v.sprache === s)?.text ?? '';
  // ohne Platzhalter {TERMINE} stehen die Termine am Ende – ohne sie wäre die Bitte nicht zu beantworten
  const text = (vorlage.includes('{TERMINE}') ? vorlage : `${vorlage}\n\n{TERMINE}`.trim())
    .replace(/\{ANREDE\}/g, () => anrede(empfaenger)).replace(/\{TERMINE\}/g, () => zeilen);
  const block = antwortBlock(termine.map((t) => ({ kennung: t.fahrt.kennung, art: t.art })), s, o);
  return {
    objekt: kennungen.join(', '),
    betreff: (s === 'D' ? `Bitte um kurzes Update: Termine heute, ${tagMonat(heute)} (${kurz})`
      : `Short update please: appointments today, ${Number(heute.slice(8, 10))} ${MONATE_E[Number(heute.slice(5, 7)) - 1]} (${kurz})`) + (o.code ? ` [${o.code}]` : ''),
    // selbst geänderter Text ohne {ANTWORT}: Link und Formular stehen am Ende
    text: text.includes('{ANTWORT}') ? text.replace(/\{ANTWORT\}/g, () => block) : o.link || o.code ? `${text}\n\n${block}` : text,
  };
}

/** Wer wird heute woran erinnert? nochmal = auch schon Erinnerte (Knopf „Nochmal erinnern“); „in Ordnung“ bleibt immer außen vor */
export function erinnerungenPlanen(
  fahrten: ErinnerungFahrt[], heute: string, o: { laden: boolean; entladen: boolean; nochmal?: boolean }, vorlagen: MailtextVorlage[],
): ErinnerungPlan {
  const je = new Map<string, { an: string; empfaenger: Empfaenger; termine: ErinnerungTermin[] }>();
  const ohneAdresse: ErinnerungTermin[] = [];
  const sortiert = [...fahrten].sort((a, b) => a.auftragsnr.localeCompare(b.auftragsnr) || a.pos - b.pos);
  for (const fahrt of sortiert) {
    if (!fahrt.offen || fahrt.nichtErinnern) continue;
    for (const art of ['L', 'E'] as const) {
      if (!(art === 'L' ? o.laden : o.entladen)) continue;
      const termin = art === 'L' ? fahrt.laden : fahrt.entladen;
      if (termin.datum !== heute) continue;
      const z = gueltig(fahrt, art);
      if (z?.status === 'ok' || (!o.nochmal && (z?.erinnertAm || z?.status === 'problem'))) continue;
      const t = { fahrt, art, termin };
      const adressen = adressListe(fahrt.empfaenger?.email ?? '');
      if (!fahrt.empfaenger || !adressen.length) { ohneAdresse.push(t); continue; }
      const k = adressen.map((x) => x.toLowerCase()).sort().join(',');
      const g = je.get(k) ?? { an: adressen.join(', '), empfaenger: fahrt.empfaenger, termine: [] };
      g.termine.push(t);
      je.set(k, g);
    }
  }
  return { mails: [...je.values()].map((g) => ({ ...g, ...mailBauen(g.empfaenger, g.termine, heute, vorlagen) })), ohneAdresse };
}
