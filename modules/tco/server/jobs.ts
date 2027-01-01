import type { JobDef, JobKontext } from '../../../server/src/job-typen.js';
import { appAktiv, funktionAktiv, modulId } from '../../../server/src/funktionsschalter.js';
import { F_EP3_IMPORT, F_HALLE_AUTO, F_ROLLENABGLEICH } from './funktionen.js';

/**
 * Jobs des Vereinsmoduls (Administration → System → Jobs): jeder automatische Lauf und jede Stapelfunktion, die ohne
 * Eingaben sinnvoll läuft – eingeplant nach Plan oder von Hand („Jetzt ausführen“), jeder Lauf mit Protokoll.
 *
 * Die Fachfunktionen werden erst im Lauf geladen (dynamischer Import): So bleibt die Datei frei von Datenbank und
 * Routen (server/test/tco_jobs.test.ts prüft die Definitionen ohne Datenbank), und es entsteht kein Importkreis über
 * index.ts. Der Test server/test/arbeitsvorrat_absicherung.test.ts leitet aus den Ids („id: 'tco.…'“) die
 * Ereignisquellen „job:<id>“ ab – sie stehen in dashboard/ereignisquellen.ts.
 *
 * Funktionsschalter: Nach Plan läuft nichts, was abgeschaltet ist (der Lauf wird als „leer“ verworfen). Von Hand nur, wo
 * es fachlich unbedenklich ist (Sperren ausgetretener Mitglieder); sonst endet der Lauf mit einer Protokollzeile.
 */

/** pino-artige Ausgaben der Fachfunktionen (log.info(obj, text)) ins Protokoll des Laufs umlenken */
interface Protokoll { info: (o: unknown, t?: string) => void; warn: (o: unknown, t?: string) => void }
function protokoll(ctx: JobKontext): Protokoll & { ende: () => void } {
  let offen = true;
  const text = (o: unknown, t?: string) => {
    if (typeof o === 'string') return o;
    const e = o as { err?: unknown; message?: unknown } | null;
    const grund = o instanceof Error ? o.message : e?.err instanceof Error ? e.err.message : typeof e?.err === 'string' ? e.err : null;
    return [t, grund].filter(Boolean).join(': ') || JSON.stringify(o);
  };
  // Meldungen, die erst nach dem Lauf eintreffen (z. B. ein im Hintergrund fortgesetzter Versand), gehen ins Server-Log
  const aus = (stufe: 'info' | 'warnung') => (o: unknown, t?: string) => {
    if (offen) ctx.log(text(o, t), stufe);
    else (stufe === 'info' ? console.info : console.warn)(`[Job] ${text(o, t)}`);
  };
  return { info: aus('info'), warn: aus('warnung'), ende: () => { offen = false; } };
}

/**
 * Abgeschaltet (Funktionsschalter): nach Plan verwerfen, von Hand mit Protokollzeile beenden. Rückgabe: Ergebnistext,
 * oder null, wenn der Lauf stattfinden darf.
 */
function abgeschaltet(ctx: JobKontext, grund: string | null): string | null {
  if (!grund) return null;
  if (!ctx.manuell) ctx.leer();
  const t = `${grund} – nichts ausgeführt.`;
  ctx.log(t, ctx.manuell ? 'warnung' : 'info');
  return t;
}
const SCHALTER = '(Administration → Einstellungen → Funktionen)';
const appAus = (app: string) => (appAktiv('tco', app) ? null : `Die App „${app}“ ist abgeschaltet ${SCHALTER}`);
const funktionAus = (id: string, name: string) => (funktionAktiv(id) ? null : `Die Funktion „${name}“ ist abgeschaltet ${SCHALTER}`);
/** nichts zu tun: Planläufe nicht aufbewahren, von Hand mit Ergebnis */
function nichts(ctx: JobKontext, t: string): string {
  ctx.leer();
  ctx.log(t);
  return t;
}
/** Jahre, für die der Job Getränkebelege sucht: das laufende, bis Ende März auch das Vorjahr (Belege vom Dezember kommen im Januar) */
export const belegJahre = (heute: string): number[] => {
  const j = Number(heute.slice(0, 4));
  return Number(heute.slice(5, 7)) <= 3 ? [j - 1, j] : [j];
};
const db = () => import('../../../server/src/db.js');
const aenderung = (ctx: JobKontext, action: string, reason?: string) => ({ userId: ctx.von.id, username: ctx.von.name, action, reason });
/** Geburtstags-Job: Glückwünsche, die an einer Störung des Versands scheiterten, so viele Tage lang nachholen */
export const GRUSS_NACHHOLEN_TAGE = 3;
const n = (z: number, eins: string, mehr: string) => `${z} ${z === 1 ? eins : mehr}`;

/**
 * Automatische Zuordnung als Job: aus der Vorschau genau die Buchungen, die der Dialog vorauswählt (`auswahl` – gespielt,
 * ohne Preisfehler), mit dem vorgeschlagenen Ziel (offene Rechnung „In Bearbeitung“, sonst NEU). Ohne Datenbank testbar.
 */
export function autoErlaubt(vorschau: { kunde: string; ziel: string; buchungen: { bid: string; datum: string; auswahl: boolean }[] }[]) {
  return vorschau
    .map((k) => ({ kunde: k.kunde, ziel: k.ziel || 'NEU', buchungen: k.buchungen.filter((b) => b.auswahl).map((b) => ({ bid: b.bid, datum: b.datum })) }))
    .filter((k) => k.buchungen.length > 0);
}

/** Job „Geburtstagsglückwünsche per E-Mail und Push“: ohne Unterschrift kein Versand (Sicherheitsvorgabe nach dem Einspielen). Ohne Datenbank testbar. */
export function geburtstagCfgFehler(unterschrift: string): string | null {
  return unterschrift.trim() ? null
    : 'Keine Unterschrift für automatische Glückwünsche eingetragen (Administration → Einstellungen → TC Oberthal → Mitglieder → Geburtstage und Jubiläen) – nichts gesendet.';
}

