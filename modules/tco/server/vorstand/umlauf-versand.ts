import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { withChange } from '../../../../server/src/db.js';
import { Abschlussdruck } from '../abschluss/pdf.js';
import { dat, eur, heute } from '../format.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { K } from '../paperless-kontexte.js';
import { C, LEFT, umbruch } from '../pdf/layout.js';
import { PDF_TEXTFARBE } from '../pdf/formatiert.js';
import { PUSH } from '../push.js';
import { DB, paperless, plAktiv, vereinLesen, type Db, type Verein } from '../verein.js';
import type { Wer } from './anmerkungen.js';
import { abgelaufene, erinnerungFaellig, pruefen, umlaufLesen, type Abschluss, type Umlauf } from './umlauf.js';
import { UMLAUF_REGEL_TEXT, UMLAUF_STIMME_TEXT, umlaufLink, umlaufPfad, type UmlaufStimme } from './umlauf-regeln.js';

/**
 * Umlaufbeschluss: Benachrichtigungen (Push und E-Mail), Stimmliste als PDF, Ablage in Paperless und der Lauf zum Fristende.
 * Alles hier läuft nach der Buchung (außerhalb der Transaktion) und scheitert still bzw. mit Hinweis – der Umlauf selbst ist gebucht.
 */
type Warner = { warn: (o: Record<string, unknown>, t?: string) => void };
export type Anlass = 'START' | 'ERINNERUNG' | 'ERGEBNIS';
const MAILTEXT: Record<Anlass, string> = { START: 'vorstand.umlauf.start', ERINNERUNG: 'vorstand.umlauf.erinnerung', ERGEBNIS: 'vorstand.umlauf.ergebnis' };
const ZEIT = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Empfänger: Berechtigte – bei der Erinnerung nur, wer noch nicht abgestimmt hat */
function empfaenger(u: Umlauf, anlass: Anlass): string[] {
  return u.personen.filter((p) => anlass !== 'ERINNERUNG' || !p.stimme).map((p) => p.adrnr);
}

/**
 * Push und E-Mail zu einem Umlauf. START: alle Berechtigten; ERINNERUNG (letzter Tag der Frist): wer noch nicht abgestimmt hat;
 * ERGEBNIS: alle Berechtigten. Vermerkt benachrichtigt_am bzw. erinnert_am.
 */
