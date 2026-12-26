import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ServerModule } from '../../../server/src/module.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { sql, type Tx } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';
import { getPublicSettings } from '../../../server/src/routes/settings.js';
import { htmlToPdf } from '../../../server/src/pdf.js';
import { betragText } from '../../../server/src/zahlen.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { kontextAblegen } from '../../../server/src/lib/paperless-mapping.js';
import { mailSenden, mailVerfuegbar, type MailErgebnis } from '../../../server/src/lib/mail.js';
import { adressen } from '../../../server/src/lib/mailuebersicht.js';
import { mailTippfehlerPruefen } from '../../../server/src/lib/mailtippfehler.js';
import { paperlessFuer } from '../../../server/src/lib/verbindungen.js';
import { abrechnungJahr, einheitenLesen, fehlendeRechnungen, kostenartenLesen, vertraegeLesen, verteilungFuer, zaehlerLesen, zeitraeumeLesen, zeitraumLesen, type AbrechnungVorschau } from './daten.js';
import { hausId, hausVon, nurVermietet, vertragImHaus } from './haus.js';
import { MEINE, eigeneVertraege, vertragSichtbar, wohnungen } from './zugriff.js';
import { abrechnungsFrist, kalenderjahr, konditionAm, plusTage, r2, standAm, unterzaehler, zeitraumPruefen, type Kondition, type Verteilung, type Zeitraum } from './logik.js';
import { abschlagBeginn, mailVorschlag, vergleichen, type Vergleich } from './jahresvergleich.js';
import { K, paperless } from './paperless.js';
import { hausTagSetzen } from './dokumentzugriff.js';
import { abrechnungHtml, aufteilungHtml, type AbrechnungDruck, type AufteilungDruck } from './pdf.js';
import { annahmenAbgleichen, offeneAnnahmen } from './mieten-automatik.js';

/**
 * Nebenkostenabrechnung in fünf Schritten (25.12.2026, „Alles an einem Ort“):
 * 1 Vollständig? · 2 Vergleich mit dem Vorjahr · 3 Festschreiben (alle Mietverhältnisse zusammen) · 4 Neuer Abschlag · 5 Versenden.
 * Der neue Abschlag kommt vor dem Versand, weil er dem Mieter mit der Abrechnung mitgeteilt wird.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const P = { display: 'miete.abrechnung:display', edit: 'miete.abrechnung:edit' };
const STAMM_EDIT = 'miete.stammdaten:edit';
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const betrag = z.coerce.number().finite().transform((v) => r2(v));
const idParam = z.object({ id: z.coerce.number().int().positive() });
const jahrQuery = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(new Date().getFullYear()) });
const grund = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') });
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'Portal';
const de = (i: string) => `${i.slice(8, 10)}.${i.slice(5, 7)}.${i.slice(0, 4)}`;
const paperlessBereit = async () => !!(await paperlessFuer('miete'));

export interface Pruefpunkt {
  /** offen = sperrt das Festschreiben, hinweis = ansehen, ok = erledigt */
  stand: 'offen' | 'hinweis' | 'ok'; titel: string; text: string;
  /** Seite, auf der es sich erledigen lässt, mit dem Recht dafür */
  pfad?: string; knopf?: string; recht?: string;
}

/** Was das Festschreiben verhindert (dieselbe Prüfung für die Anzeige und für den Knopf) */
async function sperrgruende(o: number, z: Zeitraum, abrechnungen: AbrechnungVorschau[]): Promise<Pruefpunkt[]> {
  const out: Pruefpunkt[] = [];
  if (z.bis >= tagHeute()) out.push({ stand: 'offen', titel: 'Zeitraum läuft noch', text: `Der Abrechnungszeitraum ${z.jahr} ist noch nicht abgeschlossen. Festschreiben geht nach dem ${de(z.bis)}.` });
  let annahmen = 0;
  for (const a of abrechnungen) annahmen += await offeneAnnahmen(a.vertrag_id, a.von, a.bis);
  if (annahmen) {
    out.push({ stand: 'offen', titel: 'Mieteingänge bestätigen', text: `${annahmen} automatisch gebuchte Mieteingänge sind noch nicht bestätigt (Mieter → Mieteingänge → „Angenommene bestätigen“). Die Abrechnung zählt nur tatsächliche Vorauszahlungen.`,
      pfad: `/miete/einnahmen?jahr=${z.jahr}`, knopf: 'Bestätigen', recht: 'miete.zahlungen:edit' });
  }
  const ohne = await fehlendeRechnungen(o, z.von, z.bis);
  if (ohne.length) {
    out.push({ stand: 'offen', titel: 'Rechnung fehlt', text: `Für ${ohne.join(', ')} fehlt noch die Rechnung (Kosten → Wiederkehrend). Erfasse sie, oder stelle den Betrag auf „steht fest“, wenn er stimmt.`,
      pfad: '/miete/kosten', knopf: 'Erfassen', recht: 'miete.kosten:edit' });
  }
  return out;
}