export const TCO_JOBS: JobDef[] = [
  // ---------------------------------------------------------------- bisher setInterval/setTimeout in den Routen
  {
    id: 'tco.platz.abolauf',
    text: 'Abo-Bewerbungen: Folgesaison, Start der Bestätigung, Erinnerung, Verfall, Angebote',
    beschreibung: 'Fällige Schritte der laufenden Abo-Saison und der Folgesaison: Folgesaison ein Jahr später anlegen, Bestätigungsphase am '
      + 'eingestellten Tag starten (Abonnenten anschreiben), Erinnerung nach der Bestätigungsfrist, unbestätigte Stunden verfallen lassen, freie '
      + 'Stunden der Warteliste anbieten – mit E-Mail, die E-Mail-Pause der Saison gilt. „Jetzt ausführen“ wirkt wie der Lauf nach Plan; '
      + 'ohne E-Mail bzw. trotz Pause: Platzverwaltung → Abos → Saison & Fristen.',
    bereich: 'Tennishalle → Platzverwaltung',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.platz:admin',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Platz buchen'));
      if (aus) return aus;
      const { aboLauf } = await import('./platz/abowunsch.js');
      const r = await (await db()).withChange(aenderung(ctx, 'ABO_LAUF'), (tx) => aboLauf(tx));
      if (!r.erinnert && !r.verfallen && !r.angeboten && !r.gestartet) return nichts(ctx, 'Nichts fällig (keine laufende Abo-Saison, E-Mail-Pause oder keine fälligen Schritte).');
      const t = `${r.gestartet ? 'Bestätigungsphase gestartet, ' : ''}${r.erinnert} erinnert, ${r.verfallen} verfallen, ${r.angeboten} angeboten.`;
      ctx.log(t);
      return t;
    },
  },
  {
    id: 'tco.platz.erinnerung',
    text: 'Platz buchen: Erinnerung vor dem Termin',
    beschreibung: 'Erinnert die Buchenden an Termine, die in den nächsten Stunden beginnen – ob, wie lange vorher und über welchen Weg, '
      + 'steht unter Einstellungen → TC Oberthal → Tennishalle → Platzbuchung: Benachrichtigungen. Jeder Termin wird höchstens einmal erinnert; wer erst '
      + 'kurz vorher gebucht hat, bekommt keine Erinnerung. „Jetzt ausführen“ wirkt wie der Lauf nach Plan.',
    bereich: 'Tennishalle → Platz buchen',
    standardPlan: { art: 'intervall', minuten: 15 },
    recht: 'tco.platz:admin',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Platz buchen'));
      if (aus) return aus;
      const [{ erinnerungLauf }, { DB }] = await Promise.all([import('./platz/benachrichtigung.js'), import('./verein.js')]);
      const r = await erinnerungLauf(DB);
      if (!r.geprueft) return nichts(ctx, 'Nichts fällig (keine Termine im Erinnerungsfenster oder Erinnerung ausgeschaltet).');
      const t = `${r.erinnert} von ${r.geprueft} Termin(en) erinnert.`;
      ctx.log(t);
      return t;
    },
  },
  {
    id: 'tco.platz.frei',
    text: 'Platz buchen: Warteliste',
    beschreibung: 'Bietet frei gewordene Zeiten dem Ersten der Warteliste an und nach Ablauf der Frist dem Nächsten – auch nach '
      + 'abgesagtem Training, aufgehobener Sperre oder dem EP3-Import. Nach einem Storno im Portal geschieht das sofort; der Job fängt den Rest.',
    bereich: 'Tennishalle → Platz buchen',
    standardPlan: { art: 'intervall', minuten: 5 },
    recht: 'tco.platz:admin',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Platz buchen'));
      if (aus) return aus;
      const [{ freiPruefen }, { DB }] = await Promise.all([import('./platz/frei.js'), import('./verein.js')]);
      const r = await freiPruefen(DB);
      if (!r.angeboten && !r.gemeldet) return nichts(ctx, `Nichts frei geworden (${n(r.offen, 'Eintrag', 'Einträge')} auf der Warteliste).`);
      const t = `${n(r.angeboten, 'Zeit', 'Zeiten')} angeboten, ${n(r.gemeldet, 'Person', 'Personen')} ohne Reservierung benachrichtigt (${n(r.offen, 'Eintrag', 'Einträge')} auf der Warteliste).`;
      ctx.log(t);
      return t;
    },
  },
  {
    id: 'tco.platz.angebot',
    text: 'Platz buchen: freie Hallenstunden für morgen anbieten',
    beschreibung: 'Schreibt am Vorabend allen, die es unter „Platz buchen → Freie Stunden anbieten lassen“ selbst eingeschaltet haben, wenn morgen zu ihren '
      + 'Wunschzeiten die Halle frei ist – höchstens so oft je Woche, wie die Person gewählt hat, und nicht, wenn sie morgen schon spielt. Nur in der '
      + 'Hallensaison (September bis April). Weg der Nachricht: Einstellungen → TC Oberthal → Tennishalle → Platzbuchung: Benachrichtigungen.',
    bereich: 'Tennishalle → Platz buchen',
    standardPlan: { art: 'taeglich', uhrzeit: '17:30', wochentage: [] },
    recht: 'tco.platz:admin',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Platz buchen'));
      if (aus) return aus;
      const [{ angebotLauf }, { DB }] = await Promise.all([import('./platz/angebot.js'), import('./verein.js')]);
      const r = await angebotLauf(DB);
      if (!r.angeboten) return nichts(ctx, `Nichts angeboten (${r.geprueft} Person(en) mit passendem Wochentag, ${r.frei} freie Anfangszeiten morgen).`);
      const t = `${r.angeboten} von ${r.geprueft} Person(en) freie Stunden angeboten.`;
      ctx.log(t);
      return t;
    },
  },
  {
    id: 'tco.instandhaltung.lauf',
    text: 'Schadensmeldungen: Erinnerung bei Sicherheitsrisiko, Fotofrist, Platzampel',
    beschreibung: 'Erinnert Zuständige und Vorstand per E-Mail an Sicherheitsrisiken, die seit über 24 Stunden unverändert sind, und löscht Fotos '
      + 'erledigter Meldungen nach der Frist aus den Stammdaten. „Jetzt ausführen“ tut dasselbe sofort.',
    bereich: 'Instandhaltung → Schadensmeldungen',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.instandhaltung:admin',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Schadensmeldungen'));
      if (aus) return aus;
      const { lauf } = await import('./instandhaltung/logik.js');
      const { mailsSenden } = await import('./instandhaltung/routes.js');
      const r = await (await db()).withChange(aenderung(ctx, 'IH_LAUF'), (tx) => lauf(tx));
      // Platzampel (#805): abgelaufene Angebote abgesagter Termine verfallen, abgelaufene Zustandsmeldungen schließen
      const { ampelLauf } = await import('./instandhaltung/ampel.js');
      const a = await (await db()).withChange(aenderung(ctx, 'IH_LAUF'), (tx) => ampelLauf(tx));
      if (a.verfallen) ctx.log(`${n(a.verfallen, 'Angebot', 'Angebote')} abgesagter Termine verfallen – Zeit wieder frei`);
      for (const nr of a.geschlossen) ctx.log(`Zustandsmeldung ${nr}: Zeitraum abgelaufen – erledigt`);
      if (!r.erinnert.length && !r.fotosGeloescht && !r.mails.length && !a.verfallen && !a.geschlossen.length) return nichts(ctx, 'Nichts fällig.');
      for (const nr of r.erinnert) ctx.log(`Meldung ${nr}: Sicherheitsrisiko seit über 24 Stunden ohne Statuswechsel – Erinnerung`);
      if (r.fotosGeloescht) ctx.log(`${n(r.fotosGeloescht, 'Foto', 'Fotos')} nach Ablauf der Frist gelöscht`);
      const log = protokoll(ctx);
      const gesendet = await mailsSenden(r.mails, { id: ctx.von.id, name: ctx.von.name }, log);
      log.ende();
      if (gesendet < r.mails.length) ctx.log(`${n(r.mails.length - gesendet, 'E-Mail', 'E-Mails')} nicht gesendet (Mailversand nicht eingerichtet oder fehlgeschlagen)`, 'warnung');
      return `${n(r.erinnert.length, 'Erinnerung', 'Erinnerungen')}, ${n(gesendet, 'E-Mail', 'E-Mails')}, ${n(r.fotosGeloescht, 'Foto', 'Fotos')} gelöscht.`;
    },
  },
  {
    id: 'tco.mitglieder.austritt',
    text: 'Benutzer ausgetretener Mitglieder sperren',
    beschreibung: 'Sperrt die Benutzer ausgetretener Mitglieder bzw. entzieht ihnen die Rolle „Mitglied“, wenn sie weitere Rollen haben; jede '
      + 'Sperre steht als Hinweis im Arbeitsvorrat. Trägt außerdem ausgetretene Mitglieder nach Ablauf der Mitgliedschaft aus allen Gruppen aus (bis zum Austrittsdatum bleiben Gekündigte in ihren Gruppen). Schutzfunktion: läuft auch, wenn nur die App „Mitglieder“ abgeschaltet ist, und von Hand immer.',
    bereich: 'Mitglieder → Ausgetretene Mitglieder',
    standardPlan: { art: 'intervall', minuten: 360 },
    recht: 'core.users:edit',
    ausfuehren: async (ctx) => {
      // Funktionsschalter (#232, F1): nach Plan ruht der Lauf nur, wenn das ganze Vereinsmodul abgeschaltet ist
      if (!funktionAktiv(modulId('tco'))) {
        if (!ctx.manuell) return abgeschaltet(ctx, `Das Vereinsmodul ist abgeschaltet ${SCHALTER}`)!;
        ctx.log(`Das Vereinsmodul ist abgeschaltet ${SCHALTER} – von Hand wird trotzdem gesperrt (Schutzfunktion).`);
      }
      const { ausgetreteneSperrenMelden } = await import('./mitglieder/selbst.js');
      const r = await (await db()).withChange(aenderung(ctx, 'AUSTRITT_SPERRE'), (tx) => ausgetreteneSperrenMelden(tx));
      if (!r.gesperrt.length && !r.rolleEntzogen.length && !r.gruppen.length) return nichts(ctx, 'Kein Benutzer eines ausgetretenen Mitglieds mehr aktiv, kein ausgetretenes Mitglied mehr in einer Gruppe.');
      for (const u of r.gesperrt) ctx.log(`${u}: gesperrt`);
      for (const u of r.rolleEntzogen) ctx.log(`${u}: Rolle „Mitglied“ entzogen (bleibt wegen weiterer Rollen aktiv)`);
      // Kündigung beendet alle Gruppenzuordnungen – der Lauf fängt Altfälle und Importe ab
      for (const g of r.gruppen) ctx.log(`Mitglied ${g.adrnr}: ausgetreten, aus ${n(g.anzahl, 'Gruppe', 'Gruppen')} ausgetragen`);
      return `${n(r.gesperrt.length, 'Benutzer', 'Benutzer')} gesperrt, ${n(r.rolleEntzogen.length, 'Benutzer', 'Benutzern')} die Rolle „Mitglied“ entzogen, `
        + `${n(r.gruppen.length, 'ausgetretenes Mitglied', 'ausgetretene Mitglieder')} aus Gruppen ausgetragen.`;
    },
  },
  {
    id: 'tco.benutzer.rollenabgleich',
    text: 'Rollenabgleich der Vereinsbenutzer',
    beschreibung: 'Mitglieder erhalten die Rollen „Mitglied“ und „Hallennutzer“, Nichtmitglieder verlieren „Mitglied“; Mannschaftsführer laut Gruppenzuordnung erhalten „Mannschaftsführer“, alle anderen verlieren sie; Vorstandsämter und Gruppen mit eigenen Portalrollen erhalten die ihnen zugeordneten Rollen. Wie der Knopf „Rollen prüfen“ '
      + 'in der Benutzerverwaltung; ruht, wenn die Funktion „Rollenabgleich der Vereinsbenutzer“ abgeschaltet ist (auch von Hand).',
    bereich: 'Mitglieder → Zugänge',
    standardPlan: { art: 'intervall', minuten: 360 },
    recht: 'core.users:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, funktionAktiv(modulId('tco')) ? funktionAus(F_ROLLENABGLEICH, 'Rollenabgleich der Vereinsbenutzer') : `Das Vereinsmodul ist abgeschaltet ${SCHALTER}`);
      if (aus) return aus;
      const { rollenAbgleich, rollenText } = await import('./mitglieder/rollen.js');
      const l = await (await db()).withChange(aenderung(ctx, 'ROLLENABGLEICH'), (tx) => rollenAbgleich(tx, { ausfuehren: true }));
      if (!l.length) return nichts(ctx, rollenText(l, true));
      for (const x of l) {
        ctx.log(`${x.username}: ${[x.ergaenzt.length && `erhält ${x.ergaenzt.join(', ')}`, x.entzogen.length && `verliert ${x.entzogen.join(', ')}`].filter(Boolean).join('; ')}`);
      }
      return rollenText(l, true);
    },
  },
  {
    id: 'tco.mahnung.automatik',
    text: 'Automatischer Mahnlauf',
    beschreibung: 'Prüft jede Minute, ob der Mahnlauf laut den Einstellungen des Mahnwesens fällig ist (Automatik an, Wochentag, Uhrzeit, höchstens '
      + 'einmal je Tag), und startet ihn im eingestellten Modus. „Jetzt ausführen“ startet ihn ohne Blick auf Wochentag und Uhrzeit – nie, '
      + 'wenn die Automatik in den Einstellungen aus ist, und nicht ein zweites Mal am selben Tag.',
    bereich: 'Finanzen → Mahnwesen',
    standardPlan: { art: 'intervall', minuten: 1 },
    recht: 'tco.mahnung:execute',
    ausfuehren: async (ctx) => {
      const { automatikStarten } = await import('./mahnung/lauf.js');
      const e = await automatikStarten({ wer: { id: ctx.von.id, name: ctx.von.name }, manuell: ctx.manuell });
      // nach Plan ist „nicht fällig“ der Normalfall (jede Minute) – solche Läufe werden nicht aufbewahrt
      if (!e.lauf) return nichts(ctx, e.grund);
      const r = e.lauf;
      ctx.log(`Mahnlauf ${r.id} (${r.modus === 'SENDEN' ? 'senden' : 'nur Vorschlag'}): ${r.text}`);
      if (r.fehler) ctx.log(`${n(r.fehler, 'Schuldner', 'Schuldner')} mit Fehler beim Versand – siehe App „Mahnwesen“, Lauf ${r.id}`, 'warnung');
      return r.text;
    },
  },
  {
    id: 'tco.rundschreiben.wiederaufnahme',
    text: 'Rundschreiben: terminierten Versand auslösen, unterbrochenen fortsetzen',
    beschreibung: 'Löst Rundschreiben aus, deren Versandzeitpunkt erreicht ist (z. B. Einladung zur Generalversammlung, terminiert in den Vorstandssitzungen). '
      + 'Setzt außerdem den Versand von Rundschreiben fort, an denen seit 10 Minuten niemand mehr arbeitet (Neustart oder Absturz des Portals). '
      + 'Die beim Abbruch gerade bearbeitete E-Mail wird nicht erneut gesendet, sondern als Fehler gezeigt. Der Versand selbst läuft im Hintergrund weiter.',
    bereich: 'Mitglieder → Rundschreiben',
    standardPlan: { art: 'intervall', minuten: 5 },
    recht: 'tco.rundschreiben:execute',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Rundschreiben') ?? funktionAus('tco.rundschreiben.versand', 'Rundschreiben senden'));
      if (aus) return aus;
      const { geplanteAusloesen, versandWiederaufnehmen } = await import('./rundschreiben/versand.js');
      const log = protokoll(ctx);
      const geplant = await geplanteAusloesen(log);
      for (const f of geplant.fehler) ctx.log(f, 'warnung');
      const ids = await versandWiederaufnehmen(log, { ruheMinuten: 10 });
      log.ende();
      if (!ids.length && !geplant.ids.length && !geplant.fehler.length) return nichts(ctx, 'Kein terminierter oder unterbrochener Versand.');
      return [
        geplant.ids.length ? `Terminierter Versand ausgelöst: Rundschreiben ${geplant.ids.join(', ')}.` : '',
        geplant.fehler.length ? `${geplant.fehler.length} terminierter Versand nicht ausgelöst.` : '',
        ids.length ? `Versand fortgesetzt: Rundschreiben ${ids.join(', ')}.` : '',
      ].filter(Boolean).join(' ');
    },
  },
  {
    id: 'tco.veroeffentlichen.planen',
    text: 'Veröffentlichen: geplante Beiträge übertragen',
    beschreibung: 'Überträgt freigegebene Beiträge, deren geplanter Zeitpunkt erreicht ist, auf die Homepage (WordPress) und auf Facebook. '
      + 'Schlägt eine Übertragung fehl, steht der Fehler am Beitrag und im Arbeitsvorrat; „Erneut übertragen“ in der App holt sie nach.',
    bereich: 'Mitglieder → Veröffentlichen',
    standardPlan: { art: 'intervall', minuten: 5 },
    recht: 'tco.veroeffentlichen:freigeben',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Veröffentlichen'));
      if (aus) return aus;
      const { geplanteVeroeffentlichen } = await import('./veroeffentlichen/logik.js');
      const { DB } = await import('./verein.js');
      const r = await geplanteVeroeffentlichen(DB);
      if (!r.length) return nichts(ctx, 'Kein geplanter Beitrag fällig.');
      for (const b of r) for (const e of b.ergebnisse) ctx.log(`Beitrag ${b.id} „${b.titel}“: ${e.text}`, e.ok ? 'info' : 'warnung');
      const fehler = r.filter((b) => b.ergebnisse.some((e) => !e.ok)).length;
      return `${r.length} Beitrag/Beiträge übertragen${fehler ? `, davon ${fehler} mit Fehler` : ''}.`;
    },
  },
  {
    id: 'tco.veroeffentlichen.facebook',
    text: 'Veröffentlichen: Facebook-Zugang prüfen',
    beschreibung: 'Prüft täglich, ob der Seiten-Token der Facebook-Seite noch gilt (Administration → Schnittstellen → Facebook). '
      + 'Ist er abgelaufen oder entzogen, steht „Facebook-Zugang erneuern“ im Arbeitsvorrat, bis ein gültiger Token eingetragen ist. Der Lauf legt bei Facebook nichts an.',
    bereich: 'Mitglieder → Veröffentlichen',
    standardPlan: { art: 'taeglich', uhrzeit: '06:40', wochentage: [] },
    recht: 'tco.veroeffentlichen:freigeben',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Veröffentlichen'));
      if (aus) return aus;
      const { facebookPruefen } = await import('./veroeffentlichen/logik.js');
      const r = await facebookPruefen();
      if (!r.eingerichtet) return nichts(ctx, r.text);
      if (!r.ok) ctx.log(r.text, 'warnung');
      return r.ok ? r.text : `Facebook-Zugang nicht in Ordnung: ${r.text}`;
    },
  },
  {
    id: 'tco.bilder.verwendung',
    text: 'Verwendete Bilder in Immich kennzeichnen',
    beschreibung: 'Setzt in Immich das Schlagwort „Veröffentlicht“ mit dem Kanal (Homepage, Facebook, Instagram) an Fotos, die in einem veröffentlichten Beitrag stehen, und nimmt es wieder weg, wenn der Beitrag zurückgezogen ist.',
    bereich: 'Mitglieder → Veröffentlichen',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.veroeffentlichen:edit',
    ausfuehren: async (ctx) => {
      const { schlagwoerterAbgleichen } = await import('./veroeffentlichen/bild-verwendung.js');
      const r = await schlagwoerterAbgleichen();
      return r.geaendert ? r.text : nichts(ctx, r.text);
    },
  },
  {
    id: 'tco.vorstand.anlagen_ablage',
    text: 'Vorstands-Anlagen in Paperless ablegen',
    beschreibung: 'Gibt Anlagen der Vorstands-App (Sitzung, Tagesordnungspunkt, Thema, Aufgabe), die noch im Portal liegen, an Paperless und '
      + 'speichert nur die Verknüpfung (Issue 639). Neue Anlagen werden schon beim Hochladen abgelegt; der Lauf holt nach, was dabei nicht '
      + 'klappte (Abstand wachsend bis 24 Stunden), und zieht bestehende Anlagen um. Von Hand: alle offenen sofort, ohne Wartezeit.',
    bereich: 'Vorstand → Vorstandssitzungen',
    standardPlan: { art: 'intervall', minuten: 15 },
    recht: 'tco.vorstand:edit',
    ausfuehren: async (ctx) => {
      const { anlagenAblegen } = await import('./vorstand/anlagen-ablage.js');
      const r = await anlagenAblegen({ alle: ctx.manuell, log: ctx.log });
      if (!r.abgelegt && !r.fehler.length && !r.offen && !r.imPortal) return nichts(ctx, r.text);
      return r.text;
    },
  },
  {
    id: 'tco.jubilaeen.geburtstag',
    text: 'Geburtstagsglückwünsche per E-Mail und Push',
    beschreibung: 'Gratuliert allen Mitgliedern, die heute Geburtstag haben, per E-Mail (und Push aufs Handy) – wie „Allen heute gratulieren“ in Mitglieder → Geburtstage '
      + 'und Jubiläen: Text je Anlass aus Einstellungen → E-Mail-Texte, Unterschrift und Bild aus Einstellungen → TC Oberthal → Geburtstage und '
      + 'Jubiläen. Ohne eingetragene Unterschrift sendet der Job nichts. Wer schon einen Glückwunsch bekommen hat, keinen möchte oder keine '
      + 'E-Mail-Adresse (und kein Push) hat, wird übersprungen (steht im Protokoll); ein zweiter Lauf am selben Tag sendet also nichts doppelt. '
      + `Ging ein Glückwunsch der letzten ${GRUSS_NACHHOLEN_TAGE} Tage wegen einer Störung des Versands (Netz, Mailserver) nicht hinaus, holt der Job ihn nach.`
      + ' Wer einen Portalzugang mit eingeschalteten Push-Nachrichten hat, bekommt den Glückwunsch zusätzlich aufs Handy – '
      + 'ohne E-Mail-Adresse nur per Push (zählt als gratuliert).',
    bereich: 'Mitglieder → Geburtstage',
    standardPlan: { art: 'taeglich', uhrzeit: '09:00', wochentage: [] },
    standardEingeplant: false,
    recht: 'tco.jubilaeen:gratulieren',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Geburtstage und Jubiläen'));
      if (aus) return aus;
      const { DB, vereinLesen } = await import('./verein.js');
      const { jobCfgLesen } = await import('./jubilaeen/logik.js');
      const { grussHeute } = await import('./jubilaeen/gruss.js');
      const { heute } = await import('./format.js');
      const c = await jobCfgLesen(DB);
      const fehlt = geburtstagCfgFehler(c.job_absender);
      if (fehlt) { ctx.log(fehlt, 'warnung'); return fehlt; }
      const e = await grussHeute(DB, await vereinLesen(), { name: ctx.von.name, email: null, unterschrift: c.job_absender }, heute(), c.job_motiv, GRUSS_NACHHOLEN_TAGE);
      for (const x of e.gesendet) ctx.log(`${x}: Glückwunsch gesendet`);
      for (const x of e.nachgeholt) ctx.log(`${x}: Glückwunsch nachgeholt (Versand war gestört)`);
      for (const x of e.schon) ctx.log(`${x}: schon gratuliert`);
      for (const x of e.keinGruss) ctx.log(`${x}: möchte keinen Glückwunsch`);
      for (const x of e.perPush) ctx.log(`${x}: keine E-Mail-Adresse – per Push-Nachricht gratuliert`);
      for (const x of e.ohneMail) ctx.log(`${x}: keine E-Mail-Adresse – bitte persönlich gratulieren`, 'warnung');
      for (const x of e.fehler) ctx.log(x, 'fehler');
      if (!e.gesendet.length && !e.nachgeholt.length && !e.perPush.length && !e.ohneMail.length && !e.fehler.length) return nichts(ctx, e.schon.length || e.keinGruss.length ? e.text : 'Heute hat kein Mitglied Geburtstag.');
      return e.text;
    },
  },
  {
    id: 'tco.vorstand.erinnerung',
    text: 'Erinnerung an Aufgaben aus dem Themenparkplatz',
    beschreibung: 'Erinnert die Verantwortlichen offener Aufgaben per E-Mail, wenn der Termin in höchstens drei Tagen ist oder schon '
      + 'vorbei – je Schritt höchstens einmal in sieben Tagen. Bei überfälligen Schritten geht eine Kopie an den Betreuer aus dem Vorstand. '
      + 'Die E-Mail nennt den Weg über „Meine Aufgaben“ (mit Portalzugang) und immer auch den persönlichen Link. Externe bekommen nichts.',
    bereich: 'Vorstand → Vorstandssitzungen',
    standardPlan: { art: 'taeglich', uhrzeit: '17:10', wochentage: [] },
    recht: 'tco.vorstand:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Vorstandssitzungen'));
      if (aus) return aus;
      const { erinnerungenSenden } = await import('./vorstand/schritte-routes.js');
      const log = protokoll(ctx);
      const r = await erinnerungenSenden({ name: ctx.von.name, userId: ctx.von.id }, log);
      log.ende();
      if (!r.faellig) return nichts(ctx, 'Keine Aufgabe ist fällig.');
      for (const h of r.hinweise) ctx.log(h, 'warnung');
      return `${n(r.faellig, 'Aufgabe', 'Aufgaben')} fällig, ${n(r.gesendet, 'Erinnerung', 'Erinnerungen')} gesendet.`;
    },
  },
  {
    id: 'tco.checklisten.aufgaben',
    text: 'Aufgaben aus Checklisten anlegen',
    beschreibung: 'Legt aus offenen Checklistenpunkten automatisch Aufgaben an, sobald die Fälligkeit näher rückt als die an der Checkliste eingestellte '
      + 'Frist („Aufgaben … Tage vor Fälligkeit anlegen“). Für jährliche Checklisten entsteht vorher der Termin des Jahres. Die Aufgaben stehen unter '
      + 'Vorstandssitzungen → Aufgaben im Abschnitt „Aus Checklisten“ und bei den Verantwortlichen unter „Meine Aufgaben“; Mitglieder mit E-Mail-Adresse '
      + 'werden benachrichtigt. Je Punkt und Termin entsteht höchstens eine Aufgabe; Punkte, die länger als 30 Tage überfällig sind, bleiben ohne.',
    bereich: 'Vorstand → Checklisten',
    standardPlan: { art: 'taeglich', uhrzeit: '06:40', wochentage: [] },
    recht: 'tco.checklisten:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Checklisten') ?? appAus('Vorstandssitzungen'));
      if (aus) return aus;
      const { aufgabenLauf } = await import('./vorstand/checklisten-aufgaben.js');
      const { schrittMails } = await import('./vorstand/schritte-routes.js');
      const { heute } = await import('./format.js');
      const r = await aufgabenLauf({ name: ctx.von.name, userId: ctx.von.id }, heute(), ctx.log);
      if (!r.termine && !r.aufgaben && !r.hinweise.length) return nichts(ctx, 'Kein Checklistenpunkt ist fällig.');
      const log = protokoll(ctx);
      const m = r.ids.length ? await schrittMails(r.ids, 'ZUGEWIESEN', { name: ctx.von.name, userId: ctx.von.id }, log) : { gesendet: 0, hinweise: [] as string[] };
      log.ende();
      // Externe und Mitglieder ohne E-Mail-Adresse: nur Information, die Aufgabe steht trotzdem in der Übersicht
      for (const h of m.hinweise) ctx.log(h);
      return [r.termine ? `${n(r.termine, 'Jahrestermin', 'Jahrestermine')} angelegt.` : '', `${n(r.aufgaben, 'Aufgabe', 'Aufgaben')} angelegt, ${n(m.gesendet, 'Benachrichtigung', 'Benachrichtigungen')} gesendet.`,
        r.hinweise.length ? `${n(r.hinweise.length, 'Hinweis', 'Hinweise')} im Protokoll.` : ''].filter(Boolean).join(' ');
    },
  },
  {
    id: 'tco.handbuch.pruefung',
    text: 'Vereinshandbuch: Prüfaufgaben anlegen',
    beschreibung: 'Legt für jedes Kapitel des Vereinshandbuchs, dessen nächste Prüfung in höchstens 30 Tagen fällig ist, eine Aufgabe „Handbuchkapitel … prüfen“ an – '
      + 'bei der Person, die das verantwortliche Ressort gerade führt (sonst Ressort „Vorsitz“). Die Aufgabe steht unter „Meine Aufgaben“, Mitglieder mit '
      + 'E-Mail-Adresse werden benachrichtigt. „Als geprüft vermerken“ im Handbuch hakt sie ab. Kapitel im Entwurf (noch nie geprüft) bleiben ohne Aufgabe.',
    bereich: 'Allgemein → Vereinshandbuch',
    standardPlan: { art: 'taeglich', uhrzeit: '06:45', wochentage: [] },
    recht: 'tco.handbuch:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Vereinshandbuch') ?? appAus('Vorstandssitzungen'));
      if (aus) return aus;
      const { pruefAufgabenLauf } = await import('./handbuch/pruefung.js');
      const { schrittMails } = await import('./vorstand/schritte-routes.js');
      const { heute } = await import('./format.js');
      const r = await pruefAufgabenLauf({ name: ctx.von.name, userId: ctx.von.id }, heute(), ctx.log);
      if (!r.aufgaben && !r.hinweise.length) return nichts(ctx, 'Kein Kapitel ist zur Prüfung fällig.');
      const log = protokoll(ctx);
      const m = r.ids.length ? await schrittMails(r.ids, 'ZUGEWIESEN', { name: ctx.von.name, userId: ctx.von.id }, log) : { gesendet: 0, hinweise: [] as string[] };
      log.ende();
      for (const h of m.hinweise) ctx.log(h);
      return [`${n(r.aufgaben, 'Prüfaufgabe', 'Prüfaufgaben')} angelegt, ${n(m.gesendet, 'Benachrichtigung', 'Benachrichtigungen')} gesendet.`,
        r.hinweise.length ? `${n(r.hinweise.length, 'Hinweis', 'Hinweise')} im Protokoll.` : ''].filter(Boolean).join(' ');
    },
  },
  {
    id: 'tco.vorstand.umlauf',
    text: 'Umlaufbeschlüsse: Frist und Erinnerung',
    beschreibung: 'Schließt Umlaufbeschlüsse ab, deren Frist abgelaufen ist (Ergebnis nach der Regel des Umlaufs, Ergebnis-Mail, Stimmliste nach '
      + 'Paperless, Übertrag in die nächste geplante Vorstandssitzung), und erinnert am letzten Tag der Frist alle, die noch nicht abgestimmt haben '
      + '(je Umlauf einmal). Entschiedene Umläufe (alle haben abgestimmt oder „In Sitzung besprechen“) schließt schon die Stimme selbst ab.',
    bereich: 'Vorstand → Vorstandssitzungen',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.vorstand:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Vorstandssitzungen'));
      if (aus) return aus;
      const { umlaufLauf } = await import('./vorstand/umlauf-versand.js');
      const log = protokoll(ctx);
      const r = await umlaufLauf({ name: ctx.von.name, userId: ctx.von.id }, log);
      log.ende();
      for (const h of r.hinweise) ctx.log(h, 'warnung');
      if (!r.abgeschlossen && !r.erinnert) return nichts(ctx, 'Kein Umlauf ist abgelaufen, keine Erinnerung fällig.');
      return `${n(r.abgeschlossen, 'Umlauf', 'Umläufe')} abgeschlossen, ${n(r.erinnert, 'Erinnerung', 'Erinnerungen')} gesendet.`;
    },
  },
  {
    id: 'tco.vorstand.sitzung',
    text: 'Vorstandssitzung: Erinnerung zwei Tage vorher',
    beschreibung: 'Zwei Tage vor jeder geplanten Vorstandssitzung (nicht Generalversammlung, nicht bei abgesagtem Termin) bekommt jedes Vorstandsmitglied '
      + 'Push und E-Mail: Bitte, die Protokolle früherer Sitzungen im Entwurf zu unterschreiben (nur, wo die eigene Signatur zur aktuellen Fassung fehlt), '
      + 'und seine Themen für die Sitzung im Themenparkplatz einzutragen – mit Links zur Sitzung, zum Signieren und zum neuen Thema sowie der bisherigen '
      + 'Tagesordnung. Je Person und Termin einmal; ein ausgefallener Lauf wird bis zum Vortag nachgeholt. Text: Einstellungen → E-Mail-Texte.',
    bereich: 'Vorstand → Vorstandssitzungen',
    standardPlan: { art: 'taeglich', uhrzeit: '08:00', wochentage: [] },
    recht: 'tco.vorstand:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Vorstandssitzungen'));
      if (aus) return aus;
      const [{ sitzungErinnerungLauf }, { heute }] = await Promise.all([import('./vorstand/sitzung-erinnerung.js'), import('./format.js')]);
      const log = protokoll(ctx);
      const r = await sitzungErinnerungLauf(ctx.von.name, log, heute());
      log.ende();
      for (const h of r.hinweise) ctx.log(h, 'warnung');
      if (!r.sitzungen) return nichts(ctx, 'Keine Vorstandssitzung in den nächsten zwei Tagen, die noch nicht erinnert ist.');
      return `${n(r.sitzungen, 'Sitzung', 'Sitzungen')}: ${n(r.personen, 'Vorstandsmitglied', 'Vorstandsmitglieder')} erinnert (${n(r.mails, 'E-Mail', 'E-Mails')}, ${n(r.pushs, 'Push', 'Pushs')}).`;
    },
  },
  {
    id: 'tco.umfragen.lauf',
    text: 'Umfragen: Einladung, Erinnerung, Ende',
    beschreibung: 'Holt Einladungen zu Umfragen nach, die beim Start nicht hinausgingen (z. B. Neustart, Störung des Mailversands – höchstens dreimal je Person), '
      + 'erinnert drei Tage vor Fristende alle Eingeladenen ohne Antwort (je Umfrage einmal, wenn eingeschaltet) und beendet Umfragen nach ihrer Frist.',
    bereich: 'Mitglieder → Umfragen',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.umfragen:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Umfragen'));
      if (aus) return aus;
      const { umfragenLauf } = await import('./umfragen/versand.js');
      const log = protokoll(ctx);
      const r = await umfragenLauf(ctx.von.name, log);
      log.ende();
      for (const h of r.hinweise) ctx.log(h, 'warnung');
      if (!r.eingeladen && !r.erinnert && !r.beendet && !r.hinweise.length) return nichts(ctx, 'Nichts zu tun: keine offenen Einladungen, keine Erinnerung fällig, keine Umfrage abgelaufen.');
      return `${n(r.eingeladen, 'Einladung', 'Einladungen')} und ${n(r.erinnert, 'Erinnerung', 'Erinnerungen')} gesendet, ${n(r.beendet, 'Umfrage', 'Umfragen')} beendet.`;
    },
  },
  {
    id: 'tco.einarbeitung.erinnerung',
    text: 'Startplan: automatisch abhaken und erinnern',
    beschreibung: 'Hakt in den Startplänen der Neumitglieder erfüllte Schritte ab (Portalzugang, Spielerprofil, erste Platzbuchung, '
      + 'Teilnahme an einer Veranstaltung) und erinnert nach den eingestellten Tagen (Standard 14 und 42 Tage nach dem Start) freundlich an offene '
      + 'Schritte – per E-Mail und Push an das Mitglied, bei Jugendlichen auch an die Eltern. Je Plan und Stufe höchstens eine Erinnerung.',
    bereich: 'Mitglieder → Ankommen im Verein',
    standardPlan: { art: 'taeglich', uhrzeit: '17:30', wochentage: [] },
    recht: 'tco.einarbeitung:edit',
    ausfuehren: async (ctx) => {
      const { erinnerungLauf } = await import('./einarbeitung/versand.js');
      const log = protokoll(ctx);
      const r = await erinnerungLauf(ctx.von.name, log);
      log.ende();
      for (const h of r.hinweise) ctx.log(h, 'warnung');
      if (!r.gesendet && !r.abgehakt && !r.hinweise.length) return nichts(ctx, 'Nichts zu tun: kein Schritt erfüllt, keine Erinnerung fällig.');
      return `${n(r.abgehakt, 'Schritt', 'Schritte')} automatisch abgehakt, ${n(r.gesendet, 'Erinnerung', 'Erinnerungen')} gesendet.`;
    },
  },
  // ---------------------------------------------------------------- Stapelfunktionen, bisher nur per Knopf (Vorgabe: nicht eingeplant)
  {
    id: 'tco.jt.ferien',
    text: 'Schulferien und Feiertage laden',
    beschreibung: 'Lädt die Schulferien und Feiertage des Saarlands für das laufende und das nächste Jahr über n8n (Schnittstelle „Schulferien“) '
      + 'und ersetzt die gespeicherten Tage je Jahr – wie „Ferien synchronisieren“ in der Abrechnung Jugendtraining.',
    bereich: 'Jugend → Abrechnung Jugendtraining',
    standardPlan: { art: 'taeglich', uhrzeit: '05:10', wochentage: [1] },
    standardEingeplant: false,
    recht: 'tco.jt:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Abrechnung Jugendtraining'));
      if (aus) return aus;
      const { vereinLesen } = await import('./verein.js');
      const { ferienSynchronisieren } = await import('./jt/logik.js');
      const { heute } = await import('./format.js');
      const { withChange } = await db();
      const jahr = Number(heute().slice(0, 4));
      const ergebnis: string[] = [];
      for (const j of [jahr, jahr + 1]) {
        if (ctx.signal.aborted) break;
        try {
          const r = await withChange(aenderung(ctx, 'FERIEN_SYNC', String(j)), async (tx) => ferienSynchronisieren(tx, await vereinLesen(tx), j, ctx.von.name));
          ctx.log(`${j}: ${r.ferien} Ferientage, ${r.feiertage} Feiertage`);
          ergebnis.push(`${j}: ${r.ferien} Ferientage, ${r.feiertage} Feiertage`);
        } catch (e) {
          // das laufende Jahr muss klappen; für das nächste liefert die Quelle oft noch nichts
          if (j === jahr) throw e;
          ctx.log(`${j}: nicht geladen – ${(e as Error).message}`, /keine Ferientage/.test((e as Error).message) ? 'info' : 'warnung');
        }
      }
      return ergebnis.join(' · ');
    },
  },
  {
    id: 'tco.halle.ep3import',
    text: 'EP3-Import über n8n',
    beschreibung: 'Holt Kunden, Texte, Buchungen und Events aus EP3 über n8n (Standardzeitraum des Workflows) und übernimmt sie in die '
      + 'Rechnungen verwalten – wie „Import über n8n“ dort. Ruht, wenn die Funktion „EP3-Import“ abgeschaltet ist.',
    bereich: 'Finanzen → Rechnungen verwalten',
    standardPlan: { art: 'taeglich', uhrzeit: '05:40', wochentage: [] },
    standardEingeplant: false,
    recht: 'tco.halle:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Rechnungen verwalten') ?? funktionAus(F_EP3_IMPORT, 'EP3-Import'));
      if (aus) return aus;
      const { vereinLesen } = await import('./verein.js');
      const { ep3Importieren, ep3UeberN8n, zeitraumDerBuchungen } = await import('./halle/ep3.js');
      const { dat } = await import('./format.js');
      const { withChange } = await db();
      const j = await ep3UeberN8n(await vereinLesen(), ctx.von.name, null);
      let ok = 0, fehler = 0;
      for (const [datei, inhalt] of [['Kunden', j.kunden_csv], ['Texte', j.texte_csv], ['Buchungen', j.bookings_csv], ['Events', j.events_csv]] as const) {
        if (!inhalt) continue;
        if (ctx.signal.aborted) { ctx.log(`Abgebrochen vor „${datei}“.`, 'warnung'); break; }
        try {
          const r = await withChange(aenderung(ctx, 'EP3_IMPORT', `n8n ${datei}`), (tx) => ep3Importieren(tx, inhalt));
          ctx.log(`${datei}: ${r.text}`, r.ok ? 'info' : 'warnung');
          if (r.personenNeu?.length) ctx.log(`${datei}: neue Personen ${r.personenNeu.join(', ')}`);
          if (r.ok) ok++; else fehler++;
        } catch (e) {
          ctx.log(`${datei}: ${(e as Error).message}`, 'warnung');
          fehler++;
        }
      }
      const zr = zeitraumDerBuchungen(j.bookings_csv);
      ctx.log(zr ? `Buchungen vom ${dat(zr.von)} bis ${dat(zr.bis)} geliefert` : 'keine Buchungen geliefert');
      return `${n(ok, 'Datei', 'Dateien')} übernommen${fehler ? `, ${fehler} mit Fehler` : ''}${zr ? ` (Buchungen ${dat(zr.von)}–${dat(zr.bis)})` : ''}.`;
    },
  },
  {
    id: 'tco.halle.preisteile',
    text: 'Hallenstunden je Preisklasse aktualisieren',
    beschreibung: 'Zerlegt alle Hallenbuchungen (Einzel und Abo) in ihre Preisklassen – mit derselben Preislogik wie die Hallenrechnung – '
      + 'und ergänzt Rechnung und Mitglied abgerechneter Buchungen. Datenquelle „Hallenstunden je Preisklasse“ der Auswertungen (#656). '
      + 'Ändert keine Buchungen und keine Rechnungen.',
    bereich: 'Finanzen → Rechnungen verwalten',
    standardPlan: { art: 'taeglich', uhrzeit: '04:30', wochentage: [] },
    recht: 'tco.halle:edit',
    ausfuehren: async (ctx) => {
      const { preisteileAufbauen } = await import('./halle/preisteile.js');
      const { sql } = await db();
      const r = await sql.begin((tx) => preisteileAufbauen(tx as never));
      if (r.ohnePreis) ctx.log(`${n(r.ohnePreis, 'Buchung', 'Buchungen')} ohne gültigen Hallenpreis übersprungen`, 'warnung');
      return `${n(r.buchungen, 'Buchung', 'Buchungen')} in ${n(r.teile, 'Preisteil', 'Preisteile')} zerlegt.`;
    },
  },
  {
    id: 'tco.halle.autozuordnung',
    text: 'Hallenbuchungen automatisch zuordnen',
    beschreibung: 'Ordnet alle erlaubten offenen Hallenbuchungen den Rechnungen zu – wie „Automatisch zuordnen“ in der App „Rechnungen verwalten“ mit der '
      + 'Vorauswahl dort: nur bereits gespielte Termine ohne Preisfehler, Ziel ist die offene Rechnung „In Bearbeitung“ des Kunden, sonst eine '
      + 'neue Rechnung. Ruht, wenn die Funktion „Automatisch zuordnen“ abgeschaltet ist.',
    bereich: 'Finanzen → Rechnungen verwalten',
    standardPlan: { art: 'taeglich', uhrzeit: '06:05', wochentage: [] },
    standardEingeplant: false,
    recht: 'tco.halle:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Rechnungen verwalten') ?? funktionAus(F_HALLE_AUTO, 'Automatisch zuordnen'));
      if (aus) return aus;
      const { DB, vereinLesen } = await import('./verein.js');
      const { autoVorschau, autoBuchen } = await import('./halle/daten.js');
      const { autoMitZahler, zahlerRechnungJeLauf } = await import('./halle/zusammenfassen.js');
      const { withChange } = await db();
      const v = await vereinLesen();
      // Hauptzahler (abweichender Zahler laut Mitgliederstamm): wie im Dialog auf dessen Rechnung
      const vorschau = await autoMitZahler(DB, await autoVorschau(DB, v));
      const zahler = new Map(vorschau.filter((k) => k.zahler).map((k) => [k.kunde, k.zahler as string]));
      const liste = autoErlaubt(vorschau);
      if (!liste.length) return nichts(ctx, 'Keine offene Hallenbuchung, die sich jetzt zuordnen lässt.');
      if (ctx.signal.aborted) { ctx.log('Abgebrochen vor dem Zuordnen.', 'warnung'); return 'Abgebrochen.'; }
      const r = await withChange(aenderung(ctx, 'AUTO_ZUORDNUNG', 'Job'), (tx) => autoBuchen(tx, v, liste, zahlerRechnungJeLauf()));
      for (const k of liste) ctx.log(`${k.kunde}: ${n(k.buchungen.length, 'Buchung', 'Buchungen')} → ${k.ziel === 'NEU' ? 'neue Rechnung' : k.ziel === 'ZAHLER' ? `neue Rechnung an ${zahler.get(k.kunde)} (Hauptzahler)` : k.ziel}`);
      ctx.log(r.text, /übersprungen|Gesperrte/.test(r.text) ? 'warnung' : 'info');
      return r.text;
    },
  },
  {
    id: 'tco.halle.sammelversand',
    text: 'Hallenrechnungen: Sammelversand per E-Mail',
    beschreibung: 'Versendet die Hallenrechnungen „In Bearbeitung“ per E-Mail – wie der Dialog „Sammelversand“ der App „Rechnungen verwalten“: je Empfänger eine '
      + 'E-Mail mit allen seinen Rechnungen, Neudruck nach Paperless, Status „Versendet“. Ein Empfänger ist erst an der Reihe, wenn die Summe seiner '
      + 'offenen Rechnungen den Mindestbetrag erreicht oder die älteste Rechnung die Altersgrenze überschreitet; gesperrte Kunden bleiben aus. '
      + 'Mindestbetrag, Altersgrenze, Sperren, Probelauf („nur prüfen“), Absender und Text stehen unter '
      + 'Einstellungen → TC Oberthal → Tennishalle → Rechnungsversand.',
    bereich: 'Finanzen → Rechnungen verwalten',
    standardPlan: { art: 'taeglich', uhrzeit: '09:00', wochentage: [1] },
    standardEingeplant: false,
    recht: 'tco.halle:versand',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Rechnungen verwalten') ?? funktionAus('tco.halle.sammelversand', 'Sammelversand'));
      if (aus) return aus;
      const { DB, vereinLesen } = await import('./verein.js');
      const { versandVorschlag, sammelversand } = await import('./halle/sammelversand.js');
      const { versandAuswahl } = await import('./halle/versandauswahl.js');
      const { eur } = await import('./format.js');
      const { withChange } = await db();
      const v = await vereinLesen();
      const grenze = v.halle_versand_mindestbetrag;
      const { heute, dat } = await import('./format.js');
      const wochen = v.halle_versand_wochen;
      const { faellig, wartend, ausgenommen } = versandAuswahl(await versandVorschlag(DB), { mindestbetrag: grenze, wochen, heute: heute() });
      const summe = (l: { summe: number }[]) => eur(l.reduce((s, g) => s + g.summe, 0));
      const rest = [
        wartend.length ? `${n(wartend.length, 'Empfänger wartet', 'Empfänger warten')} unter dem Mindestbetrag von ${eur(grenze)} (zusammen ${summe(wartend)})` : '',
        ausgenommen.length ? `${n(ausgenommen.length, 'Empfänger ist', 'Empfänger sind')} vom automatischen Versand ausgenommen (zusammen ${summe(ausgenommen)})` : '',
      ].filter(Boolean).join(' · ');
      const ausnahmen = () => { for (const g of ausgenommen) ctx.log(`${g.name}: gesperrt für den automatischen Versand – ${n(g.versendbar.length + g.gesperrt.length, 'Rechnung', 'Rechnungen')}, ${eur(g.summe)} bleiben liegen`); };
      if (!faellig.length) {
        ausnahmen();
        return nichts(ctx, rest ? `Nichts zu versenden: ${rest}.` : 'Keine Hallenrechnung „In Bearbeitung“ – nichts zu versenden.');
      }
      const WO = 'Einstellungen → TC Oberthal → Tennishalle → Rechnungsversand';
      const pruefen = v.halle_versand_pruefen;
      const absender = v.mail_absender.find((a) => a.email.toLowerCase() === v.halle_versand_absender.trim().toLowerCase());
      if (!absender) {
        const grund = v.halle_versand_absender
          ? `Der gewählte Absender ${v.halle_versand_absender} ist in der Anbindung „E-Mail-Versand“ nicht mehr gepflegt`
          : 'Es ist kein Absender gewählt';
        ctx.log(`${grund} (${WO}) – ${pruefen ? 'ohne Absender würde nichts versendet' : 'nichts versendet'}.`, 'warnung');
        if (!pruefen) return `Nichts versendet: kein Absender. ${n(faellig.length, 'Empfänger', 'Empfänger')} ab ${eur(grenze)} warten.`;
      }
      if (pruefen) ctx.log(`Probelauf („Nur prüfen, nichts versenden“ ist eingeschaltet, ${WO}): Es wird nichts gedruckt und nichts versendet.`);
      const z = { empfaenger: 0, rechnungen: 0, fehler: 0 };
      for (const g of faellig) {
        if (ctx.signal.aborted) { ctx.log('Abgebrochen – die übrigen Empfänger bleiben für den nächsten Lauf liegen.', 'warnung'); break; }
        // ab der Grenze fällt auf, was sich nicht versenden lässt – darunter wäre es bei jedem Lauf dieselbe Warnung
        for (const r of g.gesperrt) ctx.log(`${g.name} (${r.rgnr}, ${eur(r.betrag)}): ${r.hinweis} – nicht versendet`, 'warnung');
        if (!g.versendbar.length) continue;
        const rgnrs = g.versendbar.map((r) => r.rgnr);
        const alter = g.grund === 'ALTER' ? ` – unter dem Mindestbetrag, älteste Rechnung vom ${dat(g.aelteste!)} (Altersgrenze ${n(wochen, 'Woche', 'Wochen')})` : '';
        if (pruefen) {
          ctx.log(`Probelauf: ${g.name} <${g.email}> bekäme ${n(rgnrs.length, 'Rechnung', 'Rechnungen')} (${rgnrs.join(', ')}), Summe ${eur(g.summe)}${alter}`);
          z.empfaenger++; z.rechnungen += rgnrs.length;
          continue;
        }
        const zeilen = await sammelversand(DB, v, (fn) => withChange(aenderung(ctx, 'SAMMELVERSAND', 'Job'), fn), { rgnrs, benutzer: ctx.von.name, absender });
        for (const x of zeilen) {
          ctx.log(`${x.quelle}: ${x.text}${x.ok ? alter : ''}`, x.ok ? 'info' : 'warnung');
          if (x.ok) { z.empfaenger++; z.rechnungen += x.rgnrs.length; } else z.fehler++;
        }
      }
      ausnahmen();
      if (rest) ctx.log(`${rest}.`);
      return `${pruefen ? 'Probelauf: ' : ''}${n(z.rechnungen, 'Rechnung', 'Rechnungen')} an ${n(z.empfaenger, 'Empfänger', 'Empfänger')} `
        + `${pruefen ? 'wären zu versenden' : 'versendet'}${z.fehler ? `, ${n(z.fehler, 'Fehler', 'Fehler')}` : ''}${rest ? ` · ${rest}` : ''}`;
    },
  },
  {
    id: 'tco.clubhaus.belege',
    text: 'Getränkerechnungen aus neuen Belegen anlegen',
    beschreibung: 'Legt für jeden Getränkebeleg in Paperless mit gefülltem Feld „JSON“, der noch keiner Rechnung zugeordnet ist, die '
      + 'Getränkerechnung an und ordnet den Beleg zu – wie „Aus Belegen anlegen“ in der Clubhausabrechnung. Die Rechnungen stehen als '
      + '„zu prüfen“ im Arbeitsvorrat (Clubhaus), bis sie jemand im Dialog sichert. Im ersten Quartal auch für das Vorjahr.',
    bereich: 'Clubhaus → Clubhausabrechnung',
    standardPlan: { art: 'taeglich', uhrzeit: '06:20', wochentage: [] },
    standardEingeplant: false,
    recht: 'tco.clubhaus:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Clubhausabrechnung'));
      if (aus) return aus;
      const { vereinLesen, plAktiv } = await import('./verein.js');
      const { ausBelegenAnlegen } = await import('./clubhaus/routes.js');
      const { withChange } = await db();
      const { heute } = await import('./format.js');
      const v = await vereinLesen();
      if (!plAktiv(v)) return nichts(ctx, 'Paperless ist nicht eingerichtet – nichts zu tun.');
      const neu: string[] = [];
      for (const jahr of belegJahre(heute())) {
        if (ctx.signal.aborted) { ctx.log('Abgebrochen.', 'warnung'); break; }
        const r = await ausBelegenAnlegen(v, jahr, (fn) => withChange(aenderung(ctx, 'GETRAENKERECHNUNG', 'Job'), fn));
        neu.push(...r.angelegt);
        for (const rg of r.angelegt) ctx.log(`${jahr}: Rechnung ${rg} angelegt – zu prüfen`);
        for (const a of r.ausgelassen) ctx.log(`${jahr}: nicht angelegt – ${a}`, 'warnung');
      }
      if (!neu.length) return nichts(ctx, 'Keine neuen Getränkebelege mit Positionen gefunden.');
      return `${n(neu.length, 'Rechnung', 'Rechnungen')} aus Belegen angelegt (${neu.join(', ')}) – bitte prüfen und sichern.`;
    },
  },
  {
    id: 'tco.eingang.mailabruf',
    text: 'Posteingang abrufen',
    beschreibung: 'Wendet das Regelwerk erneut auf alle offenen Vorgänge des Dokumenteneingangs an und stößt n8n an, alle E-Mails des Posteingangs '
      + 'erneut zu liefern – wie „Posteingang abrufen“ im Dokumenteneingang. Den regelmäßigen Abruf macht sonst n8n selbst.',
    bereich: 'Dokumente → Dokumenteneingang',
    standardPlan: { art: 'taeglich', uhrzeit: '06:15', wochentage: [] },
    standardEingeplant: false,
    recht: 'tco.eingang:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Dokumenteneingang'));
      if (aus) return aus;
      const { offeneNeuBewerten } = await import('./eingang/verarbeitung.js');
      const { eingerichtet, verbindungLesen } = await import('../../../server/src/lib/verbindungen.js');
      const { V_MAILABRUF, mailabrufAnstossen } = await import('./verbindung.js');
      const { tcoSchnittstelle } = await import('./hinweise.js');
      const b = await offeneNeuBewerten(ctx.von.name);
      const bewertet = b.vorgaenge
        ? `${n(b.dokumente, 'offenes Dokument', 'offene Dokumente')} in ${n(b.vorgaenge, 'Vorgang', 'Vorgängen')} neu bewertet.`
        : 'Keine offenen Dokumente in der Prüfliste.';
      ctx.log(bewertet);
      const v = await verbindungLesen(V_MAILABRUF);
      if (!eingerichtet(v)) {
        const t = 'Kein Abruf aus dem Postfach: Die Anbindung „Maileingang jetzt abrufen (n8n)“ ist nicht eingerichtet (Administration → Schnittstellen).';
        ctx.log(t, 'warnung');
        return `${bewertet} ${t}`;
      }
      // überwacht (#232, V1): Scheitert der Anstoß, steht die Störung im Arbeitsvorrat, bis der nächste klappt
      const text = await tcoSchnittstelle(V_MAILABRUF, 'Maileingang jetzt abrufen (n8n)', () => mailabrufAnstossen(v, `Portal (Job, ${ctx.von.name})`));
      ctx.log(text);
      return `${bewertet} ${text}`;
    },
  },

  // ---------------------------------------------------------------- Medenspiele aus nuLiga
  {
    id: 'tco.kalender.nuliga',
    text: 'Medenspiele aus nuLiga übernehmen',
    beschreibung: 'Liest die Spiele aller Mannschaften (Sommer und Winter, ganzes Jahr) von der öffentlichen nuLiga-Seite „Begegnungen“ (stb.liga.nu, ohne Anmeldung) '
      + 'aller unter Vereinskalender → „nuLiga-Vereine“ eingetragenen Vereine (TC Oberthal und z. B. die SG Altenkessel/Oberthal), '
      + 'trägt sie in den Vereinskalender ein (Art „Mannschaft / Spieltag“, mit Platzzuordnung) und sperrt die Freiplätze als '
      + '„Medenspiel <Altersklasse>“ – nur vom 1. Mai bis 30. September und nur die Freiplätze 1–5, nie die Halle: '
      + '4er-Mannschaft 2 Plätze für 5 Stunden, 6er-Mannschaft 3 Plätze für 6 Stunden. Verlegungen werden nachgeführt, Buchungen nie storniert (Konflikte im Protokoll). '
      + 'Für die App Spielberichte: Spieltag je Begegnung und die Spieler aller beteiligten Vereine (auch der Gäste) aus der nuLiga-Vereinsmeldeliste der Konkurrenz (alle Spieler, Mannschaft aus den Mannschaftsportraits) in die Meldelisten. '
      + 'Auswärtsspiele: Den Spielbericht (Aufstellung und Sätze) trägt der Gastgeber in nuLiga ein – er wird schreibgeschützt übernommen (für Anzeige und Abrechnung), Korrekturen zwei Wochen lang nachgezogen.',
    bereich: 'Allgemein → Vereinskalender',
    standardPlan: { art: 'taeglich', uhrzeit: '04:20', wochentage: [] },
    recht: 'tco.kalender:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Vereinskalender'));
      if (aus) return aus;
      const { nuligaLauf } = await import('./kalender/nuliga-abgleich.js');
      const { nuligaVereine } = await import('./kalender/nuliga-spielplan.js');
      const { heute } = await import('./format.js');
      const { withChange, sql } = await db();
      const [v] = await sql`select nuliga_vereine from tco.verein where id = 1`;
      const text = await nuligaLauf(heute(), ctx.von.name, (fn) => withChange(aenderung(ctx, 'KAL_EVENT', 'nuLiga-Medenspiele'), fn), (t, stufe) => ctx.log(t, stufe ?? 'info'),
        nuligaVereine(v?.nuliga_vereine as string | null), sql as never);
      // Spieltage, die schon in Rechnungen übernommen sind, als abgerechnet vermerken (Spielbericht, Rechnungen verwalten)
      try {
        const { abgerechneteErkennen } = await import('./halle/winterkontrolle.js');
        const n = await abgerechneteErkennen(sql as never);
        if (n) ctx.log(`${n} Spieltag(e) als abgerechnet vermerkt (Rechnung vorhanden)`);
      } catch (e) { ctx.log(`Abgerechnete Spieltage nicht geprüft: ${(e as Error).message}`, 'warnung'); }
      return text;
    },
  },
  {
    id: 'tco.sport.doppelcheck',
    text: 'Doppel-Check: Doppel der Gegner aus nuLiga laden',
    beschreibung: 'Liest für die Gegner unserer Aktiven und Senioren die Spielberichte ihrer Konkurrenz von stb.liga.nu (öffentlich, ohne Anmeldung) und speichert die Doppel '
      + 'für die App „Doppel-Check“. Nächster Gegner zuerst, höchstens 600 Seiten je Lauf, der nächste Lauf macht weiter. Spielzeiten, die nuLiga nur nach Anmeldung zeigt, werden ausgelassen. Nicht eingeplant: Die Mannschaftsführer laden bei Bedarf in der App.',
    bereich: 'Sport → Doppel-Check',
    standardPlan: { art: 'taeglich', uhrzeit: '05:10', wochentage: [] },
    standardEingeplant: false,   // Vorgabe Torsten 25.12.2026: geladen wird bei Bedarf in der App
    recht: 'tco.doppelcheck:alle',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Doppel-Check'));
      if (aus) return aus;
      const { abrufText, dcAbrufen } = await import('./doppel/daten.js');
      const { heute } = await import('./format.js');
      const { DB } = await import('./verein.js');
      return abrufText(await dcAbrufen(DB, heute(), { log: (t, stufe) => ctx.log(t, stufe ?? 'info'), signal: ctx.signal }));
    },
  },
  {
    id: 'tco.kalender.fahrgemeinschaft',
    text: 'Fahrgemeinschaften: Hinweise vor Auswärtsspielen',
    beschreibung: 'Schickt Zugesagten, die bei einer Fahrgemeinschaft noch keine Mitfahrt haben, einmal einen Push-Hinweis (wenn noch Plätze frei sind), '
      + 'und Fahrern und Mitfahrern vor der Abfahrt den Treffpunkt. Wann, steht im Vereinskalender unter „Fahrgemeinschaften“.',
    bereich: 'Allgemein → Vereinskalender',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.kalender:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Vereinskalender'));
      if (aus) return aus;
      const { fahrtHinweiseLauf } = await import('./kalender/fahrt.js');
      const { PUSH, pushAnMitglieder } = await import('./push.js');
      const { withChange, sql } = await db();
      const r = await withChange(aenderung(ctx, 'KAL_FAHRT'), (tx) => fahrtHinweiseLauf(tx));
      if (!r.length) return nichts(ctx, 'Nichts fällig.');
      for (const h of r) pushAnMitglieder(sql as never, [h.adrnr], PUSH.fahrt, { titel: h.titel, text: h.text, pfad: `/tco/kalender?veranstaltung=${h.event_id}` });
      return `${n(r.length, 'Hinweis', 'Hinweise')} gesendet.`;
    },
  },
  {
    id: 'tco.rueckmeldungen.erinnerung',
    text: 'Rückmeldungen: automatisch erinnern',
    beschreibung: 'Erinnert vor Terminen des Vereinskalenders alle, die sich noch nicht zurückgemeldet haben (Push und – wenn eingerichtet – E-Mail), '
      + 'jeden Termin einmal. Ob und wie viele Tage vorher, steht in der App „Rückmeldungen“ unter „Automatische Erinnerung“ (Standard: aus).',
    bereich: 'Sport → Rückmeldungen',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.rueckmeldungen:mannschaften',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Rückmeldungen'));
      if (aus) return aus;
      const { rmErinnerungLauf } = await import('./rueckmeldungen/daten.js');
      const { PUSH, pushAnMitglieder } = await import('./push.js');
      const { terminText } = await import('./kalender/einladung.js');
      const { DB, vereinLesen } = await import('./verein.js');
      const r = await rmErinnerungLauf(DB, await vereinLesen());
      if (!r.length) return nichts(ctx, 'Nichts fällig (oder automatische Erinnerung aus).');
      for (const x of r) {
        ctx.log(x.text);
        const [e] = await DB`select beginn, ende, ganztags from tco.kal_events where id = ${x.event_id}`;
        pushAnMitglieder(DB, x.adrnrs, PUSH.erinnerung, {
          titel: `Bitte zurückmelden: ${x.titel}`, text: `${e ? terminText({ beginn: new Date(e.beginn).toISOString(), ende: e.ende ? new Date(e.ende).toISOString() : null, ganztags: !!e.ganztags }) : ''} – kommst du?`,
          pfad: `/tco/kalender?veranstaltung=${x.event_id}`,
        });
      }
      return `${n(r.length, 'Termin', 'Termine')} erinnert.`;
    },
  },
  {
    id: 'tco.verleih.lauf',
    text: 'Verleih: verfallene Reservierungen, überfällige Rückgaben',
    beschreibung: 'Lässt Reservierungen des Verleihs verfallen, die bis zum Ende nicht abgeholt wurden, und erinnert bei ausgeliehenen Gegenständen nach dem Ende '
      + 'der Reservierung höchstens einmal am Tag per Push das Mitglied und alle, die das Inventar pflegen (überfällige Rückgaben stehen auch im Arbeitsvorrat).',
    bereich: 'Instandhaltung → Inventar',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.inventar:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Ausleihe'));
      if (aus) return aus;
      const { lauf } = await import('./verleih/logik.js');
      const { pushAnBenutzer, pushAnRecht } = await import('../../../server/src/lib/push.js');
      const { PUSH } = await import('./push.js');
      const r = await (await db()).withChange(aenderung(ctx, 'VERLEIH_LAUF'), (tx) => lauf(tx));
      if (!r.verfallen && !r.erinnern.length) return nichts(ctx, 'Nichts fällig.');
      for (const e of r.erinnern) {
        ctx.log(`${e.nummer}: Rückgabe überfällig – Erinnerung`);
        if (e.benutzer) await pushAnBenutzer([e.benutzer], PUSH.verleih, { titel: 'Bitte zurückgeben', text: e.text, pfad: '/tco/ausleihe' }).catch(() => 0);
      }
      if (r.erinnern.length) {
        await pushAnRecht('tco.inventar:edit', PUSH.verleihVerwalter, { titel: `Verleih: ${n(r.erinnern.length, 'Rückgabe', 'Rückgaben')} überfällig`,
          text: r.erinnern.map((e) => e.nummer).join(', '), pfad: '/tco/ausleihe?verwaltung=1' }).catch(() => 0);
      }
      return `${n(r.verfallen, 'Reservierung', 'Reservierungen')} verfallen, ${n(r.erinnern.length, 'Erinnerung', 'Erinnerungen')}.`;
    },
  },
  {
    id: 'tco.fundsachen.lauf',
    text: 'Fundsachen: Frist und Fotos',
    beschreibung: 'Meldet Funde, deren Aufbewahrungsfrist abgelaufen ist, einmal per Push an alle, die Fundsachen verwalten (sie stehen bis zum Abschluss im Arbeitsvorrat), '
      + 'und löscht die Fotos abgeschlossener Funde nach der Fotofrist. Fristen: App Fundsachen → Einstellungen.',
    bereich: 'Clubhaus → Fundsachen',
    standardPlan: { art: 'taeglich', uhrzeit: '06:40', wochentage: [] },
    recht: 'tco.fundsachen:edit',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Fundsachen verwalten'));
      if (aus) return aus;
      const { lauf } = await import('./fundsachen/logik.js');
      const { pushAnRecht } = await import('../../../server/src/lib/push.js');
      const { PUSH } = await import('./push.js');
      const r = await (await db()).withChange(aenderung(ctx, 'FUND_LAUF'), (tx) => lauf(tx));
      if (!r.abgelaufen.length && !r.fotosGeloescht) return nichts(ctx, 'Nichts fällig.');
      for (const f of r.abgelaufen) ctx.log(`${f.nummer}: Aufbewahrungsfrist abgelaufen`);
      if (r.abgelaufen.length) {
        await pushAnRecht('tco.fundsachen:edit', PUSH.fundsachen, { titel: `${n(r.abgelaufen.length, 'Fundsache', 'Fundsachen')}: Frist abgelaufen`,
          text: r.abgelaufen.map((f) => `${f.nummer} ${f.beschreibung}`).join(', ').slice(0, 200), pfad: '/tco/fundsachen' }).catch(() => 0);
      }
      return `${n(r.abgelaufen.length, 'Fund', 'Funde')} mit abgelaufener Frist, ${n(r.fotosGeloescht, 'Foto', 'Fotos')} gelöscht.`;
    },
  },
  {
    id: 'tco.zahlung.pruefen',
    text: 'Online-Zahlungen prüfen',
    beschreibung: 'Fragt bei SumUp und PayPal den Stand aller Online-Zahlungen ab, die noch nicht abgeschlossen sind (z. B. weil der Käufer '
      + 'die Bezahlseite geschlossen hat, bevor er zurückkam) – bezahlte werden gebucht und erledigt, nach 48 Stunden gilt eine Zahlung als abgelaufen. '
      + 'Fehlgeschlagene und abgelaufene SumUp-Zahlungen fragt er sieben Tage lang stündlich noch einmal nach, falls das Geld doch ankam. '
      + 'Legt die Rechnung einer bezahlten Zahlung in Paperless ab und hängt sie als Beleg an die Buchung, falls das gleich nach der Zahlung nicht ging. '
      + 'Bringt frühere Online-Zahlungen und SumUp-Auszahlungen auf den heutigen Stand: jede Zahlung einzeln auf dem Verrechnungskonto. '
      + 'Gibt außerdem Hallenbuchungen mit Vorkasse wieder frei, die bis zum Ende der Zahlungsfrist nicht bezahlt wurden, und schickt '
      + 'Käufern ihren bezahlten Gutschein per E-Mail (wenn eingeschaltet).',
    bereich: 'Einstellungen → Online-Zahlung',
    standardPlan: { art: 'intervall', minuten: 10 },
    recht: 'tco.onlinezahlung:display',
    ausfuehren: async (ctx) => {
      const { offeneNachpruefen, vorkasseNachpruefen, buchungenNachholen } = await import('./zahlung/logik.js');
      const r = await offeneNachpruefen({ log: (t) => ctx.log(t) });
      // bezahlt, aber die Buchung in FI ging nicht (z. B. Verrechnungskonto): erneut versuchen, bevor Vorkassen freigegeben werden
      const nb = await buchungenNachholen({ log: (t) => ctx.log(t) });
      // bisherige Zahlungen und Auszahlungen auf einzelne Posten des Verrechnungskontos umstellen (jeder Fall einmal)
      const um = await (await import('./fi/online-umstellung.js')).onlineUmstellen({ log: (t) => ctx.log(t) });
      // Vorkasse für Hallenbuchungen: nicht bezahlte Stunden nach Ablauf der Frist wieder freigeben (platz/vorkasse.ts)
      const v = await vorkasseNachpruefen({ log: (t) => ctx.log(t) });
      if (v.freigegeben) {
        const { freiPruefen } = await import('./platz/frei.js');
        const { DB } = await import('./verein.js');
        await freiPruefen(DB).catch((e) => ctx.log(`Frei-Benachrichtigung: ${(e as Error).message}`));
      }
      // Rechnungen bezahlter Zahlungen als Beleg an die FI-Buchung (fi/rechnungsbeleg.ts), wenn es gleich nach der Zahlung nicht ging
      const rb = await (await import('./fi/rechnungsbeleg.js')).zahlungsBelegeAblegen({ log: (t) => ctx.log(t, 'warnung') });
      // bezahlte Gutscheine: E-Mail mit Code und PDF an den Käufer (gutschein/mail.ts)
      const gm = await (await import('./gutschein/mail.js')).gueltigSenden((await import('./verein.js')).DB, (t) => ctx.log(t));
      if (!r.geprueft && !v.freigegeben && !nb.versucht && !gm && !rb && !um.zahlungen && !um.auszahlungen) return nichts(ctx, 'Keine offene Online-Zahlung.');
      return `${n(r.geprueft, 'Zahlung', 'Zahlungen')} geprüft: ${r.bezahlt} bezahlt, ${r.beendet} beendet.${v.freigegeben ? ` ${n(v.freigegeben, 'unbezahlte Hallenbuchung', 'unbezahlte Hallenbuchungen')} wieder freigegeben.` : ''}${nb.versucht ? ` ${nb.verbucht} von ${nb.versucht} wartenden Zahlungen nachträglich verbucht.` : ''}${um.zahlungen || um.auszahlungen ? ` Umgestellt: ${n(um.zahlungen, 'Zahlung', 'Zahlungen')} nachgebucht, ${n(um.auszahlungen, 'Auszahlung', 'Auszahlungen')} je Rechnung aufgeteilt.` : ''}${rb ? ` ${n(rb, 'Rechnung', 'Rechnungen')} als Beleg zugeordnet.` : ''}${gm ? ` ${n(gm, 'Gutschein', 'Gutscheine')} per E-Mail verschickt.` : ''}`;
    },
  },
  {
    id: 'tco.sumup.abholen',
    text: 'SumUp-Zahlungen abholen',
    beschreibung: 'Holt die Transaktionen des SumUp-Kontos (Kartenleser an der Theke, „Jetzt bezahlen“, Zahlungslinks) und speichert sie '
      + 'für die App „Onlinezahlungen“ – neue kommen dazu, bekannte bekommen ihren neuen Stand (z. B. erstattet). Abgeholt wird ab der jüngsten '
      + 'gespeicherten Transaktion mit drei Tagen Überlappung, beim ersten Lauf die letzten 90 Tage. Danach bucht er jede Kartenzahlung am Kartenleser am Zahltag auf das Verrechnungskonto (1360 an 8005). '
      + 'Ohne SumUp-Zugang tut der Job nichts.',
    bereich: 'Finanzen → Onlinezahlungen',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.onlinezahlung:display',
    ausfuehren: async (ctx) => {
      const { sumupAbholenJob } = await import('./zahlung/uebersicht.js');
      const { DB } = await import('./verein.js');
      const t = await sumupAbholenJob(DB);
      return t ?? nichts(ctx, 'SumUp ist nicht eingerichtet.');
    },
  },
  {
    id: 'tco.bank.abruf',
    text: 'Kontoumsätze abrufen (FinTS)',
    beschreibung: 'Holt per FinTS die Umsätze aller Konten der eingerichteten Bankzugänge (Administration → Schnittstellen → Bank (FinTS)) und, '
      + 'wenn die Bank sie anbietet, neue PDF-Kontoauszüge nach Paperless. Die Umsätze stehen danach im Bankimport bereit („Abgerufene Umsätze“). '
      + 'Nur Zugänge mit gespeicherter PIN; verlangt die Bank eine TAN (etwa alle 90 bis 180 Tage), bricht der Lauf mit Hinweis ab – dann einmal im '
      + 'Bankimport „Von der Bank abrufen“ wählen und freigeben. Gebucht wird hier nichts – das macht danach der Job „Sichere Zahlungseingänge buchen“.',
    bereich: 'Finanzen → FI-Belege',
    standardPlan: { art: 'taeglich', uhrzeit: '06:30', wochentage: [] },
    recht: 'tco.fi:buchen',
    ausfuehren: async (ctx) => {
      const { abrufJob } = await import('./fi/bankabruf.js');
      const { DB } = await import('./verein.js');
      const t = await abrufJob(DB, (x) => ctx.log(x));
      return t ?? nichts(ctx, 'Kein Bankzugang mit gespeicherter PIN eingerichtet.');
    },
  },
  {
    id: 'tco.bank.autobuchen',
    text: 'Sichere Zahlungseingänge buchen',
    beschreibung: 'Gleicht die abgerufenen Umsätze der letzten 30 Tage mit den offenen Hallenrechnungen ab. Eindeutige Treffer (Rechnungsnummer '
      + 'im Verwendungszweck oder bekannte IBAN, Betrag genau gleich) werden gebucht – im Probelauf nur festgehalten. Alles andere bleibt im '
      + 'Bankimport. Modus und Kontrollliste: FI-Belege → Automatik.',
    bereich: 'Finanzen → FI-Belege',
    standardPlan: { art: 'taeglich', uhrzeit: '06:50', wochentage: [] },
    recht: 'tco.fi:buchen',
    ausfuehren: async (ctx) => {
      const { autobuchenJob } = await import('./fi/automatik.js');
      const { withChange } = await db();
      const t = await autobuchenJob((fn) => withChange(aenderung(ctx, 'FI_AUTOMATIK'), (tx) => fn(tx)), (x) => ctx.log(x));
      return t ?? nichts(ctx, 'Keine sicheren Treffer in den abgerufenen Umsätzen (oder die Automatik ist aus).');
    },
  },
  {
    id: 'tco.rechnungen.lesen',
    text: 'Offene Rechnungen aus Paperless lesen',
    beschreibung: 'Liest neue Rechnungen in Paperless, die noch keiner Buchung zugeordnet sind, und schlägt Zahlungsart und Termin vor (Lastschrift, Überweisung). '
      + 'Eigene Rechnungen und Gutschriften bleiben außen vor. Die Rechnungen stehen danach im Zahlungslauf unter „Offene Rechnungen“ und auf der Startseite des Kassenwarts. '
      + 'Gezahlt und gebucht wird nichts.',
    bereich: 'Finanzen → Zahlungslauf',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.zahlungslauf:edit',
    ausfuehren: async (ctx) => {
      const { auffrischenWennMoeglich } = await import('./zahlungslauf/offene-rechnungen.js');
      const { eigeneKonten } = await import('./zahlungslauf/ueberweisung-routes.js');
      const { DB, vereinLesen } = await import('./verein.js');
      const v = await vereinLesen();
      const r = await auffrischenWennMoeglich(v, DB, await eigeneKonten(v));
      if (!r) return nichts(ctx, 'Paperless ist nicht eingerichtet.');
      return r.gelesen ? `${n(r.gelesen, 'Rechnung', 'Rechnungen')} gelesen, ${r.offen} offen.` : nichts(ctx, `Nichts Neues, ${r.offen} offen.`);
    },
  },
  {
    id: 'tco.fi.belegzuordnung',
    text: 'Neue Belege der gebuchten Zahlung zuordnen',
    beschreibung: 'Sucht zu jedem offenen Beleg in Paperless (z. B. aus dem Posteingang) die schon gebuchte Zahlung ohne Beleg. Nur wenn der Betrag genau '
      + 'gleich ist und der Buchungstext den Absender nennt, wird zugeordnet – im Probelauf nur festgehalten. Passt nur der Betrag, steht der Treffer als '
      + 'Vorschlag in der Liste. Gebucht wird nichts. Modus und Kontrollliste: FI-Belege → Automatik → Belege.',
    bereich: 'Finanzen → FI-Belege',
    standardPlan: { art: 'intervall', minuten: 60 },
    recht: 'tco.fi:buchen',
    ausfuehren: async (ctx) => {
      const { belegLauf, laufText } = await import('./fi/belegauto.js');
      const { withChange } = await db();
      const r = await belegLauf((fn) => withChange(aenderung(ctx, 'BELEG_ZUORDNEN'), (tx) => fn(tx)));
      if (!r) return nichts(ctx, 'Ausgeschaltet oder Paperless nicht eingerichtet.');
      for (const w of r.warnungen) ctx.log(w, 'warnung');
      return laufText(r) || nichts(ctx, `${n(r.belege, 'offener Beleg', 'offene Belege')} geprüft – keine passende Zahlung ohne Beleg.`);
    },
  },
  {
    id: 'tco.tour.lauf',
    text: 'Club-Tour: Turniere auslosen und Spiele rechnen',
    beschreibung: 'Legt das Turnier der nächsten Woche an, lost nach dem Meldeschluss (Montag 20:00) aus – Setzung nach Rangliste, freie Plätze '
      + 'füllen Computergegner –, rechnet die fälligen Spiele der Runden, trägt Sieger weiter, vergibt Ranglistenpunkte und schreibt Kraft und Form '
      + 'der Tour-Spieler fort. Rechnet auch angenommene Forderungsspiele, lässt unbeantwortete Forderungen verfallen und schreibt deren Trainingspunkte gut. '
      + 'Jeder Lauf holt nach, was fällig ist; „Jetzt ausführen“ tut dasselbe sofort.',
    bereich: 'Mein Bereich → Club-Tour',
    standardPlan: { art: 'intervall', minuten: 5 },
    recht: 'tco.tour:pflege',
    ausfuehren: async (ctx) => {
      const aus = abgeschaltet(ctx, appAus('Club-Tour'));
      if (aus) return aus;
      const { lauf } = await import('./tour/ablauf.js');
      const r = await lauf(undefined, { signal: ctx.signal });
      if (!r.angelegt && !r.ausgelost && !r.gerechnet) return nichts(ctx, 'Nichts fällig (kein Meldeschluss erreicht, kein Spiel zu rechnen).');
      const t = `${n(r.angelegt, 'Turnier', 'Turniere')} angelegt, ${r.ausgelost} ausgelost, ${n(r.gerechnet, 'Spiel', 'Spiele')} gerechnet, ${r.fertig} beendet.`;
      ctx.log(t);
      return t;
    },
  },
  {
    id: 'tco.cockpit.abos',
    text: 'Cockpit-Abos und Alarme prüfen',
    beschreibung: 'Schickt abonnierte Cockpits als persönliche Meldung unter die Glocke „Was ist neu“ (wöchentlich montags oder monatlich am 1.) '
      + 'und prüft die Kennzahl-Alarme (über/unter einer Schwelle) – gemeldet wird beim Überschreiten, nicht jeden Tag erneut. '
      + 'Gerechnet wird mit den Rechten des jeweiligen Benutzers; keine Mail.',
    bereich: 'Allgemein → Cockpits',
    standardPlan: { art: 'taeglich', uhrzeit: '07:00', wochentage: [] },
    recht: 'tco.cockpit:edit',
    ausfuehren: async (ctx) => {
      const { abosAusfuehren } = await import('./cockpit/abolauf.js');
      const { heute } = await import('./format.js');
      const r = await abosAusfuehren(heute(), (t) => ctx.log(t));
      if (!r.abos && !r.alarme && !r.entfernt) return nichts(ctx, r.geprueft ? `${n(r.geprueft, 'Abo/Alarm', 'Abos/Alarme')} geprüft – nichts zu melden.` : 'Keine Abos und Alarme.');
      return `${n(r.abos, 'Abo', 'Abos')} und ${n(r.alarme, 'Alarm', 'Alarme')} gemeldet${r.entfernt ? `, ${r.entfernt} entfernt` : ''}.`;
    },
  },
];