export async function benachrichtigen(id: number, anlass: Anlass, von: Wer, log: Warner): Promise<{ gesendet: number; hinweise: string[] }> {
  const u = await umlaufLesen(DB, id, { heute: heute() });
  const adrnrs = empfaenger(u, anlass);
  const hinweise: string[] = [];
  let gesendet = 0;
  // Push an die Benutzer der Mitglieder (ohne Familie)
  const benutzer = (await DB`select benutzer_id, adrnr from tco.mitglied_benutzer where adrnr = any(${adrnrs})`);
  const titel = anlass === 'START' ? `Umlaufbeschluss: ${u.titel}` : anlass === 'ERINNERUNG' ? `Heute letzter Tag: ${u.titel}` : `Umlauf ${u.status_text}: ${u.titel}`;
  pushStill(() => pushAnBenutzer(benutzer.map((b) => b.benutzer_id as string), PUSH.umlauf, {
    titel, text: anlass === 'ERGEBNIS' ? (u.ergebnis_text ?? u.status_text) : `Bitte bis ${dat(u.frist)} abstimmen.`, pfad: umlaufPfad(u.id),
  }));
  if (!(await mailVerfuegbar())) return { gesendet, hinweise: ['Der E-Mail-Versand ist nicht eingerichtet – benachrichtigt wurde nur per Push.'] };
  const portal = (await portalUrl()) ?? '';
  if (!portal) return { gesendet, hinweise: ['Die Adresse des Portals ist nicht eingestellt – ohne sie gibt es keinen Link in der E-Mail.'] };
  const v = await vereinLesen();
  const mitglieder = await DB`select adrnr, vorname, email from tco.mitglieder where adrnr = any(${adrnrs})`;
  for (const m of mitglieder) {
    const an = (m.email as string | null)?.trim();
    if (!an) { hinweise.push(`${u.personen.find((p) => p.adrnr === m.adrnr)?.name ?? m.adrnr}: keine E-Mail-Adresse.`); continue; }
    const werte: Record<string, string> = {
      Vorname: (m.vorname as string) || 'zusammen', Titel: u.titel, Beschluss: u.text, Begruendung: u.begruendung ?? '', Betrag: u.betrag == null ? '–' : eur(u.betrag),
      Frist: dat(u.frist), Regel: UMLAUF_REGEL_TEXT[u.regel], Antragsteller: u.antragsteller, Link: umlaufLink(portal, u.id),
      Ergebnis: u.ergebnis_text ?? u.status_text, Nummer: u.nr ?? '', Stimmen: stimmenText(u),
    };
    try {
      const t = await mailtextFuellen(DB, v, MAILTEXT[anlass], werte);
      const r = await mailSenden(v, { modus: 'senden', anwendung: 'Vorstandssitzungen', objekt: `VS_UMLAUF:${u.id}`, an, betreff: t.betreff, text: t.text, benutzer: von.name, anhaenge: [], persoenlich: false });
      if (r.status === 'fehler') { hinweise.push(`${an}: ${r.fehler}`); continue; }
      gesendet++;
    } catch (e) {
      log.warn({ umlauf: u.id, err: (e as Error).message }, 'Umlaufbeschluss: E-Mail nicht gesendet');
      hinweise.push(`${an}: ${(e as Error).message}`);
    }
  }
  if (anlass === 'START') await DB`update tco.vs_umlauf set benachrichtigt_am = now() where id = ${id}`;
  if (anlass === 'ERINNERUNG') await DB`update tco.vs_umlauf set erinnert_am = now() where id = ${id}`;
  return { gesendet, hinweise };
}

