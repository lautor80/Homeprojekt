import { BusinessError } from '../../../../server/src/errors.js';
import { voruebergehenderFehler } from '../../../../server/src/lib/mailzustellung.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { condense } from '../format.js';
import { kontaktLesen, mailSenden } from '../kommunikation.js';
import { mailtextVorlage } from '../mailtexte.js';
import type { Db, Verein } from '../verein.js';
import { anredeText, einsetzen, grussHtml, motivGueltig, seitSatz, VORLAGE_SCHLUESSEL, vorlageArt, type GrussArt, type VorlageArt } from './grusskarte.js';
import { cfgLesen, gruesseLesen, keinGruss, keinGrussLesen, personenLesen } from './logik.js';
import { alleGeburtstage, anlassJahr, anlassSchluessel, anlassText, gueltigesDatum, istJubilaeum, istRund, jahrestag, tageZwischen } from './regeln.js';

/**
 * Gratulieren per E-Mail (Mitglieder → Geburtstage und Jubiläen): Vorbelegung je Anlass (Standardtext bzw. eigener Text aus
 * Einstellungen → E-Mail-Texte, mit den Werten des Mitglieds gefüllt), Versand als HTML-E-Mail im Vereinslayout (grusskarte.ts)
 * mit dem angemeldeten Benutzer als Absender, Testmail an sich selbst und „Allen heute gratulieren“. Wer keinen
 * Geburtstagsglückwunsch möchte (tco.kein_glueckwunsch, in der Liste umschaltbar), bekommt keinen – auch nicht über „Allen heute“. Jeder Glückwunsch steht
 * in tco.glueckwuensche (wer, wann, an welche Adresse) und im E-Mail-Protokoll.
 */

export const ANWENDUNG = 'Glückwunsch';
const ADRESSE = /^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/;

/** name: wer sendet (E-Mail-Protokoll, „gesendet von“); unterschrift: Platzhalter {Absender} im Text, sonst der Name (Job: Unterschrift aus den Einstellungen) */
export interface Absender { name: string; email: string | null; unterschrift?: string }
const unterschrift = (w: Absender) => w.unterschrift?.trim() || w.name;
export interface GrussAnlass {
  adrnr: string; name: string; vorname: string; art: GrussArt; zahl: number; datum: string; tage: number; rund: boolean;
  an: string; vorlage: VorlageArt; betreff: string; text: string;
  /** das Mitglied möchte keinen Geburtstagsglückwunsch – senden geht dann nicht (Testmail schon) */
  keinGruss: boolean;
}

