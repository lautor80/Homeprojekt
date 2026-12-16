/**
 * Vereinsübersicht (Dashboard) – Port von Z2UI5_CL_TCO_REPORTING (Startseite der SAP-App).
 * GET /dashboard liefert die Kennzahlen der Bereiche, deren Recht man hat; die Diagramme lädt jeder Bereich selbst
 * (GET /dashboard/diagramm/:bereich), Details und der Beitragsstufenwechsel haben eigene Endpunkte.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { P_BANK } from '../bankdaten.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, plAktiv, vereinLesen } from '../verein.js';
import { addTage, dat, heute, runden } from '../format.js';
import {
  auswahlBereinigen, chartClubhaus, chartHalle, chartHalleJahre, HALLE_REFERENZ_BIS, chartJugend, chartMtgJahre, chartMtgMonate, datenJahre, mtgJahre,
  jahreAufbauen, jahreAuswahl, jahreText, JUG_GESAMT, JUG_TRAINER, type KeyText,
} from './charts.js';
import { arbeitsvorrat } from './arbeitsvorrat.js';
import { collectInstandhaltung } from './instandhaltung.js';
import { BENUTZER_ZEITRAEUME, benutzerVerlauf, type BenutzerZeitraum } from './benutzer.js';
import { EINZEL_RASTER, einzelDiagramm, type EinzelRaster } from './halle-einzel.js';
import { geldkonten, kontoKey, liquiditaet, monatsverlauf } from './finanzen.js';
import {
  bswVertragWechseln, collectClubhaus, collectFinanzen, collectHalle, collectJugend, collectMitglieder,
  detailBeitragswechsel, detailClubhausOp, detailClubhausUmsatz, detailHalleOffen, HAL_ZEITRAEUME, type Bereich, type HalZeitraum,
} from './kpi.js';
import { zahlLesen } from '../../../../server/src/zahlen.js';

export const P_DASH = { display: 'tco.dashboard:display', edit: 'tco.dashboard:edit' };

/**
 * Bereiche der Vereinsübersicht in der Reihenfolge der Seite – je Bereich ein eigenes Leserecht (Migration 166 gibt es
 * allen Rollen, die die Vereinsübersicht schon sehen; so lässt sich z. B. dem Jugendwart nur „Jugend“ freigeben).
 */
export const BEREICHE = [
  { key: 'MITGLIEDER', title: 'Mitglieder', text: 'Mitglieder: Bestand, Ein- und Austritte, Beitragsstufenwechsel, Mitgliederentwicklung' },
  { key: 'FINANZEN', title: 'Finanzen', text: 'Finanzen: Kontostände, Liquidität, Gewinn, Buchungen ohne Beleg, Einnahmen und Ausgaben' },
  { key: 'CLUBHAUS', title: 'Clubhaus', text: 'Clubhaus: Forderungen, Einzahlungen, Rohertrag, Clubheimerträge' },
  { key: 'JUGEND', title: 'Jugend', text: 'Jugend: Trainingsstunden, aktive Jugendliche, Trainingsstunden je Trainer' },
  { key: 'HALLE', title: 'Halle', text: 'Halle: Belegungsquote, offene Hallenstunden, Hallenbuchungen, Einzelbuchungen' },
  { key: 'INSTANDHALTUNG', title: 'Instandhaltung', text: 'Instandhaltung: offene Schäden, Sicherheitsrisiken, gesperrte Plätze' },
  { key: 'BENUTZER', title: 'Portal-Benutzer', text: 'Portal-Benutzer: registrierte Benutzer über die Zeit' },
] as const;
export type BereichKey = typeof BEREICHE[number]['key'];
export const BEREICH_RECHT = Object.fromEntries(BEREICHE.map((b) => [b.key, `tco.dashboard:${b.key.toLowerCase()}`])) as Record<BereichKey, string>;
/** Detail-Popups gehören zu ihrem Bereich */
const DETAIL_BEREICH: Record<string, BereichKey> = { CLUB_OP: 'CLUBHAUS', CLUB_UMSATZ: 'CLUBHAUS', MTG_JUBILAEUM: 'MITGLIEDER', HAL_ABR: 'HALLE' };

