/**
 * Arbeitsvorrat TC Oberthal: offene Vorgänge, die jemand im Verein erledigen muss. Der Kern zeigt sie auf der Startseite
 * (ServerModule.arbeitsvorrat, #232 V2), die Vereinsübersicht als Ausschnitt.
 * Jeder Eintrag erscheint nur, wenn der Benutzer die zugehörige App bedienen darf.
 *
 * Gruppierung (bereich) nach Zuständigkeit im Verein:
 *  - Jugendwart:  alles rund um das Schnuppertraining – jede neue Anmeldung einzeln
 *  - Kassenwart:  Mitglieder, deren E-Mail-Adresse als unzustellbar vermerkt ist (ein Eintrag mit der Anzahl),
 *                 heute erfasste Hallenbuchungen (mit den einzelnen Buchungen darunter), freigegebene Zeitnachweise der Trainer,
 *                 neue Mitgliedsanträge und Vertragswechsel – je Antrag
 *  - Vorstand:    neue Registrierungen und deren Freigabe; Kündigungen der Mitglieder freigeben, Bestätigung prüfen und senden (#232);
 *                 Sponsorenverträge, die auslaufen oder deren Kündigungsfrist abläuft (fällige Abrechnungen: Kassenwart)
 *  - Hallenwart:  Halle aufsperren (Buchungen ohne Hallenschlüssel)
 *  - Instandhaltung: jede offene Schadensmeldung einzeln (#205), farbig nach Auswirkung; Zähler ablesen (überfällig) und überschrittene Jahresziele;
 *                 Inventar: überfällige Rückgaben ausgeliehener Gegenstände, fällige und überfällige Prüfungen/Wartungen
 *  - Dokumente:   Dokumenteneingang – Vorgänge mit Fehler und zu prüfende
 *  - Clubhaus: wie bisher (Einträge der Administration liefert der Kern)
 *  - dazu gemeldete Ereignisse (Hinweise, server/src/lib/hinweise.ts) unter der Zuständigkeit, die die meldende Stelle nennt
 */
import type { FastifyRequest } from 'fastify';
import { can } from '../../../../server/src/auth.js';
import type { Db } from '../verein.js';
import { monatsname } from '../jt/logik.js';
import { ADRNR_ZU_BENUTZER, HALLENWART } from '../platz/schluessel.js';
import { aufgaben as ihAufgaben, P_IH } from '../instandhaltung/logik.js';
import { aufgaben as fundAufgaben } from '../fundsachen/logik.js';
import { P_FUND } from '../fundsachen/regeln.js';
import { aufgaben as zaehlerAufgaben, P_ZAEHLER } from '../zaehler/daten.js';
import { P_VERTRAG, vertragAufgaben } from '../zaehler/vertraege.js';
import { aufgaben as inventarAufgaben, P_INV } from '../inventar/logik.js';
import { heute } from '../format.js';
import { aufgaben as autoAufgaben } from '../fi/automatik.js';
import { aufgaben as belegAutoAufgaben } from '../fi/belegauto.js';
import { aufgaben as schluesselAufgaben, P_SCHL } from '../schluessel/logik.js';
import { aufgaben as haushaltAufgaben, cfgLesen as haushaltCfg, F_UEBERWACHUNG } from '../haushalt/logik.js';
import { projektAufgaben } from '../haushalt/projekte.js';
import { aufgaben as projektzeitAufgaben } from '../projekte/zeiten.js';
import { aufgaben as arbeitsstundenAufgaben } from '../arbeitsstunden/logik.js';
import { funktionAktiv } from '../../../../server/src/funktionsschalter.js';
import { aufgaben as mahnAufgaben } from '../mahnung/lauf.js';
import { P_MAHN } from '../mahnung/logik.js';
import { aufgaben as vorstandAufgaben, P_VS } from '../vorstand/logik.js';
import { aufgaben as ideenAufgaben } from '../ideen/logik.js';
import { aufgaben as einarbeitungAufgaben, planeLesen as einarbeitungPlaene } from '../einarbeitung/logik.js';
import { P_EA } from '../einarbeitung/regeln.js';
import { aufgaben as schrittAufgaben } from '../vorstand/schritte.js';
import { aufgaben as umlaufAufgaben } from '../vorstand/umlauf.js';
import { aufgaben as sponsorenAufgaben, P_SPO } from '../sponsoren/logik.js';
import { aufgaben as unterlagenAufgaben, P_UL } from '../unterlagen/logik.js';
import { aufgaben as veroeffentlichenAufgaben } from '../veroeffentlichen/logik.js';
import { P_PUB } from '../veroeffentlichen/regeln.js';
import { aufgaben as spielberichtAufgaben } from '../sport/spielbericht.js';
import { aufgaben as nuligaAustrittAufgaben } from '../sport/nuliga-austritt.js';

// Der Typ gehört seit #232 (V2) dem Kern – der Arbeitsvorrat steht auf der Startseite für alle Anwendungen
export type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { hinweisAufgaben } from '../../../../server/src/lib/hinweise.js';
import { emailUnzustellbarAnzahl } from '../emailsperre.js';
import { betragText } from '../../../../server/src/zahlen.js';
import { aufgaben as rechnungsAufgaben } from '../zahlungslauf/rechnung-stand.js';

/** IBAN gekürzt: im Arbeitsvorrat steht nie die ganze Kontonummer */
const maskiert = (iban: string) => (iban.length > 8 ? `${iban.slice(0, 4)} … ${iban.slice(-4)}` : iban);
const eur = betragText;