/** „Zustimmung: A, B · Ablehnung: C · ohne Stimme: D“ */
export function stimmenText(u: Umlauf): string {
  const teile = (['ZUSTIMMUNG', 'ABLEHNUNG', 'ENTHALTUNG', 'SITZUNG'] as UmlaufStimme[])
    .map((s) => { const n = u.personen.filter((p) => p.stimme === s).map((p) => p.name); return n.length ? `${UMLAUF_STIMME_TEXT[s]}: ${n.join(', ')}` : ''; });
  const ohne = u.personen.filter((p) => !p.stimme).map((p) => p.name);
  return [...teile, ohne.length ? `ohne Stimme: ${ohne.join(', ')}` : ''].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- Stimmliste (PDF)

const FARBE: Record<UmlaufStimme, string> = { ZUSTIMMUNG: PDF_TEXTFARBE.gruen, ABLEHNUNG: PDF_TEXTFARBE.rot, ENTHALTUNG: C.grau, SITZUNG: 'E76500' };

class Stimmliste extends Abschlussdruck {
  constructor(v: Verein, readonly u: Umlauf) { super(v, Number(u.erstellt_am.slice(0, 4)), `Umlaufbeschluss ${u.nr ?? u.titel}`); }

  absatz(text: string, o: { size?: number; color?: string; bold?: boolean; einzug?: number } = {}) {
    const size = o.size ?? 8.5, x = LEFT + (o.einzug ?? 0), breite = 172 - (o.einzug ?? 0);
    for (const roh of text.split(/\r?\n/)) {
      const zeilen = umbruch(this.p, roh.replace(/\*\*|__/g, ''), size, breite);
      if (!zeilen.length) { this.y += size * 0.25; continue; }
      for (const z of zeilen) { this.platz(size * 0.5); this.txt(x, z, { size, color: o.color ?? C.ink, bold: o.bold }); this.y += size * 0.47; }
    }
  }

  drucken() {
    const u = this.u;
    this.teilBeginnen('Stimmliste');
    this.kopfband('UMLAUFBESCHLUSS', this.kurz(`${u.nr ? `${u.nr} · ` : ''}${u.titel}`, 112, 10));
    this.kennzahl(LEFT, 'GESTARTET', dat(u.erstellt_am.slice(0, 10)));
    this.kennzahl(52, 'FRIST', dat(u.frist));
    this.kennzahl(86, 'REGEL', u.regel === 'EINSTIMMIG' ? 'einstimmig' : 'Mehrheit');
    this.kennzahl(126, 'ERGEBNIS', this.kurz(u.status_text, 52, 9.5), u.status === 'ANGENOMMEN' ? PDF_TEXTFARBE.gruen : PDF_TEXTFARBE.rot);
    this.txt(LEFT, 'Wortlaut', { bold: true, color: C.orangeDk });
    this.y += 6;
    this.absatz(u.text, { bold: true });
    this.y += 3;
    if (u.begruendung) { this.txt(LEFT, 'Begründung', { bold: true, color: C.orangeDk }); this.y += 6; this.absatz(u.begruendung); this.y += 3; }
    const kopf = [u.betrag != null ? `Betrag: ${eur(u.betrag)}` : '', `Gestartet von ${u.antragsteller}`, `Regel: ${UMLAUF_REGEL_TEXT[u.regel]}${u.grundlage ? ` (${u.grundlage})` : ''}`].filter(Boolean);
    this.absatz(kopf.join(' · '), { size: 8, color: C.grau });
    this.y += 4;
    this.txt(LEFT, 'Stimmen der Vorstandsmitglieder', { bold: true, color: C.orangeDk });
    this.y += 6;
    for (const p of u.personen) {
      const komm = p.kommentar ? umbruch(this.p, `„${p.kommentar}“`, 8, 104) : [];
      this.platz(6 + komm.length * 3.8);
      this.p.line(LEFT, this.y - 3.6, LEFT + 174, this.y - 3.6, C.linie, 0.2);
      this.txt(LEFT, this.kurz(`${p.name}${p.rolle ? ` (${p.rolle})` : ''}`, 54, 8.5), { size: 8.5 });
      if (p.stimme) {
        this.txt(LEFT + 56, UMLAUF_STIMME_TEXT[p.stimme], { size: 8.5, bold: true, color: FARBE[p.stimme] });
        this.txt(LEFT + 100, `${ZEIT(p.am!)} Uhr`, { size: 7.5, color: C.grau });
        komm.forEach((z, i) => this.p.text(LEFT + 56, this.y + 4 + i * 3.8, z, { size: 8, italic: true, color: C.ink }));
      } else this.txt(LEFT + 56, 'keine Stimme', { size: 8, color: C.grau });
      this.y += 5 + komm.length * 3.8;
    }
    this.y += 3;
    if (u.ergebnis_text) this.absatz(u.ergebnis_text, { bold: true, color: u.status === 'ANGENOMMEN' ? PDF_TEXTFARBE.gruen : PDF_TEXTFARBE.rot });
    const frueher = u.verlauf.length - u.personen.filter((p) => p.stimme).length;
    this.y += 3;
    this.absatz(`Abgeschlossen ${u.abgeschlossen_am ? `am ${ZEIT(u.abgeschlossen_am)} Uhr` : '–'}. Jedes Vorstandsmitglied hat selbst mit seiner Anmeldung im Vereinsportal abgestimmt (Textform, § 126b BGB); `
      + `gezählt wird je Person die letzte Stimme${frueher > 0 ? ` (${frueher} frühere Stimme${frueher === 1 ? '' : 'n'} im Verlauf)` : ''}. Rechtsgrundlage: § 28 i. V. m. § 32 Abs. 3 BGB${u.grundlage ? ` bzw. ${u.grundlage}` : ''}.`,
    { size: 7, color: C.grau });
    this.absatz(`Stand ${dat(heute())}`, { size: 7, color: C.grau });
  }
}

export async function stimmlistePdf(db: Db, v: Verein, id: number): Promise<{ pdf: Buffer; u: Umlauf; datei: string }> {
  const u = await umlaufLesen(db, id, { heute: heute() });
  const d = new Stimmliste(v, u);
  d.drucken();
  return { pdf: await d.render(), u, datei: `Umlaufbeschluss ${(u.nr ?? u.titel).replace(/[^\w .-]/g, '_')}.pdf` };
}

/** Stimmliste eines abgeschlossenen Umlaufs in Paperless ablegen (Kontext „Umlaufbeschluss des Vorstands“) */
export async function stimmlisteAblegen(id: number, benutzer: string): Promise<{ ok: boolean; text: string }> {
  const v = await vereinLesen();
  if (!plAktiv(v)) return { ok: false, text: 'Paperless ist nicht eingerichtet – die Stimmliste wurde nicht abgelegt.' };
  try {
    const { pdf, u, datei } = await stimmlistePdf(DB, v, id);
    if (u.status === 'OFFEN') return { ok: false, text: 'Abgelegt wird die Stimmliste nach dem Abschluss.' };
    const werte = { nummer: u.nr ?? '', titel: u.titel, ergebnis: u.status_text, datum: (u.abgeschlossen_am ?? u.erstellt_am).slice(0, 10), antragsteller: u.antragsteller,
      verein: v.name, heute: heute(), benutzer };
    const r = await kontextAblegen(paperless(v), K.vsUmlauf, 'tco', werte, pdf, datei, {
      benutzer,
      nachlauf: {
        fertig: async (n) => { await DB`update tco.vs_umlauf set paperless_id = ${n.id}, paperless_am = now(), paperless_fehler = null where id = ${id}`; },
        fehler: (e) => { void DB`update tco.vs_umlauf set paperless_fehler = ${(e as Error).message.slice(0, 500)} where id = ${id}`.catch(() => undefined); },
      },
    });
    if (r.id) await DB`update tco.vs_umlauf set paperless_id = ${r.id}, paperless_am = now(), paperless_fehler = null where id = ${id}`;
    return { ok: true, text: r.id ? `Stimmliste in Paperless abgelegt (DOKID ${String(r.id).padStart(6, '0')}).` : 'Stimmliste an Paperless übergeben – die Verarbeitung dauert noch.' };
  } catch (e) {
    const msg = (e as Error).message;
    await DB`update tco.vs_umlauf set paperless_fehler = ${msg.slice(0, 500)} where id = ${id}`;
    return { ok: false, text: `Die Ablage der Stimmliste in Paperless ist fehlgeschlagen: ${msg}` };
  }
}

/** nach dem Abschluss (außerhalb der Buchung): Ergebnis mitteilen und Stimmliste ablegen */
export async function nachAbschluss(a: Abschluss | null, von: Wer, log: Warner): Promise<string[]> {
  if (!a) return [];
  const h: string[] = [];
  try { h.push(...(await benachrichtigen(a.id, 'ERGEBNIS', von, log)).hinweise); } catch (e) { h.push((e as Error).message); }
  const r = await stimmlisteAblegen(a.id, von.name);
  if (!r.ok) h.push(r.text);
  return h;
}

/** Job tco.vorstand.umlauf: abgelaufene Umläufe abschließen, am letzten Tag erinnern */
export async function umlaufLauf(von: Wer, log: Warner & { info?: (t: string) => void }): Promise<{ abgeschlossen: number; erinnert: number; hinweise: string[] }> {
  const h = heute();
  const hinweise: string[] = [];
  let abgeschlossen = 0, erinnert = 0;
  for (const id of await abgelaufene(DB, h)) {
    const a = await withChange({ userId: von.userId, username: von.name, action: 'VS_UMLAUF', reason: 'Frist abgelaufen' }, (tx) => pruefen(tx, id, h, von));
    if (a) { abgeschlossen++; hinweise.push(...await nachAbschluss(a, von, log)); }
  }
  for (const id of await erinnerungFaellig(DB, h)) {
    const r = await benachrichtigen(id, 'ERINNERUNG', von, log);
    erinnert++;
    hinweise.push(...r.hinweise);
  }
  return { abgeschlossen, erinnert, hinweise };
}