/** Schritt 1: Ist alles da? Sperrgründe, Zählerstände an den Grenzen, unbearbeitete Belege, zu wenig gezahlte Abschläge */
async function pruefpunkte(o: number, z: Zeitraum, verteilung: Verteilung, abrechnungen: AbrechnungVorschau[]): Promise<Pruefpunkt[]> {
  const [out, zaehler, arten, [{ n: belege }], [haus]] = await Promise.all([
    sperrgruende(o, z, abrechnungen), zaehlerLesen(o), kostenartenLesen(o),
    sql`select count(*)::int as n from miete.eingang where objekt_id = ${o} and kosten_id is null`,
    sql`select vermieter, iban from miete.objekt where id = ${o}`,
  ]);
  const offen = new Set(out.map((x) => x.titel));
  if (!offen.has('Mieteingänge bestätigen')) {
    const wenig = abrechnungen.filter((a) => r2(a.sollNk - a.vorauszahlungen) > 0.01);
    out.push(wenig.length ? { stand: 'hinweis', titel: 'Vorauszahlungen unter dem Soll', text: `${wenig.map((a) => `${a.name}: ${betragText(a.vorauszahlungen)} € von ${betragText(a.sollNk)} €`).join(' · ')}. Der Rest steckt in der Nachzahlung. Prüfe, ob ein Eingang fehlt.`,
      pfad: `/miete/einnahmen?jahr=${z.jahr}`, knopf: 'Mieteinnahmen', recht: 'miete.zahlungen:display' }
      : { stand: 'ok', titel: 'Vorauszahlungen vollständig', text: 'Alle Abschläge des Zeitraums sind eingegangen und bestätigt.' });
  }
  if (!offen.has('Rechnung fehlt')) out.push({ stand: 'ok', titel: 'Wiederkehrende Kosten belegt', text: 'Zu allen umlagefähigen Verträgen und Bescheiden liegt ein Beleg vor, oder der Betrag steht fest.' });
  if (belege) out.push({ stand: 'hinweis', titel: 'Belege warten auf Bestätigung', text: `${belege} ${belege === 1 ? 'abgelegter Beleg ist' : 'abgelegte Belege sind'} noch nicht gebucht. Sie zählen erst danach.`, pfad: '/miete/uebersicht', knopf: 'Ansehen', recht: 'miete.kosten:edit' });

  // Zähler, nach denen verteilt wird: Ablesung am ersten und letzten Tag, sonst wird geschätzt
  const ids = new Set<number>();
  for (const a of arten.filter((x) => x.schluessel === 'verbrauch' && x.zaehler_id && verteilung.positionen.some((p) => p.kostenart_id === x.id))) {
    ids.add(a.zaehler_id!);
    for (const u of unterzaehler(zaehler, a.zaehler_id!)) ids.add(u.id);
  }
  const fehlt: string[] = [], geschaetzt: string[] = [];
  for (const m of zaehler.filter((x) => ids.has(x.id))) {
    for (const [tag, genau, rand] of [[plusTage(z.von, -1), [plusTage(z.von, -1), z.von], 'Beginn'], [z.bis, [z.bis, plusTage(z.bis, 1)], 'Ende']] as const) {
      if (m.ablesungen.some((a) => genau.includes(a.datum) && (a as { art?: string }).art !== 'SCHAETZUNG')) continue;
      (standAm(m.ablesungen, tag) === null && !m.ablesungen.some((a) => genau.includes(a.datum)) ? fehlt : geschaetzt).push(`${m.bezeichnung} (${rand})`);
    }
  }
  if (fehlt.length) out.push({ stand: 'hinweis', titel: 'Zählerstände fehlen', text: `${fehlt.join(', ')}. Ohne sie verteilt das Portal nicht nach Verbrauch.`, pfad: '/miete/zaehler', knopf: 'Ablesen', recht: 'miete.zaehler:edit' });
  if (geschaetzt.length) out.push({ stand: 'hinweis', titel: 'Zählerstände geschätzt', text: `${geschaetzt.join(', ')}. Aus den Ablesungen davor und danach errechnet.`, pfad: '/miete/zaehler', knopf: 'Zähler', recht: 'miete.zaehler:display' });
  if (ids.size && !fehlt.length && !geschaetzt.length) out.push({ stand: 'ok', titel: 'Zählerstände abgelesen', text: 'Zu Beginn und Ende des Zeitraums liegt für alle verteilten Zähler eine Ablesung vor.' });
  if (!haus.vermieter || !haus.iban) out.push({ stand: 'hinweis', titel: 'Absender unvollständig', text: `${[!haus.vermieter && 'Der Vermieter', !haus.iban && 'Die Bankverbindung'].filter(Boolean).join(' und ').replace(' und Die', ' und die')} fehlt auf der Abrechnung.`, pfad: '/miete/haus', knopf: 'Ergänzen', recht: STAMM_EDIT });
  // die fehlende Rechnung steht schon als Sperrgrund oben
  for (const h of verteilung.hinweise.filter((x) => !offen.has('Rechnung fehlt') || !x.endsWith('geschätzter Betrag übernommen.'))) out.push({ stand: 'hinweis', titel: 'Hinweis zur Verteilung', text: h });
  const rang = { offen: 0, hinweis: 1, ok: 2 };
  return out.sort((a, b) => rang[a.stand] - rang[b.stand]);
}

/** Schritt 2: dieselbe Rechnung für das Vorjahr */
async function vergleichVorjahr(o: number, jahr: number, verteilung: Verteilung): Promise<Vergleich | null> {
  const z = await zeitraumLesen(o, jahr - 1);
  return vergleichen(verteilung, await verteilungFuer(o, z.von, z.bis));
}

interface Kopf { vertrag_id: number; jahr: number; versendet_am: string | null; abschlag_neu: number | null; abschlag_ab: string | null }
/** Abrechnung zum Ändern sperren; nicht, solange sie gerade verschickt wird */
async function abrechnungSperren(tx: Tx, id: number): Promise<Kopf> {
  const [a] = await tx`select vertrag_id, jahr, versendet_am::text as versendet_am, abschlag_neu::float8 as abschlag_neu, abschlag_ab::text as abschlag_ab
                         from miete.abrechnungen where id = ${id} for update`;
  if (!a) throw new BusinessError('Abrechnung nicht gefunden.', 404);
  const [l] = await tx`select 1 from miete.abrechnung_versand where abrechnung_id = ${id} and status = 'laeuft' and erstellt_am > now() - interval '5 minutes'`;
  if (l) throw new BusinessError('Die Abrechnung wird gerade verschickt. Bitte einen Moment warten.');
  return a as unknown as Kopf;
}
const konditionen = async (tx: Tx, vertragId: number) => (await tx`select gueltig_ab::text as gueltig_ab, kaltmiete::float8 as kaltmiete, nk_abschlag::float8 as nk_abschlag
  from miete.konditionen where vertrag_id = ${vertragId} order by gueltig_ab`) as unknown as Kondition[];