export async function arbeitsvorrat(db: Db, req: FastifyRequest): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];

  // Instandhaltung (#205): jede offene Schadensmeldung sofort und einzeln – Sicherheitsrisiko rot, unbespielbar orange
  if (can(req, P_IH.display)) out.push(...await ihAufgaben(db));
  // Fundsachen (#808): „Gehört mir“ zu entscheiden, abgelaufene Frist – je Fund
  if (can(req, P_FUND.edit)) out.push(...await fundAufgaben(db));
  // Spielberichte: eingereichte prüfen, geprüfte nach nuLiga (Sportwart); zurückgegebene (Mannschaftsführer)
  out.push(...await spielberichtAufgaben(db, req));
  // nuLiga-Austritte (Sportwart, 1.1.–15.3.): ausgetretene Mitglieder gesammelt in nuLiga entfernen
  out.push(...await nuligaAustrittAufgaben(db, req));
  // Zählerstände: überfällige Ablesungen (wer erfassen darf) und Hochrechnungen über dem Jahresziel (wer ansehen darf)
  if (can(req, P_ZAEHLER.display)) out.push(...await zaehlerAufgaben(db, { ablesen: can(req, P_ZAEHLER.edit), ziel: true }, heute()));
  if (can(req, P_VERTRAG.display)) out.push(...await vertragAufgaben(heute()));
  // Inventar: überfällige Rückgaben und fällige Prüfungen/Wartungen (aus dem aktuellen Stand – verschwinden mit Rückgabe bzw. neuem Termin)
  if (can(req, P_INV.display)) out.push(...await inventarAufgaben(db, heute()));

  // Hallenschlüssel (#215): Ausgaben ohne Quittung nach der Frist, unbestätigte Rückgaben, Ausgetretene mit Schlüssel
  if (can(req, P_SCHL.display)) out.push(...await schluesselAufgaben(db));

  // Haushaltsplan: überschrittene Budgets des laufenden Jahres (nur Anzeige, kein Eingriff in die Buchung)
  if (can(req, 'tco.haushalt:display')) {
    out.push(...await haushaltAufgaben(db));
    // Projekte: Anträge für die Genehmiger, überschrittene Projektbudgets für den Kassenwart
    out.push(...await projektAufgaben(db, { genehmiger: can(req, 'tco.projekte:approve'), leser: true, ueberwachung: funktionAktiv(F_UEBERWACHUNG) }, await haushaltCfg(db)));
  }
  // Projekte: von Mitgliedern gemeldete Stunden, die der Planer noch bestätigen muss
  if (can(req, 'tco.projekte:edit')) out.push(...await projektzeitAufgaben(db));
  // Pflicht-Arbeitsstunden: von Mitgliedern gemeldete Stunden, die die Verwaltung noch bestätigen oder ablehnen muss
  if (can(req, 'tco.arbeitsstunden:edit')) out.push(...await arbeitsstundenAufgaben(db));
  // Mahnwesen: Vorschlag freigeben, Forderung nach der letzten Stufe manuell klären, nicht per E-Mail erreichbare Schuldner, fehlgeschlagener Lauf
  if (can(req, P_MAHN.display)) out.push(...await mahnAufgaben(db));
  // Vorstandssitzungen: fällige und überfällige Aufgaben aus den Protokollen, Protokolle im Entwurf für die Freigabe
  if (can(req, P_VS.edit) || can(req, P_VS.approve)) out.push(...await vorstandAufgaben(db, { aufgaben: can(req, P_VS.edit), freigabe: can(req, P_VS.approve) }));
  // Ideenbox (#809): neue Ideen, die der Vorstand noch nicht gesichtet hat – je Idee
  if (can(req, P_VS.edit)) out.push(...await ideenAufgaben(db));
  // Themenparkplatz: überfällige und bald fällige Checklistenschritte (Pflege) bzw. die eigenen (Helfer und Vorstand, „Meine Aufgaben“)
  if (can(req, P_VS.edit) || can(req, P_VS.helfer) || can(req, P_VS.display)) {
    const [ich] = req.user?.id ? await db`select adrnr from tco.mitglied_benutzer where benutzer_id = ${req.user.id}` : [];
    out.push(...await schrittAufgaben(db, { pflege: can(req, P_VS.edit), adrnr: (ich?.adrnr as string) ?? null, stichtag: heute() }));
  }
  // Umlaufbeschlüsse: eigene Abstimmung offen (jedes Vorstandsmitglied des Umlaufs, auch ohne weitere Rechte), Übertrag ins Protokoll ausstehend (Pflege)
  {
    const [ich] = req.user?.id ? await db`select adrnr from tco.mitglied_benutzer where benutzer_id = ${req.user.id}` : [];
    out.push(...await umlaufAufgaben(db, { adrnr: (ich?.adrnr as string) ?? null, pflege: can(req, P_VS.edit), heute: heute() }));
  }
  // Startplan (#811): eigener offener Plan bzw. der der eigenen Kinder; für den Vorstand Neumitglieder, die nach Wochen nichts erledigt bzw. nie gebucht haben
  if (req.user?.id && !req.user.apiKey && can(req, P_EA.mein)) out.push(...await einarbeitungAufgaben(db, req.user.id));
  if (can(req, P_EA.display)) {
    const still = (await einarbeitungPlaene(db)).filter((p) => !p.ausgetreten && p.hinweise.length);
    if (still.length) {
      out.push({
        key: 'EA_HINWEISE', bereich: 'Vorstand', icon: 'journey-arrive', state: 'Critical',
        titel: `${still.length} Neumitglied${still.length === 1 ? '' : 'er'} ohne Fortschritt`,
        text: still.slice(0, 5).map((p) => `${p.name}: ${p.hinweise.join(', ')}`).join('; ') + (still.length > 5 ? ' …' : '') + ' – vielleicht kurz anrufen?',
        datum: still.map((p) => p.start).sort()[0], pfad: '/tco/einarbeitung',
      });
    }
  }
  // Sponsoren: auslaufende Verträge, ablaufende Kündigungsfristen (Vorstand) und fällige Abrechnungen (Kassenwart) – je Art ein Eintrag
  if (can(req, P_SPO.display)) out.push(...await sponsorenAufgaben(db, heute()));
  // Vereinsunterlagen: laufen ab oder sind abgelaufen (Vorstand) – ein Eintrag
  if (can(req, P_UL.display)) out.push(...await unterlagenAufgaben(db, heute()));
  if (can(req, P_PUB.freigeben) || can(req, P_PUB.edit)) {
    out.push(...await veroeffentlichenAufgaben(db, { freigeben: can(req, P_PUB.freigeben), edit: can(req, P_PUB.edit), benutzer: req.user?.id ?? null }));
  }

  // Bankimport: automatisch gebuchte bzw. im Probelauf erkannte Zahlungseingänge ansehen
  out.push(...await autoAufgaben(db, req));
  out.push(...await belegAutoAufgaben(db, req));

  // Online-Zahlung: bezahlt, aber nicht automatisch verbucht (Rechnung schon bezahlt, Periode abgeschlossen …) – Kassenwart klärt
  if (can(req, 'tco.onlinezahlung:display')) {
    const [k] = await db`select count(*)::int as n, coalesce(sum(betrag), 0)::float8 as betrag, to_char(min(bezahlt_am) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit
                           from tco.oz_zahlungen where klaerung is not null and geklaert_am is null`;
    if (k?.n) {
      out.push({
        key: 'OZ_KLAEREN', bereich: 'Kassenwart', icon: 'payment-approval', state: 'Critical',
        titel: `${k.n} Online-Zahlung${k.n === 1 ? '' : 'en'} klären`,
        text: `Eingegangen, aber nicht automatisch verbucht (zusammen ${Number(k.betrag).toFixed(2).replace('.', ',')} €) – von Hand buchen oder erstatten, dann als geklärt vermerken.`,
        datum: k.seit ?? undefined, pfad: '/tco/zahlungen?kachel=klaeren',
      });
    }
  }

  // Kassenwart (#232, E3): aus der Zeit der doppelten Pflege steht in den Gläubigerdaten noch eine andere IBAN als beim Verein –
  // einmalige Entscheidung, bis dahin zieht die Lastschrift weiter über das bisherige Konto ein
  if (can(req, 'tco.soll:glaeubiger')) {
    const [k] = await db`select c.iban as eigen, v.iban as verein from tco.soll_cfg c, tco.verein v where c.cfgid = 'TCO' and v.id = 1 and trim(coalesce(c.iban, '')) <> ''`;
    const norm = (x: unknown) => String(x ?? '').replace(/\s/g, '').toUpperCase();
    if (k && norm(k.eigen) !== norm(k.verein)) {
      out.push({
        key: 'SOLL_KONTO', bereich: 'Kassenwart', icon: 'money-bills', state: 'Critical',
        titel: 'Lastschriftkonto weicht vom Vereinskonto ab',
        text: `Die Lastschrift zieht noch über ${maskiert(norm(k.eigen))} ein, beim Verein steht ${norm(k.verein) ? maskiert(norm(k.verein)) : 'keine IBAN'}. `
          + 'IBAN und BIC werden nur noch unter „Verein und Bank“ gepflegt – bitte im Kapitel „Beitragseinzug“ entscheiden.',
        datum: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }), pfad: '/admin/einstellungen?kapitel=tco.beitragseinzug',
      });
    }
  }

  // Kassenwart: Mitglieder, die per E-Mail nicht erreichbar sind (../emailsperre.ts) – bleibt stehen, bis die Adressen berichtigt
  // oder die Vermerke zurückgenommen sind; bis dahin gehen nur Rechnungen an diese Adressen
  if (can(req, 'tco.mitglieder:display')) {
    const u = await emailUnzustellbarAnzahl(db);
    if (u.n) {
      out.push({
        key: 'EMAIL_UNZUSTELLBAR', bereich: 'Kassenwart', icon: 'email', state: 'Critical',
        titel: `${u.n} Mitglied${u.n === 1 ? '' : 'er'} per E-Mail nicht erreichbar`,
        text: 'Die E-Mail-Adresse ist als unzustellbar vermerkt – das Portal sendet nur noch Rechnungen dorthin. Adresse berichtigen oder den Vermerk zurücknehmen.',
        datum: u.seit, pfad: '/tco/mitglieder?status=UNZUSTELLBAR',
      });
    }
  }

  // Kassenwart: vom Trainer freigegebene, noch nicht (vollständig) bezahlte Zeitnachweise
  if (can(req, 'tco.jt:display')) {
    const rows = await db`
      select d.adrnr, d.monat, d.belegnr, coalesce(d.stunden, 0)::float8 as stunden, coalesce(d.betrag, 0)::float8 as betrag,
             coalesce(d.bezahlt_betrag, 0)::float8 as bezahlt_betrag,
             to_char(d.freigegeben_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am,
             coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), d.adrnr) as name,
             d.oeffnung_angefragt_am is not null as oeffnung, d.oeffnung_grund
        from tco.jt_doku d left join tco.mitglieder m on m.adrnr = d.adrnr
       where d.freigegeben_am is not null and (d.bezahlt_am is null or coalesce(d.bezahlt_betrag, 0) < coalesce(d.betrag, 0))
       order by d.freigegeben_am`;
    for (const r of rows) {
      const offen = Math.max(0, Number(r.betrag) - Number(r.bezahlt_betrag));
      out.push(r.oeffnung ? {
        key: `JT:${r.adrnr}:${r.monat}`, bereich: 'Kassenwart', icon: 'unlocked', state: 'Critical',
        titel: `${r.name} bittet um Öffnung von ${monatsname(r.monat)}`,
        text: r.oeffnung_grund ? `Grund: ${r.oeffnung_grund}` : 'Freigabe zurücknehmen, damit der Trainer korrigieren kann.',
        datum: r.am, pfad: `/tco/jugendtraining?monat=${r.monat}&tab=abr`, betrag: offen,
      } : {
        key: `JT:${r.adrnr}:${r.monat}`, bereich: 'Kassenwart', icon: 'family-care', state: 'Information',
        titel: `Zeitnachweis ${r.name} – ${monatsname(r.monat)} freigegeben`,
        text: `${Number(r.stunden).toLocaleString('de-DE')} Std., ${eur(offen)} € zur Zahlung${r.belegnr ? ` · ${r.belegnr}` : ''}`,
        datum: r.am, pfad: `/tco/jugendtraining?monat=${r.monat}&tab=abr`, betrag: offen,
      });
    }
  }

  // Clubhausabrechnung (#521): aus Paperless-Belegen angelegte Getränkerechnungen, die noch niemand geprüft und gesichert hat
  if (can(req, 'tco.clubhaus:edit')) {
    const [g] = await db`select count(*)::int as n, to_char(min(i.angelegt at time zone 'Europe/Berlin'), 'YYYY-MM-DD') as seit,
                                count(*) filter (where i.hinweis is not null and i.hinweis <> 'aus dem Beleg angelegt')::int as hinweise
                           from tco.werg_info i where i.pruefen and exists (select 1 from tco.werg w where w.rgnr = i.rgnr)`;
    if (g?.n) {
      out.push({
        key: 'CH_RG_PRUEFEN', bereich: 'Clubhaus', icon: 'sales-document', state: g.hinweise ? 'Critical' : 'Information',
        titel: `${g.n} Getränkerechnung${g.n === 1 ? '' : 'en'} aus Belegen prüfen`,
        text: g.hinweise ? `${g.hinweise} mit nicht zugeordneten Zeilen oder Hinweisen – „abrechnen als“ wählen und sichern.` : 'Positionen mit dem Beleg vergleichen und sichern.',
        datum: g.seit, pfad: '/tco/clubhaus',
      });
    }
  }

  // Clubhaus-Verzehr: offene Gastbelege (nicht kassiert) und überfällige Sammelabrechnungen
  if (can(req, 'tco.verzehr:display')) {
    const [g] = await db`select count(*)::int as n, coalesce(sum(betrag), 0)::float8 as betrag, to_char(min(datum), 'YYYY-MM-DD') as seit
                           from tco.vz_belege where art = 'GAST' and status = 'OFFEN' and datum < current_date`;
    if (g?.n) {
      out.push({
        key: 'VZ_GAST_OFFEN', bereich: 'Clubhaus', icon: 'meal', state: 'Critical',
        titel: `${g.n} Gastbeleg${g.n === 1 ? '' : 'e'} nicht kassiert`,
        text: `${eur(Number(g.betrag))} € aus vergangenen Abenden – an der Theke kassieren oder stornieren.`,
        datum: g.seit, pfad: '/tco/theke', betrag: Number(g.betrag),
      });
    }
    const [f] = await db`select count(*)::int as n, coalesce(sum(betrag), 0)::float8 as betrag, to_char(min(faellig), 'YYYY-MM-DD') as seit
                           from tco.vz_belege where art = 'SAMMEL' and status = 'GESTELLT' and faellig < current_date and zahlart <> 'LASTSCHRIFT'`;
    if (f?.n) {
      out.push({
        key: 'VZ_UEBERFAELLIG', bereich: 'Clubhaus', icon: 'receipt', state: 'Critical',
        titel: `${f.n} Verzehrabrechnung${f.n === 1 ? '' : 'en'} überfällig`,
        text: `${eur(Number(f.betrag))} € offen – Zahlungseingang prüfen oder erinnern.`,
        datum: f.seit, pfad: '/tco/verzehrbuch?tab=belege', betrag: Number(f.betrag),
      });
    }
    const [o] = await db`select count(distinct adrnr)::int as n, coalesce(sum(betrag), 0)::float8 as betrag from tco.vz_posten
                           where adrnr is not null and rgnr is null and storniert_am is null and datum < date_trunc('month', current_date)`;
    if (o?.n) {
      out.push({
        key: 'VZ_ABSCHLUSS', bereich: 'Clubhaus', icon: 'sales-order', state: 'Information',
        titel: 'Monatsabschluss Verzehr steht an',
        text: `${o.n} Mitglied${o.n === 1 ? '' : 'er'} mit ${eur(Number(o.betrag))} € offenem Verzehr aus Vormonaten.`,
        datum: null, pfad: '/tco/verzehrbuch?tab=abschluss', betrag: Number(o.betrag),
      });
    }
  }

  // Der Nextcloud-Export der Sicherung steht seit #232 (V2) im Arbeitsvorrat des Kerns (server/src/lib/arbeitsvorrat.ts)

  // Vorstand: Registrierungen von Mitgliedern – je Antrag mit Zuordnungsvorschlag, prüfen und freigeben
  if (can(req, 'tco.registrierung:mitglied')) {
    const { registrierungenLesen } = await import('../platz/registrierung.js');
    for (const r of (await registrierungenLesen(db, 'OFFEN', 'MITGLIED')) as (Record<string, any> & { vorschlaege: { art: string; name: string; info: string; grund: string }[] })[]) {
      const v = r.vorschlaege.find((x) => x.art === 'MITGLIED');
      out.push({
        key: `REG_MITGLIED:${r.id}`, bereich: 'Vorstand', icon: 'add-employee', state: v ? 'Information' : 'Critical',
        titel: `Registrierung ${r.anzeigename} als Mitglied`,
        text: v ? `Vorschlag: ${v.name} – ${v.info} (${v.grund}). Prüfen und freigeben.` : 'Kein passendes Mitglied gefunden – bitte prüfen, zuordnen oder ablehnen.',
        datum: new Date(r.erstellt).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 10), pfad: `/tco/registrierungen?id=${r.id}`,
      });
    }
  }

  // Kassenwart: Mitgliedsanträge und Vertragswechsel (bestätigte Vertragsangebote) – je Antrag, warten auf Prüfung und Übernahme
  if (can(req, 'tco.antraege:edit')) {
    const rows = await db`
      select a.id, a.nummer, to_char(a.eingang at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am, a.daten,
             coalesce((select (v.daten->>'vertragsaenderung')::boolean from tco.vertragsangebote v where v.nummer = a.daten->>'angebot_nr'), false) as wechsel
        from tco.mitgliedsantraege a where a.status = 'EINGANG' order by a.eingang`;
    for (const r of rows) {
      const pers = ((r.daten?.personen ?? []) as { vorname?: string; nachname?: string }[]).map((p) => `${p.vorname ?? ''} ${p.nachname ?? ''}`.trim()).filter(Boolean);
      const name = pers.length > 1 ? `${pers[0]} und ${pers.length - 1} weitere` : pers[0] ?? r.nummer;
      out.push({
        key: `MITGLIEDSANTRAG:${r.id}`, bereich: 'Kassenwart', icon: r.wechsel ? 'request' : 'personnel-view', state: 'Critical',
        titel: r.wechsel ? `Vertragswechsel ${name}` : `Mitgliedsantrag ${name}`,
        text: r.wechsel ? `${r.nummer} · Vertragsangebot bestätigt – prüfen und übernehmen (Verträge werden ergänzt).`
          : `${r.nummer} · online eingegangen – prüfen und übernehmen (Mitglied, Vertrag, SEPA-Mandat und Benutzer werden angelegt).`,
        datum: r.am, pfad: '/tco/mitgliedsantraege',
      });
    }
  }

  // Jugendwart: Schnuppertraining (#86) – jede neue Anmeldung wartet auf Kontaktaufnahme
  if (can(req, 'tco.schnupper:edit')) {
    const rows = await db`
      select s.adrnr, s.nummer, to_char(s.eingang at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am, s.alter_jahre, s.stufe, s.mitteilung,
             coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), s.nummer) as name
        from tco.schnupper s left join tco.mitglieder m on m.adrnr = s.adrnr
       where s.status = 'NEU' order by s.eingang`;
    const STUFE: Record<string, string> = { NEU: 'neu im Tennis', ANFAENGER: 'Anfänger', FORTGESCHRITTEN: 'fortgeschritten' };
    for (const r of rows) {
      out.push({
        key: `SCHNUPPER:${r.adrnr}`, bereich: 'Jugendwart', icon: 'physical-activity', state: 'Critical',
        titel: `Anmeldung zum Schnuppertraining: ${r.name}`,
        text: [r.nummer, r.alter_jahre != null ? `${r.alter_jahre} Jahre` : '', STUFE[r.stufe] ?? '', r.mitteilung ? `„${String(r.mitteilung).slice(0, 120)}“` : '',
          'bitte Kontakt aufnehmen und einen Termin vereinbaren'].filter(Boolean).join(' · '),
        datum: r.am, pfad: '/tco/schnuppertraining',
      });
    }
  }

  // Hallenwart (#11): kommende Hallen-Einzelbuchungen (heute + 7 Tage) von Personen ohne Hallenschlüssel am Buchungstag – aufsperren
  if (can(req, 'tco.platzbuchung:verwalten')) {
    const rows = await db`
      select b.bid, b.datum::text as datum, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis,
             coalesce(nullif(trim(u.display_name), ''), initcap(b.kunde)) as name
        from tco.bookings b
        join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) and p.art = 'HALLE'
        left join core.users u on u.id = b.benutzer_id
       where b.status = '1' and b.benutzer_id is not null
         and b.datum between (now() at time zone 'Europe/Berlin')::date and (now() at time zone 'Europe/Berlin')::date + 7
         and not exists (select 1 from tco.schluessel s
                          where s.adrnr = ${db.unsafe(ADRNR_ZU_BENUTZER('b.benutzer_id'))} and s.ausgabe is not null and s.ausgabe <= b.datum
                            and (s.ruecknahme is null or s.ruecknahme > b.datum))
         and not exists (select 1 from tco.halle_geklaert g where g.bid = b.bid and g.datum = b.datum)
       order by b.datum, b.time_start`;
    for (const r of rows) {
      const [j, m, t] = [r.datum.slice(0, 4), r.datum.slice(5, 7), r.datum.slice(8, 10)];
      out.push({
        key: `HALLENWART:${r.bid}:${r.datum}`, bereich: 'Hallenwart', icon: 'locked', state: 'Information',
        titel: `Halle aufsperren: ${t}.${m}.${j} ${r.von}–${r.bis} Uhr`,
        text: `${r.name} hat keinen Hallenschlüssel – meldet sich bei ${HALLENWART.name}.`,
        datum: r.datum, pfad: can(req, 'tco.platz:admin') ? `/tco/platzverwaltung?tab=belegung&datum=${r.datum}` : `/tco/platz-buchen?datum=${r.datum}`,
        erledigen: { text: 'mit dem Kunden geklärt', url: '/dashboard/arbeitsvorrat/halle-geklaert', body: { bid: r.bid, datum: r.datum } },
      });
    }
  }

  // Kassenwart: heute über Einzelbuchungen erfasste Hallenbuchungen – darunter die einzelnen Buchungen mit Absprung in die Buchungsmaske
  if (can(req, 'tco.halle:display') || can(req, 'tco.platzbuchung:verwalten')) {
    const maske = can(req, 'tco.platz:admin') ? (d: string) => `/tco/platzverwaltung?tab=belegung&datum=${d}`
      : can(req, 'tco.platzbuchung:verwalten') ? (d: string) => `/tco/platz-buchen?datum=${d}` : () => '/tco/halle';
    const rows = await db`
      select b.bid, b.datum::text as datum, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis,
             coalesce(nullif(trim(u.display_name), ''), initcap(b.kunde), '–') as name, b.preis::float8 as preis, coalesce(b.quelle, 'EP3') as quelle
        from tco.bookings b
        join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) and p.art = 'HALLE'
        left join core.users u on u.id = b.benutzer_id
       where b.status = '1' and b.erstellt = (now() at time zone 'Europe/Berlin')::date
       order by b.datum, b.time_start`;
    if (rows.length) {
      const tm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
      const summe = rows.reduce((x, r) => x + Number(r.preis ?? 0), 0);
      out.push({
        key: 'HALLE_HEUTE', bereich: 'Kassenwart', icon: 'appointment-2', state: 'Information',
        titel: `Heute ${rows.length} Hallenbuchung${rows.length === 1 ? '' : 'en'} als Einzelbuchung erfasst`,
        text: `Neu angelegte Einzelbuchungen der Halle (Portal und EP3) mit Erfassungsdatum heute · ${eur(summe)} €`,
        datum: null, pfad: maske(rows[0].datum), betrag: summe,
        kinder: rows.map((r) => ({
          key: `HALLE_HEUTE:${r.bid}:${r.datum}`, bereich: 'Kassenwart', icon: 'appointment', state: 'Information' as const,
          titel: `${tm(r.datum)} ${r.von}–${r.bis} Uhr · ${r.name}`,
          text: `${r.preis != null ? `${eur(Number(r.preis))} €` : 'ohne Preis'} · ${r.quelle === 'PORTAL' ? 'Portal' : 'EP3'}`,
          datum: r.datum, pfad: maske(r.datum), betrag: Number(r.preis ?? 0),
        })),
      });
    }
  }

  // Kassenwart (#11): Abo-Bewerbung – bestätigte Abos und angenommene Angebote freigeben; Ausnahmen, wenn eine E-Mail nicht zugestellt werden konnte
  if (can(req, 'tco.platz:admin')) {
    const rows = await db`
      select w.id, w.art, w.name, w.status, w.wochentag, w.von, w.bis, w.mail_fehler, coalesce(p.name, '') as platz,
             to_char(coalesce(w.entschieden, w.angelegt) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am, s.name as saison
        from tco.abo_wunsch w join tco.abo_saison s on s.id = w.saison_id and s.aktiv left join tco.plaetze p on p.id = w.platz_id
       where w.status in ('BESTAETIGT', 'ANGENOMMEN') or (w.mail_fehler is not null and w.status in ('OFFEN', 'ANGEBOTEN'))
       order by w.wochentag, w.von, w.id`;
    const WT = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const zeit = (r: Record<string, any>) => `${WT[r.wochentag]} ${hm(r.von)}–${hm(r.bis)} Uhr ${r.platz}`.trim();
    const pfad = '/tco/platzverwaltung?tab=abos&ansicht=saison'; // Abo-Saison verwalten: Platzverwaltung, Reiter „Abos“ → Saison & Fristen
    const mails: Aufgabe[] = [];
    for (const r of rows) {
      if (r.mail_fehler && ['OFFEN', 'ANGEBOTEN'].includes(r.status)) {
        mails.push({
          key: `ABO_MAIL:${r.id}`, bereich: 'Kassenwart', icon: 'email', state: 'Negative',
          titel: `${r.name} nicht per E-Mail erreichbar`,
          text: `${zeit(r)} · ${r.status === 'OFFEN' ? 'Bestätigung des Abos steht aus' : 'Angebot aus der Warteliste wartet auf Annahme'} – ${r.mail_fehler}. Bitte persönlich ansprechen.`,
          datum: r.am, pfad,
          erledigen: { text: 'erledigt – nicht mehr anzeigen', url: '/platz/admin/abowunsch/mail-erledigt', body: { id: r.id } },
        });
      } else {
        out.push({
          key: `ABO_FREIGABE:${r.id}`, bereich: 'Kassenwart', icon: 'approvals', state: 'Critical',
          titel: `Hallenabo ${r.saison} freigeben: ${r.name}`,
          text: `${zeit(r)} · ${r.art === 'BESTAETIGUNG' ? 'vom bisherigen Abonnenten bestätigt' : 'Angebot aus der Warteliste angenommen'} – erst die Freigabe legt das Abo an.`,
          datum: r.am, pfad,
          erledigen: { text: 'freigeben', url: '/platz/admin/abowunsch/freigeben', body: { id: r.id } },
        });
      }
    }
    // Ausnahmen gesammelt: ein Eintrag mit den einzelnen darunter – einzeln oder alle auf einmal erledigen
    if (mails.length) {
      out.push({
        key: 'ABO_MAIL', bereich: 'Kassenwart', icon: 'email', state: 'Negative',
        titel: `Hallenabo ${rows[0].saison}: ${mails.length} Abonnent${mails.length === 1 ? '' : 'en'} bzw. Interessent${mails.length === 1 ? '' : 'en'} nicht per E-Mail erreichbar`,
        text: 'Keine E-Mail-Adresse gepflegt oder Versand gescheitert – bitte persönlich ansprechen. Erledigte Hinweise werden nicht mehr angezeigt.',
        datum: mails[0].datum, pfad, kinder: mails,
        erledigen: { text: 'alle erledigt – nicht mehr anzeigen', url: '/platz/admin/abowunsch/mail-erledigt', body: {} },
      });
    }
    // neue Bewerbungen um ein Hallenabo (Warteliste) – zur Kenntnis, je Bewerbung mit Position (Mitglied, Hallenumsatz, Eingang)
    const { saisonenLesen, wuensche } = await import('../platz/abowunsch.js');
    const { laufende, folge } = await saisonenLesen(db);
    const hallen = new Map((await db`select id, name from tco.plaetze`).map((p) => [p.id as number, p.name as string]));
    const warten: Record<string, any>[] = [];
    for (const s of [laufende, folge]) {
      if (!s) continue;
      const alle = await wuensche(db, s.id);
      for (const w of alle.filter((x) => x.status === 'WARTET')) {
        const l = alle.filter((x) => x.status === 'WARTET' && x.platz_id === w.platz_id && x.wochentag === w.wochentag && x.von < w.bis && x.bis > w.von);
        warten.push({ ...w, platz: hallen.get(w.platz_id) ?? '', saison: s.name, am: w.angelegt.slice(0, 10), position: l.indexOf(w) + 1 });
      }
    }
    warten.sort((a, b) => a.wochentag - b.wochentag || a.von - b.von || a.id - b.id);
    // Folgesaison: Hinweis eine Woche vor dem automatischen Start der Bestätigungsphase (danach gehen E-Mails an die Abonnenten)
    if (folge && !folge.gestartet_am && folge.start_am) {
      const tage = Math.round((Date.parse(`${folge.start_am}T12:00:00Z`) - Date.parse(`${heute()}T12:00:00Z`)) / 86_400_000);
      if (tage >= 0 && tage <= 7) {
        out.push({
          key: `ABO_START:${folge.id}`, bereich: 'Kassenwart', icon: 'appointment', state: 'Critical',
          titel: `Hallenabo ${folge.name}: Bestätigungsphase startet ${tage === 0 ? 'heute' : `am ${folge.start_am.slice(8, 10)}.${folge.start_am.slice(5, 7)}.`}`,
          text: `Die Abonnenten der laufenden Saison werden dann per E-Mail gebeten, ihr Abo bis ${folge.bestaetigen_bis.slice(8, 10)}.${folge.bestaetigen_bis.slice(5, 7)}. zu bestätigen. Verschieben: Startdatum oder E-Mail-Pause in Platzverwaltung → Abos → Saison & Fristen.`,
          datum: folge.start_am, pfad,
        });
      }
    }
    if (warten.length) {
      out.push({
        key: 'ABO_BEWERBUNG', bereich: 'Kassenwart', icon: 'waiver', state: 'Information',
        titel: `${warten.length} Bewerbung${warten.length === 1 ? '' : 'en'} um ein Hallenabo ${warten[0].saison}`,
        text: 'Warteliste (Mitglied vor Nichtmitglied, dann Hallenumsatz, dann Eingang) – freie Stunden werden ab dem Nachrück-Termin angeboten; gebucht wird erst mit der Freigabe.',
        datum: warten.map((r) => r.am as string).sort().pop() ?? null, pfad,
        kinder: warten.map((r) => ({
          key: `ABO_BEWERBUNG:${r.id}`, bereich: 'Kassenwart', icon: 'waiver', state: 'Information' as const,
          titel: `${r.name}${r.mitglied ? '' : ' (kein Mitglied)'}: ${zeit(r)}`, text: `Position ${r.position} auf der Warteliste`, datum: r.am, pfad,
        })),
      });
    }
  }

  // Kassenwart: über den Dokumenten-Upload nach Paperless geladene Dokumente mit Folgeaktion „Überweisung an Einreicher“ –
  // als Gruppe mit den einzelnen Dokumenten darunter; einzeln oder alle als überwiesen kennzeichnen
  if (can(req, 'tco.fi:buchen')) {
    const rows = await db`
      select id, dok_id, titel, einreicher, to_char(am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am
        from tco.upload_folge where erledigt_am is null and folgeaktion ~* 'überweisung[[:space:]]+an[[:space:]]+einreicher' order by am, id`;
    if (rows.length) {
      const kinder: Aufgabe[] = rows.map((r) => ({
        key: `UPLOAD_UEBERWEISUNG:${r.id}`, bereich: 'Kassenwart', icon: 'money-bills', state: 'Critical' as const,
        titel: `Überweisung an ${r.einreicher}: ${r.titel}`,
        text: `Über den Dokumenten-Upload nach Paperless geladen${r.dok_id ? ` · Dokument ${r.dok_id}` : ' · wird in Paperless noch verarbeitet'} · Folgeaktion „Überweisung an Einreicher“.`,
        datum: r.am, pfad: '/tco/upload',
        erledigen: { text: 'überwiesen', url: '/dashboard/arbeitsvorrat/upload-erledigt', body: { id: r.id } },
        zahlung: { id: Number(r.id) },
      }));
      out.push({
        key: 'UPLOAD_UEBERWEISUNG', bereich: 'Kassenwart', icon: 'upload-to-cloud', state: 'Critical',
        titel: `${rows.length} neue${rows.length === 1 ? 's Dokument' : ' Dokumente'}: Überweisung an Einreicher`,
        text: 'Über die Uploadfunktion nach Paperless geladene Belege, die dem Einreicher zu erstatten sind.',
        datum: rows[0].am, pfad: '/tco/upload', kinder,
        erledigen: { text: 'alle überwiesen', url: '/dashboard/arbeitsvorrat/upload-erledigt', body: {} },
      });
    }
  }

  // Kassenwart: neue Rechnungen aus Paperless ohne Zahlungsart, ausgebliebene Abbuchungen
  out.push(...await rechnungsAufgaben(db, req));

  // Kassenwart: hochgeladene Rechnungen mit Folgeaktion „Zahlung durch Verein“, solange sie nicht bezahlt sind oder in einem Lauf stehen
  if (can(req, 'tco.zahlungslauf:edit')) {
    const rows = await db`
      select u.id, u.dok_id, u.titel, u.einreicher, to_char(u.am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am, r.status is not null as geprueft
        from tco.upload_folge u left join tco.vereinsrechnungen r on r.doc_id = u.dok_id
       where u.erledigt_am is null and u.folgeaktion ~* 'zahlung[[:space:]]+durch[[:space:]]+(den[[:space:]]+)?verein'
         and not exists (select 1 from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id
                          where p.quelle = 'VEREIN' and p.quelle_ref = u.dok_id::text and l.status <> 'STORNIERT')
         and not exists (select 1 from tco.fipapermap m where ltrim(m.doknr, '0') = u.dok_id::text)
       order by u.am, u.id`;
    if (rows.length) {
      out.push({
        key: 'ZAHLUNG_VEREIN', bereich: 'Kassenwart', icon: 'journey-depart', state: 'Critical',
        titel: `${rows.length} Rechnung${rows.length === 1 ? '' : 'en'}: Zahlung durch Verein`,
        text: 'Hochgeladene Rechnungen, die der Verein direkt bezahlt. Im Zahlungslauf prüfen und überweisen.',
        datum: rows[0].am, pfad: '/tco/zahlungslauf',
        kinder: rows.map((r) => ({
          key: `ZAHLUNG_VEREIN:${r.id}`, bereich: 'Kassenwart', icon: 'journey-depart', state: 'Critical' as const, titel: r.titel,
          text: `Hochgeladen von ${r.einreicher}${r.dok_id ? ` · Dokument ${r.dok_id}` : ' · wird in Paperless noch verarbeitet'} · ${r.geprueft ? 'geprüft, noch in keinem Zahlungslauf' : 'Zahlungsdaten noch prüfen'}`,
          datum: r.am, pfad: '/tco/zahlungslauf',
        })),
      });
    }
  }

  // Vorstand: Registrierungen externer Hallennutzer warten auf Bestätigung (nur ohne E-Mail-Bestätigung)
  if (can(req, 'tco.platz:admin')) {
    const [r] = await db`select count(*)::int as n, to_char(min(erstellt) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit
                           from tco.registrierungen where status = 'OFFEN' and art = 'EXTERN'`;
    if (r?.n) {
      out.push({
        key: 'REGISTRIERUNG', bereich: 'Vorstand', icon: 'add-employee', state: 'Critical',
        titel: `${r.n} Registrierung${r.n === 1 ? '' : 'en'} zu bestätigen`,
        text: 'Neue Hallennutzer warten auf Freigabe in der Platzverwaltung.',
        datum: r.seit, pfad: '/tco/platzverwaltung',
      });
    }
  }
  // Kündigungen aus „Meine Mitgliedschaft“ (#232): Der Vorstand gibt frei, prüft die Kündigungsbestätigung und sendet sie
  if (can(req, 'tco.mitglieder:edit')) {
    const rows = await db`
      select k.id::int as id, k.status, k.adrnr, k.text, k.grund, k.eingang::text as eingang, k.benutzer, m.vorname, m.nachname
        from tco.kuendigungen k join tco.mitglieder m on m.adrnr = k.adrnr
       where k.status in ('OFFEN', 'FREIGEGEBEN') order by k.eingang, k.id`;
    for (const r of rows) {
      const name = `${r.vorname ?? ''} ${r.nachname ?? ''}`.trim() || r.benutzer;
      out.push({
        key: `KUENDIGUNG:${r.id}`, bereich: 'Vorstand', icon: 'decline', state: 'Critical',
        titel: r.status === 'OFFEN' ? `Kündigung freigeben: ${name}` : `Kündigungsbestätigung prüfen und senden: ${name}`,
        text: `${r.text}${r.grund ? ` Grund: ${r.grund}` : ''}`,
        datum: r.eingang, pfad: `/tco/mitglieder?adrnr=${r.adrnr}`, aktion: { art: 'KUENDIGUNG', id: r.id },
      });
    }
  }
  // Beitragswechsel und Jugendtraining aus „Meine Mitgliedschaft“: Der Vorstand gibt frei, danach geht die Mitgliederinformation
  // per E-Mail an das Mitglied; ging sie nicht hinaus, bleibt der Antrag hier (erneut senden oder ohne E-Mail abschließen)
  if (can(req, 'tco.mitglieder:edit')) {
    const rows = await db`
      select a.id::int as id, a.status, a.typ, a.adrnr, a.text, a.eingang::text as eingang, a.benutzer, m.vorname, m.nachname
        from tco.mg_aenderungen a join tco.mitglieder m on m.adrnr = a.adrnr
       where a.status in ('OFFEN', 'FREIGEGEBEN') order by a.eingang, a.id`;
    for (const r of rows) {
      const name = `${r.vorname ?? ''} ${r.nachname ?? ''}`.trim() || r.benutzer;
      const was = r.typ === 'BEITRAGSWECHSEL' ? 'Beitragswechsel' : 'Jugendtraining';
      out.push({
        key: `MG_AENDERUNG:${r.id}`, bereich: 'Vorstand', icon: r.typ === 'BEITRAGSWECHSEL' ? 'switch-classes' : 'family-care', state: r.status === 'OFFEN' ? 'Critical' : 'Negative',
        titel: r.status === 'OFFEN' ? `${was} freigeben: ${name}` : `Mitgliederinformation nicht gesendet: ${name}`,
        text: `${r.text}${r.benutzer && r.status === 'OFFEN' ? ` – eingereicht von ${r.benutzer}` : ''}`,
        datum: r.eingang, pfad: `/tco/mitglieder?adrnr=${r.adrnr}`, aktion: { art: 'MG_AENDERUNG', id: r.id },
      });
    }
  }
  // Dokumenteneingang (#232, V1): Vorgänge, deren Ablage gescheitert ist oder die auf eine Prüfung warten
  if (can(req, 'tco.eingang:display')) {
    const [e] = await db`select count(*) filter (where status = 'fehler')::int as fehler, count(*) filter (where status = 'pruefen')::int as pruefen,
                                to_char(min(eingang_am) filter (where status = 'fehler') at time zone 'Europe/Berlin', 'YYYY-MM-DD') as fehler_seit,
                                to_char(min(eingang_am) filter (where status = 'pruefen') at time zone 'Europe/Berlin', 'YYYY-MM-DD') as pruefen_seit
                           from tco.eing_vorgaenge where status in ('fehler', 'pruefen')`;
    if (e?.fehler) {
      out.push({
        key: 'EINGANG_FEHLER', bereich: 'Dokumente', icon: 'inbox', state: 'Negative',
        titel: `Dokumenteneingang: ${e.fehler} ${e.fehler === 1 ? 'Vorgang' : 'Vorgänge'} mit Fehler`,
        text: 'Die Ablage ist gescheitert – in der Prüfliste nachsehen und erneut ablegen.',
        datum: e.fehler_seit, pfad: '/tco/dokumenteneingang',
      });
    }
    if (e?.pruefen) {
      out.push({
        key: 'EINGANG_PRUEFEN', bereich: 'Dokumente', icon: 'inbox', state: 'Critical',
        titel: `Dokumenteneingang: ${e.pruefen} ${e.pruefen === 1 ? 'Vorgang' : 'Vorgänge'} zu prüfen`,
        text: 'E-Mails und Anhänge warten in der Prüfliste auf Zuordnung und Ablage.',
        datum: e.pruefen_seit, pfad: '/tco/dokumenteneingang',
      });
    }
  }
  // gemeldete Ereignisse (#232, V1): Selbstbedienung der Mitglieder und Hallennutzer, Läufe, Störungen – bis „gesehen“
  out.push(...await hinweisAufgaben(req, 'tco'));
  return out;
}