const jahr = z.coerce.number().int().min(2000).max(2100);
/** Komma-Liste „2025,2026“ → Array */
const liste = z.string().default('').transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');

/** Geschäftsjahre zur Auswahl: Jahre mit Clubhaus-Forderungen oder FI-Buchungen, immer das laufende Jahr (absteigend) */
async function geschaeftsjahre(): Promise<number[]> {
  const rows = await DB`select jahr from tco.forderungen union select jahr from tco.fibuchungen where jahr is not null`;
  const s = new Set<number>(rows.map((r) => Number(r.jahr)).filter((j) => j >= 2000));
  s.add(Number(heute().slice(0, 4)));
  return [...s].sort((a, b) => b - a);
}

export async function dashboardRoutes(app: FastifyInstance) {
  /** nur der Bereich, dessen Recht man hat (403 sonst) */
  const bereichRecht = (b: BereichKey) => requireAuth(BEREICH_RECHT[b]);

  /** Geschäftsjahr aus der Anfrage: nur Jahre mit Daten, sonst das laufende bzw. jüngste */
  const geschaeftsjahr = async (wunsch?: number) => {
    const jahre = await geschaeftsjahre();
    const hj = Number(heute().slice(0, 4));
    return { jahre, gj: wunsch && jahre.includes(wunsch) ? wunsch : jahre.includes(hj) ? hj : jahre[0] };
  };

  /**
   * Kennzahlen aller Bereiche, deren Recht man hat – parallel gerechnet. Die Diagramme lädt jeder Bereich selbst
   * (GET /dashboard/diagramm/:bereich), damit eine Auswahl in einem Diagramm nicht die ganze Übersicht neu rechnet.
   */
  app.get('/dashboard', { preHandler: requireAuth(P_DASH.display) }, async (req) => {
    const q = z.object({
      jahr: jahr.optional(),
      halZeitraum: z.enum(Object.keys(HAL_ZEITRAEUME) as [HalZeitraum, ...HalZeitraum[]]).default('SAISON'),
    }).parse(req.query);
    const { jahre, gj } = await geschaeftsjahr(q.jahr);
    const rechnen: Record<BereichKey, () => Promise<Bereich['kpis']>> = {
      MITGLIEDER: () => collectMitglieder(DB, gj),
      FINANZEN: () => collectFinanzen(DB, gj),
      CLUBHAUS: () => collectClubhaus(DB, gj),
      JUGEND: () => collectJugend(DB, gj),
      HALLE: () => collectHalle(DB, q.halZeitraum),
      INSTANDHALTUNG: () => collectInstandhaltung(DB),
      BENUTZER: async () => [],
    };
    const sichtbar = BEREICHE.filter((b) => can(req, BEREICH_RECHT[b.key]));
    const bereiche: Bereich[] = await Promise.all(sichtbar.map(async (b) => ({ key: b.key, title: b.title, kpis: await rechnen[b.key]() })));
    return { jahr: gj, jahre, heute: heute(), bereiche };
  });

  /** Diagramme je Bereich – Auswahl (Jahre, Konten, Ansicht) gilt nur für diesen Bereich */
  app.get('/dashboard/diagramm/MITGLIEDER', { preHandler: bereichRecht('MITGLIEDER') }, async (req) => {
    const q = z.object({ jahr: jahr.optional(), mtgJahr: jahr.optional() }).parse(req.query);
    const { gj } = await geschaeftsjahr(q.jahr);
    const hj = Number(heute().slice(0, 4));
    // Mitgliederentwicklung je Monat: eigenes Jahr wählbar (auch das Folgejahr, sobald es dafür Eintritte gibt); ohne Auswahl das Geschäftsjahr
    const [mtgListe, mtgVerlauf] = await Promise.all([mtgJahre(DB, hj, gj), chartMtgJahre(DB)]);
    const mtgJahr = q.mtgJahr && mtgListe.some((j) => j.key === String(q.mtgJahr)) ? q.mtgJahr : gj;
    return {
      mitgliederMonate: { title: `Mitgliederentwicklung ${mtgJahr}`, nameLine: 'Mitglieder', namePos: 'Eintritte', nameNeg: 'Austritte', jahre: mtgListe, jahrSel: String(mtgJahr), data: await chartMtgMonate(DB, mtgJahr) },
      mitgliederJahre: { title: `Mitgliederentwicklung ${mtgVerlauf[0].label} - ${mtgVerlauf[mtgVerlauf.length - 1].label}`, nameLine: 'Mitglieder zum Jahresende', namePos: 'Eintritte', nameNeg: 'Austritte', data: mtgVerlauf },
    };
  });
  app.get('/dashboard/diagramm/CLUBHAUS', { preHandler: bereichRecht('CLUBHAUS') }, async (req) => {
    const q = z.object({ jahr: jahr.optional() }).parse(req.query);
    const { gj } = await geschaeftsjahr(q.jahr);
    return { clubhaus: { title: `Clubheimerträge ${gj} je Monat`, name1: 'Umsatz VK brutto', name2: 'Rohertrag', data: await chartClubhaus(DB, gj) } };
  });
  app.get('/dashboard/diagramm/FINANZEN', { preHandler: bereichRecht('FINANZEN') }, async (req) => {
    const q = z.object({ jahr: jahr.optional(), finJahre: liste, finKonten: liste }).parse(req.query);
    const { gj } = await geschaeftsjahr(q.jahr);
    const h = heute();
    const hj = Number(h.slice(0, 4));
    const dj = await datenJahre(DB);
    const finJahre = jahreAufbauen(dj.fin[0], dj.fin[1], gj);
    const finSel = auswahlBereinigen(finJahre, q.finJahre, gj);
    // Geldkonten mit Bestand oder Bewegung; Vorbelegung alle
    const konten: KeyText[] = (await geldkonten(DB, Math.max(hj, gj))).map((g) => ({ key: kontoKey(g.konto), text: `${kontoKey(g.konto)} ${g.name}`.trim() }));
    let kontenSel = [...new Set(q.finKonten.map(kontoKey))].filter((k) => konten.some((x) => x.key === k));
    if (!kontenSel.length) kontenSel = konten.map((k) => k.key);

    // Finanzen: analytische Card „Saldo Konten“ (render_fin_card)
    const finInt = jahreAuswahl(finSel, gj);
    const [mv, liq] = await Promise.all([monatsverlauf(DB, finInt, kontenSel), liquiditaet(DB, hj, Number(h.slice(5, 7)))]);
    let ein = 0, aus = 0, eb = mv.anfangsbestand, stand: string | null = null;
    for (const v of mv.verlauf) {
      if (v.zukunft) continue;                      // Kontostand = Monatsende des letzten Monats mit Ist-Werten
      ein += v.einnahmen; aus += v.ausgaben; eb = v.bestand;
      stand = `${String(v.monat).padStart(2, '0')}/${v.jahr}`;
    }
    const kontenText = kontenSel.length === konten.length ? 'alle Geldkonten'
      : kontenSel.length === 1 ? konten.find((k) => k.key === kontenSel[0])?.text ?? kontenSel[0]
        : `${kontenSel.length} von ${konten.length} Geldkonten`;
    return {
      finanzen: {
        jahre: finJahre, jahreSel: finSel, konten, kontenSel, jahreText: jahreText(finInt), kontenText, mehrjahr: finInt.length > 1,
        anfangsbestand: mv.anfangsbestand, anfangsjahr: finInt[0] ?? gj, einnahmen: runden(ein), ausgaben: runden(aus), ergebnis: runden(ein - aus),
        kontostand: runden(eb), stand, verlauf: mv.verlauf,
        // Liquidität zum aktuellen Monat (unabhängig von der Auswahl): Geldkonten + offene Forderungen + Kredite
        liquiditaet: liq,
      },
    };
  });
  app.get('/dashboard/diagramm/JUGEND', { preHandler: bereichRecht('JUGEND') }, async (req) => {
    const q = z.object({ jahr: jahr.optional(), jugJahre: liste, jugAnsicht: z.enum([JUG_GESAMT, JUG_TRAINER]).default(JUG_TRAINER) }).parse(req.query);
    const { gj } = await geschaeftsjahr(q.jahr);
    const dj = await datenJahre(DB);
    const jugJahre = jahreAufbauen(dj.jugend[0], dj.jugend[1], gj);
    const jugSel = auswahlBereinigen(jugJahre, q.jugJahre, gj);
    return { jugend: { jahre: jugJahre, jahreSel: jugSel, ansicht: q.jugAnsicht, ...(await chartJugend(DB, jahreAuswahl(jugSel, gj), gj, q.jugAnsicht)) } };
  });
  app.get('/dashboard/diagramm/HALLE', { preHandler: bereichRecht('HALLE') }, async (req) => {
    const q = z.object({ jahr: jahr.optional(), halJahre: liste }).parse(req.query);
    const { gj } = await geschaeftsjahr(q.jahr);
    const hj = Number(heute().slice(0, 4));
    const dj = await datenJahre(DB);
    const halJahre = jahreAufbauen(dj.halle[0], dj.halle[1], gj);
    const halSel = auswahlBereinigen(halJahre, q.halJahre, gj);
    const [halle, verlauf] = await Promise.all([chartHalle(DB, jahreAuswahl(halSel, gj), gj), chartHalleJahre(DB)]);
    return {
      halle: {
        jahre: halJahre, jahreSel: halSel, ...halle,
        jahreVerlauf: { title: `Hallenbuchungen ${hj - 4} - ${hj} in Gesamtstunden`, name1: hj - 4 <= HALLE_REFERENZ_BIS ? `Gebuchte Stunden (Abo + Einzelbuchungen; bis ${HALLE_REFERENZ_BIS} Referenzwerte inkl. Jugend)` : 'Gebuchte Stunden (Abo + Einzelbuchungen)', data: verlauf },
      },
    };
  });

  /** Arbeitsvorrat: offene Vorgänge (je nach Berechtigung des Benutzers) */
  app.get('/dashboard/arbeitsvorrat', { preHandler: requireAuth(P_DASH.display) }, async (req) => arbeitsvorrat(DB, req));
  /** Kassenwart: Überweisung an den Einreicher eines hochgeladenen Dokuments erledigt (id leer = alle) */
  app.post('/dashboard/arbeitsvorrat/upload-erledigt', { preHandler: requireAuth('tco.fi:buchen') }, async (req) => {
    const b = z.object({ id: z.coerce.number().int().positive().nullish() }).parse(req.body ?? {});
    const { uploadErledigen } = await import('../upload/logik.js');
    // dieselben Belege in Paperless: Status „gezahlt“ (wie die Bestätigung in den FI-Belegen); Fehler dort halten das Abhaken nicht auf
    const doks = (await DB`select dok_id from tco.upload_folge where erledigt_am is null and dok_id is not null
                            and folgeaktion ~* 'überweisung[[:space:]]+an[[:space:]]+einreicher' and (${b.id ?? null}::int is null or id = ${b.id ?? null}::int)`).map((r) => Number(r.dok_id));
    const text = await change(req, (tx) => uploadErledigen(tx, b.id ?? null, req.user!.displayName), { action: 'UPLOAD_ERLEDIGT', reason: b.id ? String(b.id) : 'alle' });
    const hinweise: string[] = [];
    if (doks.length) {
      const v = await vereinLesen();
      if (plAktiv(v)) {
        const { statusGezahltSetzen } = await import('../fi/ueberweisung.js');
        for (const d of doks) {
          try { hinweise.push(...(await statusGezahltSetzen(v, d)).map((w) => `Beleg ${d}: ${w}`)); } catch (e) { hinweise.push(`Beleg ${d}: Status in Paperless nicht gesetzt (${(e as Error).message})`); }
        }
      }
    }
    return { text: hinweise.length ? `${text} ${hinweise.join(' · ')}` : text };
  });
  /** Hallenwart: Klärung mit dem Kunden zu einer Hallenbuchung ohne Schlüssel bestätigen – der Eintrag verschwindet aus dem Arbeitsvorrat */
  app.post('/dashboard/arbeitsvorrat/halle-geklaert', { preHandler: requireAuth('tco.platzbuchung:verwalten') }, async (req) => {
    const b = z.object({ bid: z.string().min(1).max(30), datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.body);
    await change(req, async (tx) => {
      const [bu] = await tx`select 1 from tco.bookings where bid = ${b.bid} and datum = ${b.datum}`;
      if (!bu) throw new BusinessError('Die Buchung gibt es nicht mehr – bitte die Übersicht aktualisieren.', 404);
      await tx`insert into tco.halle_geklaert (bid, datum, von) values (${b.bid}, ${b.datum}, ${req.user!.displayName}) on conflict do nothing`;
    }, { action: 'HALLE_GEKLAERT', reason: `${b.datum}` });
    return { text: 'Klärung bestätigt.' };
  });
  /**
   * Kassenwart: Zahlungsdaten zu einem Upload „Überweisung an Einreicher“ – Empfänger und Bankverbindung des Einreichers aus dem
   * Mitgliederstamm, QR-Code für die Banking-App (EPC/GiroCode). Der Betrag kommt aus dem Popup, sonst aus dem Betragsfeld des
   * Paperless-Dokuments; der Verwendungszweck aus dem Popup.
   */
  app.get('/dashboard/arbeitsvorrat/upload-zahlung/:id', { preHandler: requireAuth('tco.fi:buchen') }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const q = z.object({
      betrag: z.string().trim().max(20).optional().transform((s) => (s ? zahlLesen(s) ?? NaN : null))
        .refine((n) => n === null || (Number.isFinite(n) && n >= 0.01 && n <= 999_999_999.99), 'Bitte einen gültigen Betrag angeben.'),
      zweck: z.string().trim().max(140).optional(),
      adrnr: z.string().trim().max(20).optional(),
    }).parse(req.query);
    if (!can(req, P_BANK.display)) throw new BusinessError('Für die Zahlungsdaten ist die Berechtigung „Bankdaten anzeigen“ nötig (tco.bankdaten:display).', 403);
    const { zahlungLesen } = await import('../upload/zahlung.js');
    const v = await vereinLesen();
    const dokBetrag = plAktiv(v) ? async (dok: number) => (await (await import('../fi/belege.js')).belegLesen(v, dok)).betrag : undefined;
    return zahlungLesen(DB, id, q.betrag === null ? null : Math.round(q.betrag * 100) / 100, q.zweck || null, q.adrnr || null, dokBetrag);
  });
  /** Kassenwart: Betrag fehlt im Paperless-Dokument – n8n-Qualifizierung für dieses Dokument erneut starten (füllt nur leere Felder) */
  app.post('/dashboard/arbeitsvorrat/upload-zahlung/:id/betrag-ermitteln', { preHandler: requireAuth('tco.fi:buchen') }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const [f] = await DB`select dok_id from tco.upload_folge where id = ${id}`;
    if (!f) throw new BusinessError('Den Eintrag gibt es nicht (mehr).', 404);
    if (f.dok_id == null) throw new BusinessError('Paperless hatte das Dokument beim Upload noch nicht fertig – der Betrag lässt sich erst ermitteln, wenn die Dokumentnummer bekannt ist.');
    const { qualifizierungStarten } = await import('../upload/qualifizierung.js');
    const r = await qualifizierungStarten(Number(f.dok_id), true, `Zahlungsdaten (${req.user?.displayName ?? 'Portal'})`).catch((e) => {
      throw new BusinessError(`Paperless-Qualifizierung nicht gestartet: ${(e as Error).message}`);
    });
    if (!r.angestossen) throw new BusinessError(r.text);
    return { text: r.text };
  });
  /** registrierte Benutzer über die Zeit (#30): TAG (30 Tage), WOCHE (26), MONAT (24), JAHR, GESAMT */
  app.get('/dashboard/benutzer', { preHandler: bereichRecht('BENUTZER') }, async (req) => {
    const q = z.object({ zeitraum: z.enum(Object.keys(BENUTZER_ZEITRAEUME) as [BenutzerZeitraum, ...BenutzerZeitraum[]]).default('MONAT') }).parse(req.query);
    return benutzerVerlauf(DB, q.zeitraum, heute());
  });
  /** Halle: Einzelbuchungen als Balken – je Tag, Woche oder Monat des gewählten Jahres bzw. je Jahr */
  app.get('/dashboard/halle-einzel', { preHandler: bereichRecht('HALLE') }, async (req) => {
    const q = z.object({ raster: z.enum(Object.keys(EINZEL_RASTER) as [EinzelRaster, ...EinzelRaster[]]).default('TAG'), jahr: jahr.optional() }).parse(req.query);
    return einzelDiagramm(DB, q.raster, q.jahr ?? null, heute());
  });

  /** Detail-Popup einer Kennzahl */
  app.get('/dashboard/detail/:key', { preHandler: requireAuth(P_DASH.display) }, async (req) => {
    const { key } = z.object({ key: z.string() }).parse(req.params);
    const q = z.object({ jahr: jahr.default(Number(heute().slice(0, 4))) }).parse(req.query);
    const bereich = DETAIL_BEREICH[key];
    if (bereich && !can(req, BEREICH_RECHT[bereich])) throw new BusinessError(`Für diesen Bereich der Vereinsübersicht fehlt die Berechtigung (${BEREICH_RECHT[bereich]}).`, 403);
    switch (key) {
      case 'CLUB_OP': return detailClubhausOp(DB, q.jahr);
      case 'CLUB_UMSATZ': return detailClubhausUmsatz(DB, q.jahr);
      case 'MTG_JUBILAEUM': return detailBeitragswechsel(DB);
      case 'HAL_ABR': return detailHalleOffen(DB);
      default: return { title: `Details ${key}`, head: ['Hinweis'], zeilen: [], info: 'Für diese Kennzahl ist noch keine Datenquelle angebunden.' };
    }
  });

  /**
   * Beitragsstufenwechsel: Jugendverträge zum Stichtag beenden, neue Verträge ab Folgetag anlegen.
   * Jede Zeile wird einzeln umgestellt (eigene Transaktion je Mitglied, wie in ABAP), Fehler werden gesammelt.
   */
  app.post('/dashboard/beitragswechsel', { preHandler: requireAuth(P_DASH.edit) }, async (req) => {
    if (!can(req, BEREICH_RECHT.MITGLIEDER)) throw new BusinessError(`Für den Bereich Mitglieder der Vereinsübersicht fehlt die Berechtigung (${BEREICH_RECHT.MITGLIEDER}).`, 403);
    const b = z.object({
      stichtag: datum,
      zeilen: z.array(z.object({ adrnr: z.string().min(1), vertragnr: z.string().min(1), art: z.string().trim().min(1), name: z.string().default('') })).min(1, 'Bitte mindestens bei einem Mitglied eine neue Beitragsstufe auswählen.'),
    }).parse(req.body);
    const fehler: string[] = [];
    const ok: { adrnr: string; vertragnr: string; name: string; vertragnrNeu: string; stufe: string }[] = [];
    for (const zeile of b.zeilen) {
      try {
        const r = await change(req, (tx) => bswVertragWechseln(tx, { adrnr: zeile.adrnr, vertragnr: zeile.vertragnr, artNeu: zeile.art, stichtag: b.stichtag }),
          { action: 'BEITRAGSWECHSEL', reason: `Jugendvertrag ${zeile.vertragnr} zum ${dat(b.stichtag)} beendet, neue Beitragsstufe ${zeile.art}` });
        ok.push({ ...zeile, ...r });
      } catch (e) {
        if (!(e instanceof BusinessError)) throw e;
        fehler.push(`${zeile.name || zeile.adrnr}: ${e.message}`);
      }
    }
    const ab = dat(addTage(b.stichtag, 1));
    const text = ok.length === 1 && !fehler.length
      ? `${ok[0].name || ok[0].adrnr}: Jugendvertrag zum ${dat(b.stichtag)} beendet, neuer Vertrag „${ok[0].stufe}“ ab ${ab} angelegt.`
      : `${ok.length} Mitglied(er) umgestellt: Jugendvertrag zum ${dat(b.stichtag)} beendet, neue Verträge ab ${ab} angelegt.`;
    return { ok: ok.length, umgestellt: ok, fehler, text: fehler.length ? `${ok.length} Mitglied(er) umgestellt, ${fehler.length} nicht umgestellt:\n${fehler.join('\n')}` : text };
  });
}