/** Mit der Mitteilung an den Mieter gilt der neue Abschlag: als Kondition eintragen, die Kaltmiete dieses Tages bleibt */
async function abschlagEintragen(tx: Tx, a: Pick<Kopf, 'vertrag_id' | 'abschlag_neu' | 'abschlag_ab'>): Promise<void> {
  if (!a.abschlag_ab) return;
  const alt = konditionAm(await konditionen(tx, a.vertrag_id), a.abschlag_ab);
  if (!alt || alt.nk_abschlag === a.abschlag_neu) return;
  await tx`insert into miete.konditionen (vertrag_id, gueltig_ab, kaltmiete, nk_abschlag) values (${a.vertrag_id}, ${a.abschlag_ab}, ${alt.kaltmiete}, ${a.abschlag_neu})
           on conflict (vertrag_id, gueltig_ab) do update set nk_abschlag = excluded.nk_abschlag`;
}
/** Der Abschlag ändert sich erst durch die Mitteilung, nie rückwirkend (§ 560 Abs. 4 BGB) – außer er wurde mit einer früheren Fassung schon mitgeteilt */
async function abschlagNochRechtzeitig(a: Pick<Kopf, 'vertrag_id' | 'abschlag_neu' | 'abschlag_ab' | 'versendet_am'>, versand: string): Promise<void> {
  if (a.versendet_am || !a.abschlag_ab || a.abschlag_ab > versand) return;
  const [schon] = await sql`select 1 from miete.abrechnung_versand where vertrag_id = ${a.vertrag_id} and status = 'gesendet' and abschlag_ab = ${a.abschlag_ab} and abschlag_neu = ${a.abschlag_neu}`;
  if (!schon) throw new BusinessError(`Der neue Abschlag sollte schon ab ${de(a.abschlag_ab)} gelten. Wähle erst einen späteren Beginn (Schritt „Neuer Abschlag“).`);
}

/** festgeschriebene Zeiträume eines Hauses */
export async function festgeschrieben(o: number): Promise<{ jahr: number; vertrag_id: number; von: string; bis: string }[]> {
  return (await sql`select a.jahr, a.vertrag_id, a.von::text as von, a.bis::text as bis from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id
                      join miete.einheiten e on e.id = v.einheit_id where e.objekt_id = ${o} order by a.jahr desc, a.vertrag_id`) as any;
}

/** offene Punkte nach dem Festschreiben: noch nicht verschickt, oder die Daten haben sich danach geändert */
export async function abrechnungAufgaben(o: number, name: string, q: string): Promise<Aufgabe[]> {
  const jahr = +tagHeute().slice(0, 4);
  const fest = await sql`select a.jahr, a.vertrag_id, a.kosten::float8 as kosten, a.vorauszahlungen::float8 as vorauszahlungen, a.versendet_am, v.name
                           from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                          where e.objekt_id = ${o} and a.jahr >= ${jahr - 2} order by a.jahr`;
  const out: Aufgabe[] = [];
  for (const j of new Set(fest.map((f) => f.jahr as number))) {
    const da = fest.filter((f) => f.jahr === j);
    const pfad = `/miete/abrechnung?jahr=${j}${q.replace('?', '&')}`;
    const offen = da.filter((f) => !f.versendet_am);
    if (offen.length) {
      out.push({ key: `MIETE_NKVERSAND:${o}:${j}`, bereich: 'Vermietung', icon: 'paper-plane', state: 'Critical', titel: `Nebenkostenabrechnung ${j} versenden${name}`,
        text: `Festgeschrieben, aber noch nicht verschickt: ${offen.map((f) => f.name).join(', ')}.`, datum: `${j + 1}-01-01`, pfad, stand: String(offen.length) });
    }
    const { zeitraum, abrechnungen: neu } = await abrechnungJahr(o, j);
    // verschickt und Frist vorbei: abgeschlossen, eine Neuberechnung mit heutigen Stammdaten hilft niemandem mehr
    if (!offen.length && abrechnungsFrist(zeitraum.bis) < tagHeute()) continue;
    const anders = da.filter((f) => { const n = neu.find((x) => x.vertrag_id === f.vertrag_id); return n && Math.abs(n.kosten - n.vorauszahlungen - (f.kosten - f.vorauszahlungen)) >= 1; });
    if (anders.length) {
      out.push({ key: `MIETE_NKABWEICHUNG:${o}:${j}`, bereich: 'Vermietung', icon: 'alert', state: 'Information', titel: `Nebenkostenabrechnung ${j} weicht ab${name}`,
        text: `Neu berechnet käme etwas anderes heraus (${anders.map((f) => f.name).join(', ')}): Kosten, Zählerstände, Mieteingänge oder Stammdaten wie Fläche und Personen wurden nach dem Festschreiben geändert. Prüfe, ob eine Korrektur nötig ist.`,
        datum: `${j + 1}-01-01`, pfad, stand: anders.map((f) => f.vertrag_id).join(',') });
    }
  }
  return out;
}

