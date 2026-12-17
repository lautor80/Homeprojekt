import { BusinessError } from '../../../../server/src/errors.js';
import { ibanGueltig, normalisieren } from '../../../../server/src/lib/sepa.js';
import type { Db, Verein } from '../verein.js';
import { condense, heute } from '../format.js';
import { emailGueltig, mitgliedNeu, normName, vertragAendern, vertragNeu, vertragsarten, vertragsZahler, type Neu, type VertragsArt } from '../mitglieder/logik.js';
import { mitgliederBenutzerAnlegen } from '../mitglieder/selbst.js';
import { familieVerknuepfen, familienAdrnrs } from '../mitglieder/familie.js';
import { adrnrZumToken, alsMitgliedMarkieren, schnupperFuerPerson } from '../schnupper/logik.js';
import { angebotAnnehmen, angebotDaten, bankAusStamm } from './angebot.js';
import { altKey, beginnFuer, kategorieVon, umstellungPlan, type LaufVertrag } from './plan.js';
import { mailTippfehlerPruefen } from '../../../../server/src/lib/mailtippfehler.js';
import { planAnlegen } from '../einarbeitung/logik.js';

export { altKey, beginnFuer, kategorieVon, umstellungPlan, type Kategorie, type LaufVertrag } from './plan.js';

/**
 * Online-Mitgliedsantrag (#12): öffentliches Formular ohne Anmeldung, auch für Familien (mehrere Personen,
 * ein Beitragszahler). Die Einzugsermächtigung (SEPA) wird online erteilt. Anträge landen im Eingang; erst die
 * Übernahme durch den Vorstand legt Mitglieder, Verträge, SEPA-Mandat und die Portalbenutzer (Rolle Mitglied) an.
 */
export interface Person {
  anrede: string; vorname: string; nachname: string; geburtsdatum: string; email?: string | null; telefon?: string | null; mobil?: string | null;
  /** Mitgliedschaft (Beitragsart < 90) – genau eine; bei weiteren Personen eines Familienantrags leer (über den Familienbeitrag) */
  art?: string | null;
  /** Trainingseinheiten (Jugendtraining, Art 90 bzw. „…training“) – bis zu 2, je Einheit ein Vertrag */
  training?: string[];
  /** Stammsatz aus dem Vertragsangebot (#12) – wird bei der Übernahme Mitglied; nur serverseitig gesetzt */
  adrnr?: string | null;
}
export interface AntragDaten {
  personen: Person[];
  strasse: string; plz: string; ort: string;
  /** Kontakt des Antragstellers (erste Person) */
  email: string; telefon?: string | null;
  /** Erziehungsberechtigte(r), wenn die erste Person minderjährig ist */
  erziehungsberechtigt?: string | null;
  eintritt: string;
  satzung: boolean; datenschutz: boolean; bildrechte: boolean;
  /** Kündigungsfristen zur Kenntnis genommen (Mitgliedschaft 4 Wochen zum Jahresende, Training zum 30.09.) */
  kuendigung: boolean;
  bemerkung?: string | null;
  /** Beitrittslink aus dem Schnuppertraining (#86): Token beim Absenden, gespeichert wird der Stammsatz */
  schnupper?: string | null;
  schnupper_adrnr?: string | null;
  /** Vertragsangebot (#12): Link-Schlüssel beim Absenden, gespeichert wird die Angebotsnummer */
  angebot?: string | null;
  angebot_nr?: string | null;
}

export const MAX_TRAINING = 2;
/** Alter, ab dem kein Jugendbeitrag mehr möglich ist bzw. bis zu dem Jugendtraining angeboten wird (am Eintrittsdatum) */
export const ALTER_JUGENDBEITRAG_BIS = 17;
export const ALTER_TRAINING_BIS = 21;
export const KUENDIGUNG_TEXT = 'Die Vereinsmitgliedschaft kann mit einer Frist von 4 Wochen zum Jahresende gekündigt werden, '
  + 'die Teilnahme am Training zum 30.09. eines jeden Jahres.';

const datD = (iso: string) => iso.split('-').reverse().join('.');

export const istJugendbeitrag = (name: string) => /jugend/i.test(name);

/** Familienbeitrag: deckt die Mitgliedschaft aller weiteren Personen des Antrags ab – nur dann sind weitere Personen möglich */
export const istFamilienbeitrag = (name: string) => /famil/i.test(name);
export interface AntragBank { kontoinhaber: string; iban: string; bic?: string | null; bank?: string | null; sepa: boolean }

export const MAX_PERSONEN = 8;
export const alter = (geb: string, stichtag = heute()) => {
  const [j, m, d] = geb.split('-').map(Number);
  const [sj, sm, sd] = stichtag.split('-').map(Number);
  return sj - j - (sm < m || (sm === m && sd < d) ? 1 : 0);
};