/** Mitglied und Anlass prüfen und die Vorbelegung füllen */
export async function grussVorbereiten(db: Db, v: Verein, adrnr: string, art: GrussArt, zahl: number, absender: string, heute: string): Promise<GrussAnlass> {
  const [m] = await db`select adrnr, vorname, nachname, geburtsdatum, eintritt, austritt, geschlecht, anrede from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Dieses Mitglied gibt es nicht.', 404);
  const basis: string | null = art === 'GEBURTSTAG' ? m.geburtsdatum : m.eintritt;
  if (!gueltigesDatum(basis)) throw new BusinessError(art === 'GEBURTSTAG' ? 'Zu diesem Mitglied ist kein Geburtsdatum hinterlegt.' : 'Zu diesem Mitglied ist kein Eintrittsdatum hinterlegt.');
  if (!Number.isInteger(zahl) || zahl < 1) throw new BusinessError('Bitte das Alter bzw. die Mitgliedsjahre angeben.');
  const jahr = anlassJahr(basis, zahl);
  const datum = jahrestag(basis, jahr);
  const stufen = await cfgLesen(db);
  const rund = art === 'GEBURTSTAG' ? istRund(zahl, stufen) : istJubilaeum(zahl, stufen);
  const vorlage = vorlageArt(art, zahl, rund);
  const k = await kontaktLesen(db, adrnr);
  const vorname = (m.vorname ?? '').trim();
  const eintrittsjahr = gueltigesDatum(m.eintritt) ? Number(m.eintritt.slice(0, 4)) : null;
  const werte: Record<string, string> = {
    Anrede: anredeText(vorname, m.geschlecht ?? '', m.anrede ?? ''), Vorname: vorname,
    Alter: art === 'GEBURTSTAG' ? String(zahl) : '', Jahre: eintrittsjahr ? String(jahr - eintrittsjahr) : '',
    Eintrittsjahr: eintrittsjahr ? String(eintrittsjahr) : '', Seit: seitSatz(eintrittsjahr, jahr), Absender: absender,
  };
  const t = await mailtextVorlage(db, v, VORLAGE_SCHLUESSEL[vorlage]);
  return {
    adrnr, name: condense(`${vorname} ${m.nachname ?? ''}`) || adrnr, vorname, art, zahl, datum, tage: tageZwischen(heute, datum), rund,
    an: k?.email ?? '', vorlage, betreff: einsetzen(t.betreff, werte), text: einsetzen(t.text, werte),
    keinGruss: art === 'GEBURTSTAG' && await keinGruss(db, adrnr),
  };
}

export interface GrussEingabe { adrnr: string; art: GrussArt; zahl: number; an: string; betreff: string; text: string; motiv: string; test: boolean }

/** eine oder mehrere Adressen (Komma/Semikolon) prüfen und vereinheitlichen */
export function adressenPruefen(an: string): string {
  const l = an.split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  if (!l.length) throw new BusinessError('Bitte die E-Mail-Adresse angeben.');
  const falsch = l.filter((x) => !ADRESSE.test(x));
  if (falsch.length) throw new BusinessError(`Keine gültige E-Mail-Adresse: ${falsch.join(', ')}`);
  return l.join(', ');
}

/** HTML der E-Mail – dieselbe Funktion zeigt die Oberfläche als Vorschau */
export async function grussKarte(v: Verein, b: Pick<GrussEingabe, 'art' | 'zahl' | 'text' | 'motiv'>): Promise<string> {
  const portal = await portalUrl();
  return grussHtml({ art: b.art, zahl: b.zahl, text: b.text, motiv: b.motiv, verein: v.name, bilder: portal, portal: portal ?? '' });
}

/** senden und (außer bei der Testmail) festhalten; wirft bei einem Fehler des Versands */
export async function grussSenden(db: Db, v: Verein, b: GrussEingabe, wer: Absender, heute: string): Promise<{ text: string; name: string; protokoll: number | null }> {
  if (!motivGueltig(b.motiv)) throw new BusinessError('Dieses Bild gibt es nicht.');
  if (!b.betreff.trim()) throw new BusinessError('Bitte einen Betreff angeben.');
  if (!b.text.trim()) throw new BusinessError('Bitte einen Text angeben.');
  const a = await grussVorbereiten(db, v, b.adrnr, b.art, b.zahl, unterschrift(wer), heute);
  if (a.keinGruss && !b.test) {
    throw new BusinessError(`${a.name} möchte keinen Geburtstagsglückwunsch. Wenn sich das geändert hat, in der Liste „Glückwunsch erwünscht“ wieder einschalten.`);
  }
  let an: string;
  if (b.test) {
    if (!wer.email) throw new BusinessError('Zu deinem Benutzer ist keine E-Mail-Adresse hinterlegt – die Testmail geht an sie.');
    an = wer.email;
  } else an = adressenPruefen(b.an);
  const r = await mailSenden(v, {
    modus: 'senden', anwendung: ANWENDUNG, objekt: `${b.adrnr} ${anlassText(b.art, b.zahl)}`, an,
    betreff: b.test ? `[Test] ${b.betreff.trim()}` : b.betreff.trim(), text: await grussKarte(v, b), html: true, benutzer: wer.name, anhaenge: [],
    // geht die E-Mail erst beim erneuten Senden hinaus (von Hand oder automatisch), hält mailFolge() den Glückwunsch fest
    folge: b.test ? undefined : {
      art: 'GLUECKWUNSCH', adrnr: b.adrnr, anlass: b.art, zahl: b.zahl, jahr: Number(a.datum.slice(0, 4)), an, betreff: b.betreff.trim(),
      motiv: b.motiv, gesendet_von: wer.name,
    },
  });
  if (r.status === 'fehler') throw new BusinessError(r.fehler || 'Der Glückwunsch konnte nicht gesendet werden.', 502);
  const protokoll = r.protokoll ?? null;
  if (!b.test) {
    await db`insert into tco.glueckwuensche (adrnr, art, zahl, jahr, an, betreff, motiv, gesendet_von, protokoll)
             values (${b.adrnr}, ${b.art}, ${b.zahl}, ${Number(a.datum.slice(0, 4))}, ${an}, ${b.betreff.trim()}, ${b.motiv}, ${wer.name}, ${protokoll})`;
  }
  const hinweis = r.hinweis ? ` ${r.hinweis}` : '';
  return { name: a.name, protokoll, text: b.test ? `Testmail an ${an} gesendet.${hinweis}` : `Glückwunsch an ${a.name} gesendet (${an}).${hinweis}` };
}

export interface HeuteErgebnis {
  gesendet: string[]; ohneMail: string[]; schon: string[]; keinGruss: string[]; fehler: string[];
  /** Glückwünsche der letzten Tage, die wegen einer Störung des Versands nicht hinausgingen und jetzt nachgeholt wurden */
  nachgeholt: string[];
  text: string;
}

/**
 * Glückwünsche der letzten `tage` Tage, deren E-Mail wegen einer vorübergehenden Störung (Netz, Mailserver kurz nicht erreichbar)
 * scheiterte und die auch danach nicht hinausging – Schlüssel = Objekt im E-Mail-Protokoll („<adrnr> <n>. Geburtstag“).
 * Geburtstage ohne gescheiterten Versuch werden nie nachgeholt (z. B. wenn der Job erst eingeplant wurde).
 */
export async function gescheiterteGruesse(db: Db, tage: number): Promise<Set<string>> {
  if (tage < 1) return new Set();
  const rows = await db`
    select objekt, status, fehler from core.mail_protokoll
     where anwendung = ${ANWENDUNG} and zeit >= now() - make_interval(days => ${tage + 1})`;
  const gesendet = new Set(rows.filter((r) => r.status === 'gesendet').map((r) => String(r.objekt)));
  return new Set(rows.filter((r) => r.status === 'fehler' && voruebergehenderFehler(r.fehler as string | null) && !gesendet.has(String(r.objekt)))
    .map((r) => String(r.objekt)));
}

/**
 * „Allen heute gratulieren“: Geburtstage von heute, denen noch niemand gratuliert hat – jeweils mit der Vorbelegung.
 * nachholen > 0 (Job): auch Geburtstage der letzten n Tage, deren Glückwunsch an einer Störung des Versands scheiterte.
 */
export async function grussHeute(db: Db, v: Verein, wer: Absender, heute: string, motiv: string, nachholen = 0): Promise<HeuteErgebnis> {
  if (!motivGueltig(motiv)) throw new BusinessError('Dieses Bild gibt es nicht.');
  const jahr = Number(heute.slice(0, 4));
  const personen = await personenLesen(db);
  const cfg = await cfgLesen(db);
  const heutige = alleGeburtstage(personen, jahr, cfg, heute).filter((z) => z.tage === 0);
  const gescheitert = await gescheiterteGruesse(db, nachholen);
  // auch über den Jahreswechsel: am 1.1. den Geburtstag vom 31.12.
  const nachzuholen = gescheitert.size
    ? [...alleGeburtstage(personen, jahr, cfg, heute), ...alleGeburtstage(personen, jahr - 1, cfg, heute)]
      .filter((z) => z.tage < 0 && z.tage >= -nachholen && gescheitert.has(`${z.adrnr} ${anlassText(z.art, z.zahl)}`))
    : [];
  const gruesse = await gruesseLesen(db);
  const ohne = await keinGrussLesen(db);
  const e: HeuteErgebnis = { gesendet: [], ohneMail: [], schon: [], keinGruss: [], fehler: [], nachgeholt: [], text: '' };
  for (const z of [...heutige, ...nachzuholen]) {
    const spaet = z.tage < 0;
    if (ohne.has(z.adrnr)) { if (!spaet) e.keinGruss.push(z.name); continue; }
    if (gruesse.has(anlassSchluessel(z.adrnr, z.art, z.zahl))) { if (!spaet) e.schon.push(z.name); continue; }
    const a = await grussVorbereiten(db, v, z.adrnr, 'GEBURTSTAG', z.zahl, unterschrift(wer), heute);
    if (!a.an) { e.ohneMail.push(z.name); continue; }
    try {
      await grussSenden(db, v, { adrnr: z.adrnr, art: 'GEBURTSTAG', zahl: z.zahl, an: a.an, betreff: a.betreff, text: a.text, motiv, test: false }, wer, heute);
      (spaet ? e.nachgeholt : e.gesendet).push(spaet ? `${z.name} (Geburtstag am ${z.datum.slice(8, 10)}.${z.datum.slice(5, 7)}.)` : z.name);
    } catch (x) { e.fehler.push(`${z.name}: ${(x as Error).message}`); }
  }
  e.text = [
    e.gesendet.length ? `Glückwunsch gesendet an ${e.gesendet.join(', ')}.` : 'Kein Glückwunsch gesendet.',
    e.nachgeholt.length ? `Nachgeholt nach Störung des Versands: ${e.nachgeholt.join(', ')}.` : '',
    e.schon.length ? `Schon gratuliert: ${e.schon.join(', ')}.` : '',
    e.ohneMail.length ? `Ohne E-Mail-Adresse: ${e.ohneMail.join(', ')}.` : '',
    e.keinGruss.length ? `Möchte keinen Glückwunsch: ${e.keinGruss.join(', ')}.` : '',
    e.fehler.length ? `Nicht gesendet: ${e.fehler.join('; ')}` : '',
  ].filter(Boolean).join(' ');
  return e;
}