export function abrechnungRoutes(app: App) {
  // ------------------------------------------------------------------ Nebenkostenabrechnung
  app.get('/abrechnung', { preHandler: requireAuth(P.display) }, async (req) => {
    const { jahr } = jahrQuery.parse(req.query);
    const h = await hausVon(req);
    nurVermietet(h, 'die Nebenkostenabrechnung');
    const o = h.id;
    const [{ zeitraum, verteilung, abrechnungen }, einheiten, fest] = await Promise.all([
      abrechnungJahr(o, jahr), einheitenLesen(o),
      sql`select a.id, a.vertrag_id, a.kosten::float8 as kosten, a.vorauszahlungen::float8 as vorauszahlungen, a.ergebnis::float8 as ergebnis,
                 a.erstellt_von, to_char(a.erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am, a.versendet_am::text as versendet_am, a.paperless_id,
                 a.abschlag_neu::float8 as abschlag_neu, a.abschlag_ab::text as abschlag_ab
            from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id
           where a.jahr = ${jahr} and e.objekt_id = ${o}`,
    ]);
    const eigen = new Set(einheiten.filter((e) => e.eigennutzung).map((e) => e.id));
    const w = await wohnungen(req, o);
    if (w) {
      // Mieter: nur die eigene, schon verschickte Abrechnung – genau so, wie sie festgeschrieben wurde (kein Entwurf, keine nicht umlagefähigen Kosten)
      const eigene = (await sql`select a.vertrag_id, v.einheit_id, a.daten from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                                 where a.jahr = ${jahr} and e.objekt_id = ${o} and a.versendet_am is not null order by a.von`)
        .filter((a) => vertragSichtbar(w, { id: a.vertrag_id as number, einheit_id: a.einheit_id as number }))
        .map((a) => ({ einheit_id: a.einheit_id as number, a: (a.daten as { abrechnung: AbrechnungVorschau }).abrechnung }));
      const positionen = new Map<number, Verteilung['positionen'][number]>();
      for (const { einheit_id, a } of eigene) {
        for (const p of a.positionen) {
          const x = positionen.get(p.kostenart_id) ?? positionen.set(p.kostenart_id, { kostenart_id: p.kostenart_id, bezeichnung: p.bezeichnung, umlagefaehig: true, schluessel: p.schluessel, p35a: p.p35a, gesamt: p.gesamt, einheiten: {}, anteile: [], hinweise: [] }).get(p.kostenart_id)!;
          x.einheiten[einheit_id] = r2((x.einheiten[einheit_id] ?? 0) + p.anteil);
          x.anteile.push({ einheit_id, vertrag_id: a.vertrag_id, art: 'miete', tage: a.tage, betrag: p.anteil, basis: p.basis });
        }
      }
      return {
        jahr, von: zeitraum.von, bis: zeitraum.bis, kalenderjahr: zeitraum.von === `${jahr}-01-01` && zeitraum.bis === `${jahr}-12-31`,
        einheiten: einheiten.filter((e) => w.has(e.id)), frist: abrechnungsFrist(zeitraum.bis), nurEigene: true,
        verteilung: { hinweise: [], positionen: [...positionen.values()] },
        abrechnungen: eigene.map(({ a }) => ({ ...a, festgeschrieben: fest.find((f) => f.vertrag_id === a.vertrag_id) ?? null })),
        vermieter: null,
      };
    }
    const [punkte, vergleich, vertraege, versand, [adresse], bereit] = await Promise.all([
      pruefpunkte(o, zeitraum, verteilung, abrechnungen), vergleichVorjahr(o, jahr, verteilung), vertraegeLesen(o),
      sql`select s.id, s.vertrag_id, s.abrechnung_id, s.art, s.an, s.datum::text as datum, s.status, s.fehler, s.absender, s.benutzer, s.pdf is not null as hat_pdf
            from miete.abrechnung_versand s where s.jahr = ${jahr} and s.vertrag_id = any(${abrechnungen.map((a) => a.vertrag_id)}::int[]) order by s.id`,
      sql`select strasse, plz, ort, vermieter, iban from miete.objekt where id = ${o}`, paperlessBereit(),
    ]);
    const anschrift = [adresse.strasse, [adresse.plz, adresse.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const heute = tagHeute();
    return {
      punkte, vergleich, paperless: bereit, abschlagAb: abschlagBeginn(heute), eigeneMail: req.user?.email ?? null,
      jahr, von: zeitraum.von, bis: zeitraum.bis, kalenderjahr: zeitraum.von === `${jahr}-01-01` && zeitraum.bis === `${jahr}-12-31`,
      einheiten, verteilung, frist: abrechnungsFrist(zeitraum.bis),
      abrechnungen: abrechnungen.map((a) => {
        const v = vertraege.find((x) => x.id === a.vertrag_id)!;
        const f = fest.find((x) => x.vertrag_id === a.vertrag_id) ?? null;
        return { ...a, festgeschrieben: f, email: v.email, beendet: !!v.ende && v.ende <= heute, ende: v.ende,
          abschlagHeute: konditionAm(v.konditionen ?? [], heute)?.nk_abschlag ?? null,
          versand: versand.filter((x) => x.vertrag_id === a.vertrag_id),
          mail: f && mailVorschlag({ jahr, name: a.name, einheit: a.einheit, anschrift, von: a.von, bis: a.bis, ergebnis: f.ergebnis as number, iban: adresse.iban as string | null, vermieter: adresse.vermieter as string | null,
            abschlag: f.abschlag_neu === null ? null : { neu: f.abschlag_neu as number, ab: f.abschlag_ab as string | null } }) };
      }),
      vermieter: r2(verteilung.positionen.filter((p) => p.umlagefaehig).flatMap((p) => p.anteile).filter((a) => a.art !== 'miete' || eigen.has(a.einheit_id)).reduce((s, a) => s + a.betrag, 0)),
    };
  });
  // Abrechnungszeitraum des Jahres (Start- und Enddatum); 01.01.–31.12. = Voreinstellung, dann ohne Eintrag
  app.put('/abrechnung/zeitraum', { preHandler: requireAuth(P.edit) }, async (req) => {
    const b = z.object({ jahr: z.coerce.number().int().min(2000).max(2100), von: datum, bis: datum }).parse(req.body);
    const h = await hausVon(req);
    nurVermietet(h, 'die Nebenkostenabrechnung');
    const o = h.id;
    const fehler = zeitraumPruefen(b, await zeitraeumeLesen(o));
    if (fehler) throw new BusinessError(fehler);
    const [{ n }] = await sql`select count(*)::int as n from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                              where a.jahr = ${b.jahr} and e.objekt_id = ${o}`;
    if (n > 0) throw new BusinessError(`Für ${b.jahr} ist bereits eine Abrechnung festgeschrieben – zum Ändern des Zeitraums erst wieder öffnen.`);
    const k = kalenderjahr(b.jahr);
    await change(req, (tx) => (b.von === k.von && b.bis === k.bis
      ? tx`delete from miete.abrechnungszeitraeume where objekt_id = ${o} and jahr = ${b.jahr}`
      : tx`insert into miete.abrechnungszeitraeume (objekt_id, jahr, von, bis) values (${o}, ${b.jahr}, ${b.von}, ${b.bis})
           on conflict (objekt_id, jahr) do update set von = excluded.von, bis = excluded.bis`));
    return { jahr: b.jahr, von: b.von, bis: b.bis };
  });
  /** alle offenen Mietverhältnisse des Jahres auf einmal (gleicher Rechenstand für alle) oder nur eines */
  app.post('/abrechnung/festschreiben', { preHandler: requireAuth(P.edit) }, async (req) => {
    const b = z.object({ jahr: z.coerce.number().int(), vertrag_id: z.coerce.number().int().positive().nullish() }).parse(req.body);
    const h = await hausVon(req);
    nurVermietet(h, 'die Nebenkostenabrechnung');
    const o = h.id;
    if (b.vertrag_id) await vertragImHaus(b.vertrag_id, o);
    const j = await abrechnungJahr(o, b.jahr);
    const { zeitraum, verteilung } = j;
    const schon = new Set((await sql`select vertrag_id from miete.abrechnungen where jahr = ${b.jahr} and vertrag_id = any(${j.abrechnungen.map((a) => a.vertrag_id)}::int[])`).map((r) => r.vertrag_id as number));
    if (b.vertrag_id && !j.abrechnungen.some((a) => a.vertrag_id === b.vertrag_id)) throw new BusinessError('Das Mietverhältnis liegt nicht im Abrechnungszeitraum.');
    const offen = j.abrechnungen.filter((a) => (b.vertrag_id ? a.vertrag_id === b.vertrag_id : true) && !schon.has(a.vertrag_id));
    if (!offen.length) throw new BusinessError(b.vertrag_id || schon.size ? 'Die Abrechnung ist bereits festgeschrieben – zum Neuberechnen erst wieder öffnen.' : 'In diesem Zeitraum gibt es kein Mietverhältnis.');
    const sperren = await sperrgruende(o, zeitraum, offen);
    if (sperren.length) throw new BusinessError(sperren.map((s) => s.text).join(' '));
    return change(req, async (tx) => {
      const ids: number[] = [];
      for (const a of offen) {
        const [r] = await tx`insert into miete.abrechnungen (jahr, vertrag_id, von, bis, kosten, vorauszahlungen, ergebnis, daten, erstellt_von)
                             values (${b.jahr}, ${a.vertrag_id}, ${a.von}, ${a.bis}, ${a.kosten}, ${a.vorauszahlungen}, ${a.ergebnis},
                                     ${tx.json({ abrechnung: a, hinweise: verteilung.hinweise, zeitraum: { von: zeitraum.von, bis: zeitraum.bis } } as any)}, ${benutzer(req)})
                             on conflict (jahr, vertrag_id) do nothing returning id`;
        if (!r) throw new BusinessError('Die Abrechnung ist bereits festgeschrieben – zum Neuberechnen erst wieder öffnen.');
        // korrigierte Fassung: den schon mitgeteilten Abschlag übernehmen
        await tx`update miete.abrechnungen a set abschlag_neu = s.abschlag_neu, abschlag_ab = s.abschlag_ab
                   from (select abschlag_neu, abschlag_ab from miete.abrechnung_versand where vertrag_id = ${a.vertrag_id} and jahr = ${b.jahr} and status = 'gesendet' order by id desc limit 1) s where a.id = ${r.id}`;
        ids.push(r.id as number);
      }
      return { id: ids[0], ids };
    });
  });
  app.delete('/abrechnungen/:id', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = grund.parse(req.body ?? {});
    await change(req, async (tx) => {
      await abrechnungSperren(tx, id);
      await tx`delete from miete.abrechnungen where id = ${id}`;
    }, { action: 'LOESCHEN', reason });
    return { ok: true };
  });

  /** neuer Abschlag zur Abrechnung, ohne Datum = bleibt wie bisher; gilt im Portal erst mit dem Versand (abschlagEintragen) */
  app.put('/abrechnungen/:id/abschlag', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ betrag: betrag.pipe(z.number().min(0)), ab: datumOpt }).parse(req.body);
    if (!can(req, STAMM_EDIT)) throw new BusinessError('Den Abschlag ändern darf nur, wer auch Mietverhältnisse pflegen darf (Haus und Mieter).', 403);
    if (b.ab && (!b.ab.endsWith('-01') || b.ab <= tagHeute())) throw new BusinessError('Der neue Abschlag gilt ab einem künftigen Monatsersten.');
    return change(req, async (tx) => {
      const a = await abrechnungSperren(tx, id);
      if (a.versendet_am) throw new BusinessError('Die Abrechnung ist schon versendet. Ändere den Abschlag jetzt beim Mietverhältnis (Reiter Mieter) und teile ihn dem Mieter gesondert mit.');
      const ks = await konditionen(tx, a.vertrag_id);
      const spaeter = ks.find((k) => k.gueltig_ab > (b.ab ?? tagHeute()) && k.nk_abschlag !== (b.ab ? b.betrag : konditionAm(ks, tagHeute())?.nk_abschlag));
      if (!b.ab) {
        const jetzt = konditionAm(ks, tagHeute());
        if (!jetzt) throw new BusinessError('Zum Mietverhältnis ist noch keine Miete hinterlegt.');
        if (spaeter) throw new BusinessError(`Ab ${de(spaeter.gueltig_ab)} sind beim Mietverhältnis schon ${betragText(spaeter.nk_abschlag)} € hinterlegt. Trage diesen Abschlag mit diesem Beginn ein oder ändere ihn dort.`);
        await tx`update miete.abrechnungen set abschlag_neu = ${jetzt.nk_abschlag}, abschlag_ab = null where id = ${id}`;
        return { hinweis: null };
      }
      const [v] = await tx`select ende::text as ende from miete.vertraege where id = ${a.vertrag_id}`;
      if (v.ende && v.ende < b.ab) throw new BusinessError('Das Mietverhältnis endet vorher.');
      if (!konditionAm(ks, b.ab)) throw new BusinessError('Zum Mietverhältnis ist noch keine Miete hinterlegt.');
      await tx`update miete.abrechnungen set abschlag_neu = ${b.betrag}, abschlag_ab = ${b.ab} where id = ${id}`;
      return { hinweis: spaeter ? `Ab ${de(spaeter.gueltig_ab)} ist schon ein anderer Abschlag hinterlegt (${betragText(spaeter.nk_abschlag)} €). Passe ihn beim Mietverhältnis (Reiter Mieter) an, wenn der neue weiter gelten soll.` : null };
    });
  });

  /** PDF so, wie es verschickt wird bzw. wurde: Nach dem Versand kommt immer das versendete Dokument */
  async function dokument(id: number): Promise<{ pdf: Buffer; datei: string }> {
    const { html, datei } = await druck(id);
    const [v] = await sql`select pdf from miete.abrechnung_versand where abrechnung_id = ${id} and status = 'gesendet' and pdf is not null order by id limit 1`;
    return { pdf: v ? (v.pdf as Buffer) : await htmlToPdf(html), datei };
  }
  /** nach dem Versand in Paperless ablegen; ein Fehler dort macht den Versand nicht ungeschehen */
  async function nachPaperless(req: FastifyRequest, id: number, pdf: Buffer): Promise<string | null> {
    if (!(await paperlessBereit())) return null;
    const [a] = await sql`select paperless_id from miete.abrechnungen where id = ${id}`;
    if (!a || a.paperless_id) return null;
    try { const r = await ablegen(req, id, pdf); return [r.text, ...r.warnungen].join(' '); } catch (e) { return `Nicht in Paperless abgelegt: ${(e as Error).message}`; }
  }
  /** neuer Abschlag eingetragen: angenommene Mieteingänge dem Soll nachziehen (ein auf Papier mitgeteilter kann schon gelten) */
  const annahmenNachziehen = async (req: FastifyRequest, vertragId: number) => {
    const vs = (await vertraegeLesen(await hausId(req))).filter((v) => v.id === vertragId);
    if (vs.length) await change(req, (tx) => annahmenAbgleichen(tx, vs));
  };

  app.post('/abrechnungen/:id/senden', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({
      an: z.string().trim().max(300), betreff: z.string().trim().min(1, 'Betreff fehlt').max(300), text: z.string().trim().min(1, 'Text fehlt').max(10_000),
      /** nur zur Ansicht an den angemeldeten Benutzer – gilt nicht als versendet */
      probe: z.boolean().default(false), nochmal: z.boolean().default(false),
    }).parse(req.body);
    const an = b.probe ? req.user?.email ?? '' : b.an;
    if (b.probe && !an) throw new BusinessError('Zu deinem Benutzer ist keine E-Mail-Adresse hinterlegt.');
    const liste = adressen(an);
    if (!liste.length || liste.length !== an.split(/[,;]/).filter((x) => x.trim()).length || liste.some((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))) throw new BusinessError('Bitte eine gültige E-Mail-Adresse angeben.');
    mailTippfehlerPruefen(an);
    const [kopf] = await sql`select vertrag_id, versendet_am::text as versendet_am, abschlag_neu::float8 as abschlag_neu, abschlag_ab::text as abschlag_ab from miete.abrechnungen where id = ${id}`;
    if (!kopf) throw new BusinessError('Abrechnung nicht gefunden.', 404);
    if (!(await mailVerfuegbar())) throw new BusinessError('Der E-Mail-Versand ist nicht eingerichtet (Administration → Schnittstellen). Übergib die Abrechnung auf Papier oder richte ihn erst ein.');
    if (!b.probe) await abschlagNochRechtzeitig(kopf as unknown as Kopf, tagHeute());
    const { d } = await druck(id);
    const { pdf, datei } = await dokument(id);
    const senden = () => mailSenden({
      modus: 'senden', anwendung: 'Nebenkostenabrechnung', objekt: `${d.jahr} ${d.mieter.einheit}${b.probe ? ' (Probe)' : ''}`, an: liste.join(', '), betreff: b.probe ? `Probe: ${b.betreff}` : b.betreff, text: b.text,
      benutzer: benutzer(req), anhaenge: [{ dateiname: datei, inhalt: pdf }], organisation: d.objekt.vermieter ?? '',
      // keine Kopie der Abrechnung im E-Mail-Protokoll und keine automatische Wiederholung am Versandnachweis vorbei
      wiederholung: { art: 'NEU_AUSLOESEN', hinweis: 'Vermietung → Nebenkostenabrechnung → Versenden' },
    });
    if (b.probe) {
      const r = await senden();
      if (r.status !== 'gesendet') throw new BusinessError(r.fehler ?? 'Die E-Mail wurde nicht gesendet.');
      return { absender: r.von ?? null, text: `Probe an ${an} gesendet${r.von ? `, Absender ${r.von}` : ''}.` };
    }
    const vid = await change(req, async (tx) => {
      const a = await abrechnungSperren(tx, id);
      if (a.versendet_am && !b.nochmal) throw new BusinessError(`Die Abrechnung ist bereits am ${de(a.versendet_am)} versendet.`);
      if (a.abschlag_neu !== kopf.abschlag_neu || a.abschlag_ab !== kopf.abschlag_ab) throw new BusinessError('Der Abschlag wurde gerade geändert. Bitte noch einmal ansehen und senden.');
      const [r] = await tx`insert into miete.abrechnung_versand (vertrag_id, jahr, abrechnung_id, art, an, betreff, datum, status, pdf, abschlag_neu, abschlag_ab, benutzer)
                           values (${a.vertrag_id}, ${a.jahr}, ${id}, 'email', ${liste.join(', ')}, ${b.betreff}, ${tagHeute()}, 'laeuft', ${pdf}, ${a.abschlag_neu}, ${a.abschlag_ab}, ${benutzer(req)}) returning id`;
      return r.id as number;
    });
    let erg: MailErgebnis, unklar = false;
    try { erg = await senden(); } catch (e) {
      erg = { status: 'fehler', fehler: (e as Error).message };
      // keine Antwort heißt nicht „nicht gesendet“: n8n kann die E-Mail trotzdem zustellen
      unklar = /timeout|timed out|aborted|ECONNRESET|UND_ERR|Unerwartete Antwort/i.test(erg.fehler ?? '');
    }
    const gesendet = erg.status === 'gesendet';
    // nur wer sie wirklich bekommt, steht im Nachweis
    const abgelehnt = adressen(erg.abgelehnt);
    const erreicht = liste.filter((x) => !(erg.unzustellbar ?? []).some((u) => u.toLowerCase() === x) && !abgelehnt.includes(x));
    const hinweis = [erg.hinweis, abgelehnt.length ? `Abgelehnt: ${abgelehnt.join(', ')}.` : ''].filter(Boolean).join(' ') || null;
    await change(req, async (tx) => {
      await tx`update miete.abrechnung_versand set status = ${gesendet ? 'gesendet' : unklar ? 'unklar' : 'fehler'}, absender = ${erg.von ?? null},
                 an = ${(gesendet ? erreicht : liste).join(', ')}, fehler = ${gesendet ? hinweis : (erg.fehler ?? 'nicht gesendet').slice(0, 1000)} where id = ${vid}`;
      if (!gesendet) return;
      const [a] = await tx`update miete.abrechnungen set versendet_am = coalesce(versendet_am, ${tagHeute()}) where id = ${id}
                             returning vertrag_id, abschlag_neu::float8 as abschlag_neu, abschlag_ab::text as abschlag_ab`;
      if (a && !kopf.versendet_am) await abschlagEintragen(tx, a as unknown as Kopf);
    });
    if (unklar) throw new BusinessError('Der E-Mail-Versand hat nicht geantwortet. Die E-Mail kann trotzdem angekommen sein. Kläre das, bevor du noch einmal sendest; ist sie da, vermerke das Datum mit „Übergeben“.');
    if (!gesendet) throw new BusinessError(`Nicht gesendet: ${erg.fehler ?? 'unbekannter Fehler'}`);
    if (!kopf.versendet_am) await annahmenNachziehen(req, kopf.vertrag_id as number);
    const ablage = await nachPaperless(req, id, pdf);
    return { absender: erg.von ?? null, text: [`An ${erreicht.join(', ')} gesendet.`, hinweis, ablage].filter(Boolean).join(' ') };
  });
  /** gedruckt übergeben oder per Post geschickt: Datum festhalten, das PDF dazu aufheben */
  app.post('/abrechnungen/:id/versendet', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ datum }).parse(req.body);
    if (b.datum > tagHeute()) throw new BusinessError('Das Datum liegt in der Zukunft.');
    const [kopf] = await sql`select vertrag_id, versendet_am::text as versendet_am, abschlag_neu::float8 as abschlag_neu, abschlag_ab::text as abschlag_ab, to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt from miete.abrechnungen where id = ${id}`;
    if (!kopf) throw new BusinessError('Abrechnung nicht gefunden.', 404);
    if (b.datum < kopf.erstellt) throw new BusinessError(`Die Abrechnung wurde erst am ${de(kopf.erstellt as string)} festgeschrieben.`);
    await abschlagNochRechtzeitig(kopf as unknown as Kopf, b.datum);
    const { pdf } = await dokument(id);
    await change(req, async (tx) => {
      const a = await abrechnungSperren(tx, id);
      if (a.versendet_am) throw new BusinessError(`Die Abrechnung ist bereits am ${de(a.versendet_am)} versendet.`);
      await tx`insert into miete.abrechnung_versand (vertrag_id, jahr, abrechnung_id, art, datum, status, pdf, abschlag_neu, abschlag_ab, benutzer)
               values (${a.vertrag_id}, ${a.jahr}, ${id}, 'uebergabe', ${b.datum}, 'gesendet', ${pdf}, ${a.abschlag_neu}, ${a.abschlag_ab}, ${benutzer(req)})`;
      await tx`update miete.abrechnungen set versendet_am = ${b.datum} where id = ${id}`;
      await abschlagEintragen(tx, a);
    });
    await annahmenNachziehen(req, kopf.vertrag_id as number);
    return { text: ['Als übergeben vermerkt.', await nachPaperless(req, id, pdf)].filter(Boolean).join(' ') };
  });
  /** bereits festgeschriebene Zeiträume des Hauses – Warnung beim Ändern von Kosten und Mieteingängen */
  app.get('/abrechnung/festgeschrieben', { preHandler: requireAuth() }, async (req) => {
    if (![P.display, 'miete.kosten:display', 'miete.zahlungen:display'].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
    return festgeschrieben(await hausId(req));
  });

  // Kostenaufteilung des Jahres auf alle Wohnungen als PDF im Querformat
  app.get('/abrechnung/aufteilung/pdf', { preHandler: requireAuth(P.display) }, async (req, reply) => {
    const { jahr } = jahrQuery.parse(req.query);
    const h = await hausVon(req);
    nurVermietet(h, 'die Nebenkostenabrechnung');
    const [{ zeitraum: { von, bis }, verteilung, abrechnungen }, einheiten, vertraege, arten, s] = await Promise.all([
      abrechnungJahr(h.id, jahr), einheitenLesen(h.id), vertraegeLesen(h.id), kostenartenLesen(h.id), getPublicSettings(),
    ]);
    const o = { bezeichnung: h.bezeichnung, strasse: h.strasse, plz: h.plz, ort: h.ort, vermieter: h.vermieter };
    const im = vertraege.filter((v) => v.beginn <= bis && (!v.ende || v.ende >= von)).sort((a, b) => a.beginn.localeCompare(b.beginn));
    const d: AufteilungDruck = {
      jahr, von, bis, objekt: (o ?? { bezeichnung: '', strasse: null, plz: null, ort: null, vermieter: null }) as any,
      erstellt: new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }),
      einheiten: einheiten.map((e) => {
        const vs = im.filter((v) => v.einheit_id === e.id);
        return { id: e.id, kuerzel: e.kuerzel, bezeichnung: e.bezeichnung, flaeche: Number(e.flaeche), eigennutzung: e.eigennutzung,
          personen: vs.length ? Number(vs[vs.length - 1].personen) : e.eigennutzung ? Number(e.personen) : 0, nutzer: vs.map((v) => v.name) };
      }),
      arten: Object.fromEntries(arten.map((k) => [k.id, { gemeinsam: k.schluessel === 'verbrauch' ? (k.gemeinsam_schluessel ?? 'flaeche') : null, grundanteil: Number(k.grundanteil) || 0 }])),
      positionen: verteilung.positionen, hinweise: verteilung.hinweise,
      abrechnungen: abrechnungen.map((x) => ({ name: x.name, einheit: x.einheit, von: x.von, bis: x.bis, kosten: x.kosten, vorauszahlungen: x.vorauszahlungen, angenommenNk: x.angenommenNk, ergebnis: x.ergebnis, neuerAbschlag: x.neuerAbschlag })),
    };
    const pdf = await htmlToPdf(aufteilungHtml(d, (s['org.color'] as string) ?? undefined), { landscape: true, margin: 0.35 });
    return reply.type('application/pdf').header('content-disposition', `inline; filename="Kostenaufteilung_${jahr}.pdf"`).send(pdf);
  });

  async function druck(id: number): Promise<{ html: string; d: AbrechnungDruck; datei: string }> {
    const [r] = await sql`select a.jahr, a.daten, a.vertrag_id, a.abschlag_neu::float8 as abschlag_neu, a.abschlag_ab::text as abschlag_ab, v.ende::text as ende, to_char(a.erstellt_am at time zone 'Europe/Berlin', 'DD.MM.YYYY') as erstellt,
                                 v.name, v.anschrift, e.kuerzel as einheit, e.objekt_id
                            from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id where a.id = ${id}`;
    if (!r) throw new BusinessError('Abrechnung nicht gefunden.', 404);
    const [o] = await sql`select bezeichnung, strasse, plz, ort, vermieter, vermieter_anschrift, iban from miete.objekt where id = ${r.objekt_id}`;
    const x = r.daten.abrechnung;
    const d: AbrechnungDruck = { ...x, neuerAbschlag: r.ende && r.ende <= tagHeute() ? 0 : x.neuerAbschlag, abschlag: r.abschlag_neu === null ? null : { neu: r.abschlag_neu, ab: r.abschlag_ab }, jahr: r.jahr, zeitraum: r.daten.zeitraum ?? kalenderjahr(r.jahr), objekt: o as any, mieter: { name: r.name, anschrift: r.anschrift, einheit: r.einheit }, erstellt: `${o?.ort ?? ''}${o?.ort ? ', ' : ''}${r.erstellt}` };
    const s = await getPublicSettings();
    return { d, html: abrechnungHtml(d, (s['org.color'] as string) ?? undefined), datei: `Nebenkostenabrechnung_${r.jahr}_${r.einheit}.pdf` };
  }
  app.get('/abrechnungen/:id/pdf', { preHandler: requireAuth() }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    // „Meine Wohnung“ genügt nur für die verschickte Abrechnung des eigenen Mietverhältnisses
    if (!can(req, P.display)) {
      const [a] = await sql`select e.objekt_id, a.vertrag_id, a.versendet_am from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id where a.id = ${id}`;
      const w = a && can(req, MEINE) ? await wohnungen(req, a.objekt_id as number) : null;
      if (!a?.versendet_am || !eigeneVertraege(w).includes(a.vertrag_id as number)) throw new BusinessError('Keine Berechtigung.', 403);
    }
    const { pdf, datei } = await dokument(id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${datei}"`).send(pdf);
  });
  /** ein früherer Versand, auch wenn die Abrechnung inzwischen wieder geöffnet wurde */
  app.get('/abrechnung/versand/:id/pdf', { preHandler: requireAuth(P.display) }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [v] = await sql`select jahr, pdf from miete.abrechnung_versand where id = ${id}`;
    if (!v?.pdf) throw new BusinessError('Dokument nicht gefunden.', 404);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="Nebenkostenabrechnung_${v.jahr}.pdf"`).send(v.pdf);
  });
  async function ablegen(req: FastifyRequest, id: number, pdf: Buffer) {
    const { d, datei } = await druck(id);
    const e = await kontextAblegen(await paperless(), K.abrechnung, 'miete', {
      jahr: String(d.jahr), mieter: d.mieter.name, einheit: d.mieter.einheit, ergebnis: d.ergebnis, objekt: d.objekt.bezeichnung,
      heute: tagHeute(), benutzer: benutzer(req),
    }, pdf, datei, { mime: 'application/pdf', benutzer: benutzer(req) });
    if (e.id) {
      await change(req, (tx) => tx`update miete.abrechnungen set paperless_id = ${e.id} where id = ${id}`);
      const [ort] = await sql`select e.objekt_id from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id
                                join miete.einheiten e on e.id = v.einheit_id where a.id = ${id}`;
      const w = ort ? await hausTagSetzen(await paperless(), e.id, ort.objekt_id as number) : null;
      if (w) e.warnungen.push(w);
    }
    return { id: e.id, warnungen: e.warnungen, text: e.id ? `In Paperless abgelegt (Dokument ${e.id}).` : 'An Paperless übergeben – die Verarbeitung läuft noch.' };
  }
  app.post('/abrechnungen/:id/paperless', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    return ablegen(req, id, (await dokument(id)).pdf);
  });
}