/** öffentliche Angaben für das Formular: Beitragsarten mit aktuellem Betrag */
export async function antragInfo(db: Db, v: Verein) {
  const { arten } = await vertragsarten(db, heute());
  return {
    verein: v.name, maxPersonen: MAX_PERSONEN, maxTraining: MAX_TRAINING,
    alterJugendbeitragBis: ALTER_JUGENDBEITRAG_BIS, alterTrainingBis: ALTER_TRAINING_BIS, kuendigung: KUENDIGUNG_TEXT,
    beitragsarten: arten.map((a) => ({ art: a.art, name: a.name, betrag: a.betrag, turnus: a.turnus, kategorie: kategorieVon(a.art, a.name), jugend: kategorieVon(a.art, a.name) === 'MITGLIEDSCHAFT' && istJugendbeitrag(a.name),
      familie: kategorieVon(a.art, a.name) === 'MITGLIEDSCHAFT' && istFamilienbeitrag(a.name) }))
      .filter((a) => a.kategorie),
  };
}

/** erweiterung: Vertragsangebot an aktive Mitglieder (#12) – Mitgliedschaft optional, mindestens ein Vertrag */
export function pruefen(d: AntragDaten, b: AntragBank, artenListe: { art: string; name: string }[], erweiterung = false): void {
  const arten = new Map(artenListe.map((a) => [a.art, { ...a, kategorie: kategorieVon(a.art, a.name) }]));
  if (!d.personen.length) throw new BusinessError('Bitte mindestens eine Person angeben.');
  if (d.personen.length > MAX_PERSONEN) throw new BusinessError(`Höchstens ${MAX_PERSONEN} Personen je Antrag.`);
  for (const [i, p] of d.personen.entries()) {
    const wer = d.personen.length > 1 ? `Person ${i + 1}: ` : '';
    if (!['Herr', 'Frau', 'Divers'].includes(p.anrede)) throw new BusinessError(`${wer}Bitte die Anrede wählen.`);
    if (!condense(p.vorname) || !condense(p.nachname)) throw new BusinessError(`${wer}Bitte Vor- und Nachname angeben.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.geburtsdatum) || p.geburtsdatum > heute() || alter(p.geburtsdatum) > 120) throw new BusinessError(`${wer}Bitte ein gültiges Geburtsdatum angeben.`);
    const a = /^\d{4}-\d{2}-\d{2}$/.test(d.eintritt) ? alter(p.geburtsdatum, d.eintritt) : alter(p.geburtsdatum);
    if (i === 0 && erweiterung && !p.art) {
      if (!d.personen.some((x) => (x.training ?? []).length)) throw new BusinessError('Bitte mindestens einen Vertrag wählen (Mitgliedschaft oder Trainingseinheit).');
    } else if (i === 0) {
      const m = arten.get(p.art ?? '');
      if (!m || m.kategorie !== 'MITGLIEDSCHAFT') throw new BusinessError(`${wer}Bitte eine Mitgliedschaft wählen.`);
      if (istJugendbeitrag(m.name) && a > ALTER_JUGENDBEITRAG_BIS) throw new BusinessError(`${wer}Ab 18 Jahren ist kein Jugendbeitrag möglich – bitte eine andere Mitgliedschaft wählen.`);
      if (d.personen.length > 1 && !istFamilienbeitrag(m.name) && !erweiterung) throw new BusinessError('Weitere Personen sind nur mit dem Familienbeitrag möglich.');
    } else if (p.art) throw new BusinessError(`${wer}Weitere Personen sind über den Familienbeitrag Mitglied – keine eigene Mitgliedschaft.`);
    const tr = p.training ?? [];
    if (tr.length > MAX_TRAINING) throw new BusinessError(`${wer}Höchstens ${MAX_TRAINING} Trainingseinheiten.`);
    for (const t of tr) if (arten.get(t)?.kategorie !== 'TRAINING') throw new BusinessError(`${wer}Unbekannte Trainingseinheit.`);
    if (tr.length && a > ALTER_TRAINING_BIS) throw new BusinessError(`${wer}Jugendtraining gibt es nur bis 21 Jahre.`);
    if (p.email && !emailGueltig(p.email.trim())) throw new BusinessError(`${wer}Die E-Mail-Adresse ist ungültig.`);
    mailTippfehlerPruefen(p.email, wer);
  }
  const namen = d.personen.map((p) => `${normName(`${p.vorname} ${p.nachname}`)}|${p.geburtsdatum}`);
  if (new Set(namen).size !== namen.length) throw new BusinessError('Eine Person ist doppelt im Antrag.');
  if (!condense(d.strasse) || !condense(d.plz) || !condense(d.ort)) throw new BusinessError('Bitte die vollständige Anschrift angeben.');
  if (!d.email || !emailGueltig(d.email.trim())) throw new BusinessError('Bitte eine gültige E-Mail-Adresse angeben.');
  mailTippfehlerPruefen(d.email);
  if (alter(d.personen[0].geburtsdatum) < 18 && !condense(d.erziehungsberechtigt ?? '')) {
    throw new BusinessError('Für Minderjährige bitte den Namen der/des Erziehungsberechtigten angeben (stellt den Antrag).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.eintritt) || d.eintritt < heute()) throw new BusinessError('Der Eintritt kann frühestens heute sein.');
  if (!d.satzung || !d.datenschutz) throw new BusinessError('Bitte Satzung/Beitragsordnung und Datenschutzhinweise bestätigen.');
  if (!d.kuendigung) throw new BusinessError('Bitte die Kündigungsfristen bestätigen.');
  if (!b.sepa) throw new BusinessError('Der Beitrag wird per Lastschrift eingezogen – bitte das SEPA-Lastschriftmandat erteilen.');
  if (!condense(b.kontoinhaber)) throw new BusinessError('Bitte den Kontoinhaber angeben.');
  if (!ibanGueltig(normalisieren(b.iban))) throw new BusinessError('Die IBAN ist ungültig (Prüfziffer/Länge).');
}

export async function antragAnlegen(tx: Db, d: AntragDaten, b0: AntragBank & { ausAngebot?: boolean }, ip: string): Promise<{ id: number; nummer: string }> {
  // Vertragsangebot: Bankverbindung aus dem Angebot (die Person bestätigt nur das Mandat)
  let b: AntragBank = b0;
  const ad = d.angebot ? await angebotDaten(tx, d.angebot) : null;
  if (b0.ausAngebot) {
    const ab = ad?.bank;
    if (!ab) throw new BusinessError('Im Angebot ist keine Bankverbindung hinterlegt – bitte IBAN angeben.');
    b = { kontoinhaber: ab.kontoinhaber, iban: ab.iban, bic: ab.bic, bank: null, sepa: b0.sepa };
  }
  const { arten } = await vertragsarten(tx, heute());
  // Vertragsänderung (Angebot an aktive Mitglieder): Mitgliedschaft optional – die Erlaubnis kommt nur aus dem gespeicherten Angebot
  pruefen(d, b, arten, !!ad?.vertragsaenderung);
  const jahr = heute().slice(0, 4);
  const [{ n }] = await tx`select core.next_number('TCO_ANTRAG', ${Number(jahr)})::int as n`;
  const nummer = `MA-${jahr}-${String(n).padStart(4, '0')}`;
  const { schnupper: token, angebot, ...rest } = d;
  const personen = d.personen.map(({ adrnr: _a, ...p }) => ({ ...p, vorname: condense(p.vorname), nachname: condense(p.nachname), email: p.email?.trim() || null }));
  // Vertragsangebot: Personen den Stammsätzen zuordnen, Angebot als angenommen kennzeichnen (ungültiger Link → Fehler)
  const ang = angebot ? await angebotAnnehmen(tx, angebot, personen, nummer) : null;
  const daten = {
    ...rest,
    schnupper_adrnr: await adrnrZumToken(tx, token),
    angebot_nr: ang?.nummer ?? null,
    personen: personen.map((p, i) => ({ ...p, adrnr: ang?.adrnr[i] ?? null })),
    strasse: condense(d.strasse), plz: condense(d.plz), ort: condense(d.ort), email: d.email.trim(),
  };
  const [r] = await tx`insert into tco.mitgliedsantraege (nummer, daten, kontoinhaber, iban, bic, bank, sepa_am, ip)
                       values (${nummer}, ${tx.json(daten as never)}, ${condense(b.kontoinhaber)}, ${normalisieren(b.iban)}, ${normalisieren(b.bic ?? '') || null},
                               ${condense(b.bank ?? '') || null}, now(), ${ip}) returning id`;
  return { id: Number(r.id), nummer };
}

const istMitglied = (m: Record<string, any> | undefined | null) => !!m && !!(String(m.mitglnrn ?? '').trim() || m.eintritt);  

/**
 * Person des Antrags dem Bestand zuordnen: Schnupper-Stammsatz (#86), Stammsatz aus dem Vertragsangebot (#12) – und, wenn die Person
 * darüber kein Mitglied ist, das aktive Mitglied mit gleichem Namen und Geburtsdatum unter einem anderen Stammsatz (Dublette).
 * Fehlt im Stamm das Geburtsdatum (z. B. frühere Nur-Zahler), genügt der gleiche Name – das Geburtsdatum wird bei der Übernahme ergänzt.
 * Ein solches Mitglied wird nicht neu angelegt: Die Übernahme ändert seine Verträge (Warnung, keine Sperre). Nur wenn mehrere
 * aktive Mitglieder passen, ist die Zuordnung nicht eindeutig (`mehrdeutig`).
 */
async function zuordnen(db: Db, d: AntragDaten, p: Person, i: number, vergeben: Set<string>) {
  let st = await schnupperFuerPerson(db, p, p.adrnr ?? (i === 0 ? d.schnupper_adrnr ?? null : null), vergeben);
  if (st && p.adrnr && st.adrnr !== p.adrnr) st = null;
  if (st) vergeben.add(st.adrnr);
  const bestehend = st?.adrnr ?? p.adrnr ?? null;
  if (bestehend) vergeben.add(bestehend);
  const [b] = bestehend ? await db`select adrnr, mitglnrn, eintritt, austritt::text as austritt, coalesce(nullif(adrnrkih, ''), adrnr) as zahler, mandatsrefenz
                                     from tco.mitglieder where adrnr = ${bestehend}` : [];
  if (istMitglied(b)) return { st, bestehend, mitglied: b, dublette: false, mehrdeutig: false, ohneGeburtsdatum: false };
  const kandidaten = await db`select adrnr, mitglnrn, eintritt, austritt::text as austritt, coalesce(nullif(adrnrkih, ''), adrnr) as zahler, mandatsrefenz,
                                     (geburtsdatum is not null) as exakt
                               from tco.mitglieder
                              where adrnr <> ${bestehend ?? ''} and lower(vorname) = lower(${p.vorname}) and lower(nachname) = lower(${p.nachname})
                                and (geburtsdatum = ${p.geburtsdatum}::date or geburtsdatum is null)
                                and (coalesce(trim(mitglnrn), '') <> '' or eintritt is not null) and austritt is null
                              order by adrnr`;
  // Treffer mit gleichem Geburtsdatum haben Vorrang vor solchen ohne Geburtsdatum im Stamm
  const exakt = kandidaten.filter((k) => k.exakt);
  const dubletten = exakt.length ? exakt : kandidaten;
  const eins = dubletten.length === 1;
  return { st, bestehend, mitglied: eins ? dubletten[0] : null, dublette: eins, mehrdeutig: dubletten.length > 1, ohneGeburtsdatum: eins && !dubletten[0].exakt };
}

const laufendeVertraege = (db: Db, adrnr: string, eintritt: string) =>
  db`select art, artname, vertragnr, sollstellung, zahler_adrnr, vertragbegin::text as vertragbegin, vertragende::text as vertragende from tco.vertraege
      where adrnr = ${adrnr} and (vertragende is null or vertragende >= ${eintritt}) order by vertragnr`;

export async function antraegeLesen(db: Db, status: 'EINGANG' | 'ALLE') {
  const rows = await db`select id, nummer, status, eingang, daten, kontoinhaber, iban, bic, bank, sepa_am, bearbeitet_am, bearbeitet_von, bemerkung, ergebnis
                          from tco.mitgliedsantraege ${status === 'ALLE' ? db`` : db`where status = 'EINGANG'`}
                         order by status = 'EINGANG' desc, eingang desc limit 300`;
  const out: (Record<string, any> & { id: number; hinweise: string[]; uebernahme: { neu: number; bestand: number; altvertraege: { key: string; text: string }[] } | null })[] = [];
  for (const r of rows) {
    const d = r.daten as AntragDaten;
    // Dublettenprüfung: gleicher Name + Geburtsdatum (auch ausgetretene) bzw. gleiche E-Mail
    const hinweise: string[] = [];
    let uebernahme: (typeof out)[number]['uebernahme'] = null;
    if (r.status === 'EINGANG') {
      uebernahme = { neu: 0, bestand: 0, altvertraege: [] };
      const vergeben = new Set<string>();
      const arten: VertragsArt[] = /^\d{4}-\d{2}-\d{2}$/.test(d.eintritt) ? (await vertragsarten(db, d.eintritt)).arten : [];
      for (const [i, p] of d.personen.entries()) {
        const name = `${p.vorname} ${p.nachname}`;
        const z = await zuordnen(db, d, p, i, vergeben);
        // Schnupperer (#86): derselbe Stammsatz wird bei der Übernahme Mitglied – keine Dublette
        if (z.st && !z.dublette) {
          hinweise.push(`${name}: Schnuppertraining ${z.st.nummer} – wird bei der Übernahme Mitglied (gleicher Stammsatz, Kategorie wechselt).`);
        } else if (p.adrnr && !z.dublette) {
          hinweise.push(z.mitglied
            ? `${name}: aus Vertragsangebot ${d.angebot_nr ?? ''} – bestehendes Mitglied Nr. ${String(z.mitglied.mitglnrn ?? '').trim() || p.adrnr}, die Übernahme ergänzt nur die neuen Verträge (Vertragsänderung).`
            : `${name}: aus Vertragsangebot ${d.angebot_nr ?? ''} – der Stammsatz ${p.adrnr} wird bei der Übernahme Mitglied.`);
        }
        if (z.dublette) {
          hinweise.push(`${name}: bereits Mitglied Nr. ${String(z.mitglied!.mitglnrn ?? '').trim() || z.mitglied!.adrnr} – es wird kein neues Mitglied angelegt, die Übernahme ändert nur die Verträge des bestehenden Mitglieds${z.ohneGeburtsdatum ? ' und ergänzt dort das fehlende Geburtsdatum' : ''}`
            + `${z.st ? ` (Schnuppertraining ${z.st.nummer} wird abgeschlossen, der Schnupper-Stammsatz ${z.st.adrnr} bleibt als Dublette)` : z.bestehend ? ` (der Stammsatz ${z.bestehend} bleibt als Dublette)` : ''}.`);
        }
        if (z.mehrdeutig) hinweise.push(`${name}: mehrere aktive Mitglieder mit gleichem Namen (und gleichem oder fehlendem Geburtsdatum) – Übernahme gesperrt, bitte zuerst den Bestand bereinigen.`);
        if (z.mitglied) uebernahme.bestand++; else uebernahme.neu++;
        // bestehendes Mitglied: Was ändert sich? Identische laufende Verträge bleiben, bisherige Mitgliedschaften stehen zur Entscheidung
        if (z.mitglied) {
          const familie = i > 0 ? d.personen[0].art : null;
          const gewaehlt = [familie ?? p.art, ...(p.training ?? [])].map((x) => arten.find((y) => y.art === x)).filter((x): x is VertragsArt => !!x);
          const plan = umstellungPlan(await laufendeVertraege(db, z.mitglied.adrnr, d.eintritt) as unknown as LaufVertrag[], gewaehlt, d.eintritt);
          for (const s of plan) {
            const neu = gewaehlt.find((g) => g.art === s.art)!.name;
            if (z.dublette && s.laeuft) hinweise.push(`${name}: ${neu} (Vertrag ${s.laeuft.vertragnr}${s.laeuft.vertragbegin ? `, seit ${datD(s.laeuft.vertragbegin)}` : ''}) läuft bereits – keine Aktion nötig.`);
            for (const v of s.enden) {
              uebernahme.altvertraege.push({ key: altKey(z.mitglied.adrnr, v.vertragnr), text: `${name}: bisherige Mitgliedschaft „${v.artname ?? v.art}“ (Vertrag ${v.vertragnr}) zum ${datD(s.bis!)} beenden – neu: ${neu} ab ${datD(s.beginn!)}` });
            }
          }
        }
        const eigen = z.bestehend ?? '';
        const treffer = await db`select adrnr, mitglnrn, vorname, nachname, austritt::text,
                                        (lower(nachname) = lower(${p.nachname}) and geburtsdatum is not distinct from ${p.geburtsdatum}::date) as exakt
                                   from tco.mitglieder
                                  where adrnr <> ${eigen} and adrnr <> ${z.mitglied?.adrnr ?? ''}
                                    and ((lower(vorname) = lower(${p.vorname}) and lower(nachname) = lower(${p.nachname})
                                          and geburtsdatum is not distinct from ${p.geburtsdatum}::date)
                                      or (${p.email ?? ''} <> '' and lower(trim(coalesce(email, ''))) = lower(${p.email ?? ''})
                                          and lower(vorname) = lower(${p.vorname})))`;
        for (const t of treffer) {
          if (t.austritt) hinweise.push(`${name}: bereits ehemaliges Mitglied (Austritt ${t.austritt}) Nr. ${t.mitglnrn || t.adrnr} – Wiedereintritt prüfen.`);
          else if (!t.exakt && (String(t.mitglnrn ?? '').trim())) hinweise.push(`${name}: Mitglied Nr. ${t.mitglnrn} (${t.vorname} ${t.nachname}) hat dieselbe E-Mail-Adresse und denselben Vornamen, aber Name bzw. Geburtsdatum weichen ab – Übernahme gesperrt, damit niemand doppelt angelegt wird: bitte den Stamm angleichen oder ablehnen.`);
        }
      }
    }
    out.push({ ...(r as Record<string, any>), id: Number(r.id), hinweise, uebernahme });
  }
  return out;
}

const teilen = (voll: string) => {
  const t = condense(voll).split(' ');
  return t.length > 1 ? { vorname: t.slice(0, -1).join(' '), nachname: t[t.length - 1] } : { vorname: '', nachname: t[0] ?? '' };
};

/**
 * Übernahme: Mitglieder in Antragsreihenfolge anlegen (erste Person bzw. abweichender Kontoinhaber ist Zahler, weitere
 * Personen zahlen über ihn), SEPA-Mandat zum Zeitpunkt der Online-Erteilung, danach Portalbenutzer mit Rolle Mitglied
 * (Einmal-Link per E-Mail, sonst Startkennwort).
 */
export async function uebernehmen(tx: Db, v: Verein, id: number, wer: string, o: { eintritt?: string | null; mail: boolean; belassen?: string[] }) {
  const [a] = await tx`select * from tco.mitgliedsantraege where id = ${id} for update`;
  if (!a) throw new BusinessError('Antrag nicht gefunden.', 404);
  if (a.status !== 'EINGANG') throw new BusinessError(`Der Antrag ${a.nummer} ist bereits ${a.status === 'UEBERNOMMEN' ? 'übernommen' : 'abgelehnt'}.`);
  const d = a.daten as AntragDaten;
  const eintritt = o.eintritt || d.eintritt;
  const { arten, turnusse } = await vertragsarten(tx, eintritt);
  const sepaDatum = new Date(a.sepa_am ?? a.eingang).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 10);
  const erster = d.personen[0];
  const kiSelbst = normName(a.kontoinhaber) === normName(`${erster.vorname} ${erster.nachname}`);
  const ki = teilen(a.kontoinhaber);
  const angelegt: { adrnr: string; mitglnrn: string; name: string; bestand?: boolean }[] = [];
  const hinweise: string[] = [];
  let zahler: string | null = null;
  let mandat = '';
  const vergeben = new Set<string>();
  const schnupperer: { adrnr: string; nummer: string }[] = [];
  for (const [i, p] of d.personen.entries()) {
    // Schnupperer (#86) bzw. Stammsatz aus dem Vertragsangebot: bestehenden Stammsatz zum Mitglied machen statt neu anlegen;
    // ist die Person unter einem anderen Stammsatz schon aktives Mitglied, werden nur dessen Verträge geändert (keine Dublette)
    const z = await zuordnen(tx, d, p, i, vergeben);
    if (z.mehrdeutig) throw new BusinessError(`${p.vorname} ${p.nachname}: mehrere aktive Mitglieder mit gleichem Namen und Geburtsdatum – bitte zuerst den Bestand bereinigen.`);
    const st = z.st;
    const bestehend = z.bestehend;
    // weitere Personen: Mitgliedschaft über den Familienbeitrag (Vertrag der Familienart ohne Betrag), dazu ihre Trainingseinheiten
    const familie = i > 0 ? d.personen[0].art! : null;
    const gewaehlt = [familie ?? p.art, ...(p.training ?? [])].filter((x): x is string => !!x).map((x) => {
      const a = arten.find((y) => y.art === x);
      if (!a) throw new BusinessError(`Die Beitragsart ${x} (${p.vorname} ${p.nachname}) ist nicht mehr aktiv.`);
      return a;
    });
    // Vertragsangebot an ein aktives Mitglied: Vertragsänderung statt Neuaufnahme
    if (z.mitglied) {
      const b = z.mitglied;
      const ziel = b.adrnr as string;
      if (b.austritt && b.austritt < heute()) throw new BusinessError(`${p.vorname} ${p.nachname} ist ausgetreten (${b.austritt}) – Wiedereintritt bitte über den Mitgliederstamm.`);
      if (z.dublette) {
        hinweise.push(`${p.vorname} ${p.nachname}: bereits Mitglied Nr. ${String(b.mitglnrn ?? '').trim() || ziel} – kein neues Mitglied angelegt, nur die Verträge geändert`
          + `${bestehend ? `; der Stammsatz ${bestehend} bleibt als Dublette im Stamm (bitte bei Gelegenheit bereinigen)` : ''}.`);
        // Schnuppertraining abschließen – die Person ist (unter dem anderen Stammsatz) Mitglied
        if (st) { await alsMitgliedMarkieren(tx, st.adrnr, a.nummer, wer); schnupperer.push(st); }
        if (z.ohneGeburtsdatum) {
          await tx`update tco.mitglieder set geburtsdatum = ${p.geburtsdatum}::date where adrnr = ${ziel} and geburtsdatum is null`;
          hinweise.push(`${p.vorname} ${p.nachname}: Geburtsdatum im Stamm ergänzt.`);
        }
      }
      hinweise.push(...await vertragsaenderung(tx, a, { adrnr: ziel, name: `${p.vorname} ${p.nachname}`, gewaehlt, familie: !!familie, eintritt, turnusse, belassen: new Set(o.belassen ?? []) }));
      if (i === 0) {
        zahler = b.zahler;
        const [zm] = await tx`select mandatsrefenz from tco.mitglieder where adrnr = ${b.zahler}`;
        mandat = String(zm?.mandatsrefenz ?? b.mandatsrefenz ?? '').trim();
      }
      angelegt.push({ adrnr: ziel, mitglnrn: String(b.mitglnrn ?? '').trim() || ziel, name: `${p.vorname} ${p.nachname}`, bestand: true });
      continue;
    }
    if (!familie && !p.art) throw new BusinessError(`${p.vorname} ${p.nachname} ist kein aktives Mitglied – ohne Mitgliedschaft ist keine Aufnahme möglich.`);
    const n: Neu = {
      anrede: p.anrede, vorname: p.vorname, nachname: p.nachname, strasse: d.strasse, plz: d.plz, ort: d.ort,
      telefon: (i === 0 ? p.telefon || d.telefon : p.telefon) ?? '', mobil: p.mobil || st?.mobil || '', email: p.email || d.email,
      geburtsdatum: p.geburtsdatum, eintritt, datenschutz: d.datenschutz, bildrechte: d.bildrechte,
      zahlungsart: 'L', zahlungsweise: '', iban: a.iban, bic: a.bic ?? '', bank: a.bank ?? '', sepa: true, sepa_datum: sepaDatum,
      zahler_modus: i === 0 ? (kiSelbst ? 'SELBST' : 'NEU') : 'BESTEHEND', zahler_adrnr: i === 0 ? null : zahler,
      z_anrede: '', z_vorname: ki.vorname, z_nachname: ki.nachname, z_strasse: d.strasse, z_plz: d.plz, z_ort: d.ort, z_email: d.email,
      vertraege: gewaehlt.map((a, j) => ({ art: a.art, beginn: beginnFuer(eintritt, j === 0 ? 'MITGLIEDSCHAFT' : 'TRAINING'), betrag: familie && j === 0 ? 0 : a.betrag, turnus: a.turnus })),
      bestehend,
    };
    const r = await mitgliedNeu(tx, n);
    if (st) {
      await alsMitgliedMarkieren(tx, st.adrnr, a.nummer, wer);
      schnupperer.push(st);
    }
    if (i === 0) {
      const [m] = await tx`select coalesce(nullif(adrnrkih, ''), adrnr) as zahler from tco.mitglieder where adrnr = ${r.adrnr}`;
      zahler = m.zahler;
      mandat = r.mandat;
    }
    angelegt.push({ adrnr: r.adrnr, mitglnrn: r.mitglnrn, name: `${p.vorname} ${p.nachname}` });
  }
  // Familienantrag: Personen, die nicht ohnehin über den Zahler zusammenhängen (bestehende Mitglieder), als Familie verknüpfen –
  // ändert nichts an Zahler und Abrechnung, aber die Mitgliederinformation des Antragstellers führt sie mit auf
  for (const m of angelegt.slice(1)) {
    if (m.adrnr !== angelegt[0].adrnr && !(await familienAdrnrs(tx, angelegt[0].adrnr)).includes(m.adrnr)) await familieVerknuepfen(tx, angelegt[0].adrnr, m.adrnr, wer);
  }
  // Portalbenutzer (Rolle Mitglied) für jede Person
  const benutzer: { name: string; username: string; hinweis: string; startkennwort: string | null }[] = [];
  for (const m of angelegt) {
    // Vertragsänderung: bestehendes Mitglied – Portalzugang wie bisher (Einladung ggf. über die Zugangsverwaltung)
    if (m.bestand) continue;
    const r = await mitgliederBenutzerAnlegen(tx, v, { mail: o.mail, adrnr: m.adrnr });
    for (const b of r.angelegt) benutzer.push({ name: b.name, username: b.username, hinweis: b.hinweis, startkennwort: b.startkennwort });
    for (const u of r.uebersprungen) benutzer.push({ name: m.name, username: '', hinweis: u, startkennwort: null });
  }
  // Einarbeitungsplan (#811) für jedes neue Mitglied – bestehende Mitglieder (Vertragsänderung) bekommen keinen
  for (const m of angelegt) if (!m.bestand && await planAnlegen(tx, m.adrnr, { automatisch: true })) hinweise.push(`${m.name}: Einarbeitungsplan angelegt.`);
  const ergebnis = { mitglieder: angelegt, mandat, benutzer: benutzer.map(({ startkennwort: _s, ...b }) => b), schnupper: schnupperer.map((x) => x.nummer), hinweise };
  await tx`update tco.mitgliedsantraege set status = 'UEBERNOMMEN', bearbeitet_am = now(), bearbeitet_von = ${wer}, ergebnis = ${tx.json(ergebnis as never)}
           where id = ${id}`;
  return { nummer: a.nummer as string, email: d.email, name: `${erster.vorname} ${erster.nachname}`, ...ergebnis, startkennwoerter: benutzer.filter((b) => b.startkennwort) };
}

/**
 * Vertragsänderung für ein aktives Mitglied (Vertragsangebot #12): gewählte Verträge, die noch nicht laufen, werden ergänzt –
 * gezählt je Beitragsart (zweimal Jugendtraining gewählt, einmal laufend ⇒ eines ergänzt)
 * (Beginn wie beim Antrag, Zahler wie bei den laufenden Verträgen); laufende bleiben unverändert.
 * Umstellung der Mitgliedschaft: Kommt eine neue Mitgliedschaft dazu (eigene Beitragsart oder über den Familienbeitrag), endet die
 * bisherige am Tag vor deren Beginn – das Mitglied behält Nummer, Eintritt und alle übrigen Verträge (z. B. Jugendtraining).
 * Abweichungen, die der Vorstand im Mitgliederstamm klären muss (andere Bankverbindung), kommen als Hinweis.
 */
async function vertragsaenderung(tx: Db, antrag: Record<string, any>, o: { adrnr: string; name: string; gewaehlt: VertragsArt[]; familie: boolean; eintritt: string; turnusse: string[]; belassen?: Set<string> }) {
  const out: string[] = [];
  const laufend = await laufendeVertraege(tx, o.adrnr, o.eintritt);
  const zAlt = String(laufend.find((v) => String(v.zahler_adrnr ?? '').trim() && v.zahler_adrnr !== o.adrnr)?.zahler_adrnr ?? '').trim();
  const zahler = zAlt && (await vertragsZahler(tx)).some((z) => z.adrnr === zAlt) ? zAlt : null;
  const neu: string[] = [];
  // Die Auswahl im Angebot ist der Soll-Stand (aktuelle Verträge werden vorgeschlagen): je Beitragsart deckt jeder laufende Vertrag
  // genau eine gewählte Einheit ab – 1 × Jugendtraining laufend + 2 × gewählt ⇒ ein zweites Jugendtraining wird ergänzt (#12).
  const plan = umstellungPlan(laufend as unknown as (LaufVertrag & { vertragnr: string })[], o.gewaehlt, o.eintritt);
  for (const [k, a] of o.gewaehlt.entries()) {
    const s = plan[k];
    if (s.laeuft) {
      out.push(`${o.name}: ${a.name} (Vertrag ${s.laeuft.vertragnr}) läuft bereits – unverändert.`);
      continue;
    }
    const beginn = s.beginn!;
    const turnus = a.turnus || laufend[0]?.sollstellung || o.turnusse[0] || '';
    const vnr = await vertragNeu(tx, { adrnr: o.adrnr, art: a.art, beginn, turnus, betrag: o.familie && s.kat === 'MITGLIEDSCHAFT' ? 0 : a.betrag, zahler });
    neu.push(`${a.name} (Vertrag ${vnr})`);
    for (const v of s.spaeter) out.push(`${o.name}: Mitgliedschaft „${v.artname}“ (Vertrag ${v.vertragnr}) beginnt erst am ${datD(v.vertragbegin!)} – bitte im Mitgliederstamm klären.`);
    // Umstellung: die bisherige Mitgliedschaft endet am Tag vor dem Beginn der neuen – oder bleibt auf Wunsch des Vorstands bestehen
    for (const v of s.enden) {
      if (o.belassen?.has(altKey(o.adrnr, v.vertragnr))) {
        out.push(`${o.name}: bisherige Mitgliedschaft „${v.artname}“ (Vertrag ${v.vertragnr}) bleibt auf Wunsch bestehen – zusätzlich zu ${a.name} ab ${datD(beginn)}.`);
        continue;
      }
      await vertragAendern(tx, o.adrnr, v.vertragnr, { ende: s.bis! });
      out.push(`${o.name}: bisherige Mitgliedschaft „${v.artname}“ (Vertrag ${v.vertragnr}) endet am ${datD(s.bis!)} – Umstellung auf ${o.familie ? `den Familienbeitrag (${a.name})` : a.name} ab ${datD(beginn)}.`);
    }
  }
  out.unshift(`${o.name}: ${neu.length ? `Verträge ergänzt – ${neu.join(', ')}` : 'keine neuen Verträge'}.`);
  // Bankverbindung des Antrags gegen den Stamm (bei abweichendem Zahler dessen) – Mandat wird nicht automatisch geändert
  const eff = await bankAusStamm(tx, o.adrnr);
  if (!eff || normalisieren(eff.iban) !== normalisieren(antrag.iban)) {
    out.push(`${o.name}: Bankverbindung im Antrag (${antrag.kontoinhaber}, IBAN …${normalisieren(antrag.iban).slice(-4)}) weicht vom Stamm ab – bitte Bankverbindung/SEPA-Mandat im Mitgliederstamm prüfen.`);
  }
  return out;
}

export async function antragAblehnen(tx: Db, id: number, wer: string, grund: string | null) {
  const [a] = await tx`update tco.mitgliedsantraege set status = 'ABGELEHNT', bearbeitet_am = now(), bearbeitet_von = ${wer}, bemerkung = ${grund}
                       where id = ${id} and status = 'EINGANG' returning nummer, daten`;
  if (!a) throw new BusinessError('Antrag nicht gefunden oder bereits bearbeitet.', 404);
  const d = a.daten as AntragDaten;
  return { nummer: a.nummer as string, email: d.email, name: `${d.personen[0].vorname} ${d.personen[0].nachname}` };
}
