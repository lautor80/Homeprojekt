import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { eingerichtet, verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { ImmichError } from '../../../../server/src/lib/immich.js';
import { immichLesen } from '../immich.js';
import { linkPruefen } from '../vorstand/format.js';
import { DB } from '../verein.js';
import {
  aendern, anlegen, ausSpielberichtAnlegen, ausTerminAnlegen, beitragLesen, bildAendern, bildHinzufuegen, bildInhalt, bildLoeschen, bildVerschieben, cfgLesen, cfgSetzen,
  einreichen, facebookBereit, freigeben, IG_BILD_PFAD, igBildLesen, kanaeleVorgabe, liste, loeschen, personenAuswahl, uebertragen, ueberarbeiten, vorlagenAuswahl, wpJahr, zurueckgeben, zuruecknehmen, type Wer,
} from './logik.js';
import { BILD_MAX_BYTES, fbText, igText, immichFotoId, KANAELE, KANAELE_FERTIG, KANAL_TEXT, KANAL_TEXT_MAX, P_PUB, TEXT_MAX, TITEL_MAX, vierAugen, wpText, wpVorschau, ZUORDNUNG_KEYS, zuordnungGueltig, type Zuordnung } from './regeln.js';
import { BildFehler, fuerBeitrag } from './instagram-bild.js';
import { kategorienLesen, V_WORDPRESS, WpFehler } from './wordpress.js';

/**
 * Mitglieder → Veröffentlichen (Issue 697–699): Beiträge für Homepage (WordPress), Facebook-Seite und Instagram.
 *
 *  - tco.veroeffentlichen:display    Beiträge ansehen
 *  - tco.veroeffentlichen:edit       Beiträge schreiben, Bilder und Bildrechte pflegen, zur Freigabe einreichen
 *  - tco.veroeffentlichen:freigeben  freigeben (nie den eigenen Beitrag), zurückgeben, übertragen, zurücknehmen, Einstellungen
 */
export { P_PUB };

/** Hinweise gelungener Übertragungen (z. B. fehlendes Jahres-Schlagwort in WordPress) an die Meldung hängen */
const mitHinweisen = (meldung: string, ergebnisse: { hinweis?: string }[]) => [meldung, ...ergebnisse.flatMap((e) => e.hinweis ? [e.hinweis] : [])].join(' ');
const wer = (req: FastifyRequest): Wer => ({ name: req.user?.displayName || req.user?.username || 'unbekannt', id: req.user?.id ?? null });
const nr = z.coerce.number().int().positive();
const pId = z.object({ id: nr });
const pBild = z.object({ id: nr, bid: nr });

const linkZ = z.union([z.string().trim().max(500), z.null()]).optional().transform((v, ctx) => {
  if (!v) return null;
  const url = linkPruefen(v);
  if (!url) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Bitte eine gültige Adresse angeben (https://…).' });
  return url;
});
const zeitZ = z.union([z.string().datetime({ offset: true }), z.literal(''), z.null()]).optional().transform((v) => v || null);
const katZ = z.array(nr).max(50).transform((l) => [...new Set(l)]);
const kanalZ = z.object({
  kanal: z.enum(KANAELE), aktiv: z.boolean(),
  text: z.string().max(KANAL_TEXT_MAX, 'Der Text für den Kanal darf höchstens 2.200 Zeichen lang sein.').nullish().transform((v) => v?.trim() || null),
  // null = automatisch nach der Zuordnung in den Einstellungen
  kategorien: katZ.nullish().transform((v) => v ?? null),
});
const eingabeZ = z.object({
  titel: z.string().trim().max(TITEL_MAX, `Der Titel darf höchstens ${TITEL_MAX} Zeichen lang sein.`).default(''),
  text: z.string().max(TEXT_MAX, 'Der Text ist zu lang.').default(''),
  link: linkZ, geplant_am: zeitZ,
  kanaele: z.array(kanalZ).max(KANAELE.length).default([])
    .refine((l) => new Set(l.map((x) => x.kanal)).size === l.length, 'Jeden Kanal nur einmal angeben.'),
});

function bildart(b: Buffer): string | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/**
 * JPEG ohne Kamera- und Ortsdaten: die Segmente APP1 (EXIF, XMP) und APP13 (IPTC) vor den Bilddaten fallen weg.
 * Der Browser verkleinert die Bilder ohnehin über eine Zeichenfläche (dabei entfallen die Daten schon) – das hier ist die
 * Absicherung im Server, falls ein Bild unverändert ankommt.
 */
export function ohneMetadaten(b: Buffer): Buffer {
  if (!(b.length > 3 && b[0] === 0xff && b[1] === 0xd8)) return b;
  const teile: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marke = b[i + 1];
    if (marke === 0xda) break; // Beginn der Bilddaten
    const laenge = b.readUInt16BE(i + 2);
    if (laenge < 2 || i + 2 + laenge > b.length) break;
    if (marke !== 0xe1 && marke !== 0xed) teile.push(b.subarray(i, i + 2 + laenge));
    i += 2 + laenge;
  }
  teile.push(b.subarray(i));
  return Buffer.concat(teile);
}

/** auf 1080 Pixel Breite; ein Bild, das sich nicht umrechnen lässt, bleibt, wie es ist */
function verkleinert(inhalt: Buffer, mime: string): { inhalt: Buffer; mime: string } {
  try { return fuerBeitrag(inhalt, mime); } catch (e) { if (e instanceof BildFehler) return { inhalt, mime }; throw e; }
}

export async function veroeffentlichenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_PUB.display) };
  const pflege = { preHandler: requireAuth(P_PUB.edit) };
  const frei = { preHandler: requireAuth(P_PUB.freigeben) };

  const voll = async (req: FastifyRequest, id: number) => {
    const b = await beitragLesen(DB, id);
    // aus einem Termin: das Album der Veranstaltung in Immich, die Auswahl „Aus Immich“ öffnet es zuerst
    const [ev] = b.herkunft === 'TERMIN' && b.herkunft_id ? await DB`select immich_album from tco.kal_events where id = ${b.herkunft_id}` : [];
    return {
      ...b, immich_album: (ev?.immich_album as string | null) ?? null,
      // Text wie auf der Homepage (gesicherter Stand); Bilder, Kopfband und Kachel setzt die Vorschau darum herum
      html: wpVorschau(wpText(b.text)), jahr: wpJahr(b.veroeffentlicht_am ? new Date(b.veroeffentlicht_am) : new Date()),
      // Text, wie er (mit dem gesicherten Stand) auf Facebook steht – dort gibt es keine Formatierung
      facebook_text: fbText(b, b.kanaele.find((k) => k.kanal === 'FACEBOOK')?.text, b.bilder.length > 0),
      // Bildunterschrift auf Instagram (ohne Formatierung, Link als Hinweis auf die Bio)
      instagram_text: igText(b, b.kanaele.find((k) => k.kanal === 'INSTAGRAM')?.text),
      darf: {
        edit: can(req, P_PUB.edit),
        freigeben: can(req, P_PUB.freigeben),
        // Vier-Augen-Prinzip: Grund, warum dieser Benutzer nicht freigeben darf (null = darf)
        freigabe_grund: can(req, P_PUB.freigeben) ? vierAugen(b, req.user?.id) : 'Für die Freigabe fehlt die Berechtigung.',
      },
    };
  };

  app.get('/veroeffentlichen', lesen, async (req) => {
    const wp = await verbindungLesen(V_WORDPRESS);
    return {
      liste: await liste(DB), cfg: await cfgLesen(DB), kanaele_fertig: KANAELE_FERTIG, wordpress: eingerichtet(wp), facebook: await facebookBereit(), immich: !!(await immichLesen()),
      darf: { edit: can(req, P_PUB.edit), freigeben: can(req, P_PUB.freigeben), schnittstellen: can(req, 'core.settings:edit') },
    };
  });

  /** Kategorien der Homepage, frisch aus WordPress, mit der gültigen Zuordnung (gesichert oder nach Namen vorgeschlagen) – leer, wenn nicht eingerichtet oder nicht erreichbar */
  app.get('/veroeffentlichen/kategorien', lesen, async () => {
    const v = await verbindungLesen(V_WORDPRESS);
    if (!eingerichtet(v)) return { kategorien: [], zuordnung: {}, hinweis: 'Die Homepage ist noch nicht eingerichtet (Administration → Schnittstellen → Homepage).' };
    try {
      const kategorien = await kategorienLesen(v);
      return { kategorien, zuordnung: zuordnungGueltig((await cfgLesen(DB)).wp_zuordnung, kategorien), hinweis: null };
    } catch (e) {
      return { kategorien: [], zuordnung: {}, hinweis: e instanceof WpFehler ? e.message : (e as Error).message };
    }
  });

  app.get('/veroeffentlichen/personen', pflege, async () => ({ personen: await personenAuswahl(DB) }));
  app.get('/veroeffentlichen/vorlagen', pflege, async () => vorlagenAuswahl(DB));

  app.put('/veroeffentlichen/einstellungen', frei, async (req) => {
    const d = z.object({ wp_status: z.enum(['draft', 'publish']), wp_zuordnung: z.partialRecord(z.enum(ZUORDNUNG_KEYS), katZ).optional() }).parse(req.body);
    // ohne Zuordnung (z. B. Homepage nicht erreichbar, Kategorien nicht geladen) bleibt die gesicherte stehen
    await change(req, async (tx) => cfgSetzen(tx, { wp_status: d.wp_status, wp_zuordnung: (d.wp_zuordnung as Zuordnung | undefined) ?? (await cfgLesen(tx)).wp_zuordnung }, wer(req)), { action: 'PUB_CFG' });
    return { text: 'Einstellungen gesichert.' };
  });

  // ---------------------------------------------------------------- Beitrag
  app.post('/veroeffentlichen', pflege, async (req) => {
    const d = z.object({ aus: z.enum(['FREI', 'TERMIN', 'SPIELBERICHT']).default('FREI'), id: nr.optional() }).parse(req.body ?? {});
    if (d.aus !== 'FREI' && !d.id) throw new BusinessError('Bitte die Vorlage wählen.');
    const vorgabe = await kanaeleVorgabe();
    const id = await change(req, (tx) => (d.aus === 'TERMIN' ? ausTerminAnlegen(tx, d.id!, wer(req))
      : d.aus === 'SPIELBERICHT' ? ausSpielberichtAnlegen(tx, d.id!, wer(req))
        : anlegen(tx, { titel: '', text: '', link: null, geplant_am: null, kanaele: vorgabe }, wer(req))), { action: 'PUB_ANLEGEN' });
    return { id };
  });

  app.get('/veroeffentlichen/:id', lesen, async (req) => voll(req, pId.parse(req.params).id));

  app.put('/veroeffentlichen/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const d = eingabeZ.parse(req.body);
    await change(req, (tx) => aendern(tx, id, d, wer(req)));
    return voll(req, id);
  });

  app.delete('/veroeffentlichen/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const titel = await change(req, (tx) => loeschen(tx, id), { action: 'PUB_LOESCHEN' });
    return { text: `„${titel}“ gelöscht.` };
  });

  // ---------------------------------------------------------------- Bilder
  app.post('/veroeffentlichen/:id/bilder', { ...pflege, bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ dateiname: z.string().trim().min(1).max(150), data: z.string().min(1) }).parse(req.body);
    const roh = Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64');
    const art = bildart(roh);
    if (!art) throw new BusinessError('Es gehen nur Bilder (JPG, PNG, WebP).');
    const { inhalt, mime } = verkleinert(art === 'image/jpeg' ? ohneMetadaten(roh) : roh, art);
    if (inhalt.length > BILD_MAX_BYTES) throw new BusinessError(`Das Bild ist zu groß (höchstens ${BILD_MAX_BYTES / 1024 / 1024} MB).`);
    const dateiname = d.dateiname.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    await change(req, (tx) => bildHinzufuegen(tx, id, { dateiname, mime, inhalt }, wer(req)));
    return voll(req, id);
  });

  /**
   * Bild aus Immich übernehmen: Link auf das Foto (oder dessen Kennung). Das Portal holt die verkleinerte Fassung über die
   * Schnittstelle „Immich“ und speichert sie wie ein hochgeladenes Bild – der Beitrag hängt danach nicht mehr an Immich.
   */
  app.post('/veroeffentlichen/:id/bilder/immich', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const { link } = z.object({ link: z.string().trim().min(1, 'Bitte den Link auf das Foto einfügen.').max(500) }).parse(req.body);
    const foto = immichFotoId(link);
    if (!foto) throw new BusinessError('In dem Link steckt kein einzelnes Foto. Bitte das Foto in Immich öffnen und die Adresse aus dem Browser kopieren (…/photos/…).');
    const z0 = await immichLesen();
    if (!z0) throw new BusinessError('Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).');
    let bild: { inhalt: Buffer; mime: string }, info: { dateiname: string; art: string };
    try {
      info = await z0.immich.info(foto);
      if (info.art && info.art !== 'IMAGE') throw new BusinessError('Das ist in Immich kein Foto (z. B. ein Video).');
      bild = await z0.immich.vorschau(foto);
    } catch (e) {
      if (e instanceof ImmichError) {
        throw new BusinessError(e.status === 404 || e.status === 400 ? 'Dieses Foto findet der Immich-Zugang des Portals nicht. Es muss dem Benutzer des API-Schlüssels gehören oder mit ihm geteilt sein.' : e.message);
      }
      throw e;
    }
    const art = bildart(bild.inhalt);
    if (!art) throw new BusinessError('Immich hat kein verwendbares Bild geliefert (JPG, PNG oder WebP).');
    const { inhalt, mime } = verkleinert(art === 'image/jpeg' ? ohneMetadaten(bild.inhalt) : bild.inhalt, art);
    if (inhalt.length > BILD_MAX_BYTES) throw new BusinessError(`Das Bild ist zu groß (höchstens ${BILD_MAX_BYTES / 1024 / 1024} MB).`);
    const endung = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const dateiname = `${(info.dateiname || 'immich').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 140) || 'immich'}.${endung}`;
    await change(req, (tx) => bildHinzufuegen(tx, id, { dateiname, mime, inhalt, immich_id: foto }, wer(req)));
    return voll(req, id);
  });

  app.put('/veroeffentlichen/:id/bilder/:bid', pflege, async (req) => {
    const { id, bid } = pBild.parse(req.params);
    const d = z.object({
      alt: z.string().trim().max(300, 'Die Bildbeschreibung darf höchstens 300 Zeichen lang sein.').nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
      personen: z.boolean().nullable(), extern_ok: z.boolean().default(false), adrnrn: z.array(z.string().trim().min(1).max(20)).max(60).default([]),
    }).parse(req.body);
    await change(req, (tx) => bildAendern(tx, id, bid, d, wer(req)));
    return voll(req, id);
  });

  app.post('/veroeffentlichen/:id/bilder/:bid/verschieben', pflege, async (req) => {
    const { id, bid } = pBild.parse(req.params);
    const { richtung } = z.object({ richtung: z.union([z.literal(-1), z.literal(1)]) }).parse(req.body);
    await change(req, (tx) => bildVerschieben(tx, id, bid, richtung, wer(req)));
    return voll(req, id);
  });

  app.delete('/veroeffentlichen/:id/bilder/:bid', pflege, async (req) => {
    const { id, bid } = pBild.parse(req.params);
    await change(req, (tx) => bildLoeschen(tx, id, bid, wer(req)));
    return voll(req, id);
  });

  app.get('/veroeffentlichen/:id/bilder/:bid', lesen, async (req, reply) => {
    const { id, bid } = pBild.parse(req.params);
    const b = await bildInhalt(DB, id, bid);
    if (!b) throw new BusinessError('Dieses Bild gibt es nicht (mehr).', 404);
    return reply.type(b.mime).header('cache-control', 'private, max-age=3600').send(b.inhalt);
  });

  // ---------------------------------------------------------------- Ablauf
  app.post('/veroeffentlichen/:id/einreichen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => einreichen(tx, id, wer(req)), { action: 'PUB_EINREICHEN' });
    return { ...(await voll(req, id)), meldung: 'Zur Freigabe eingereicht.' };
  });

  app.post('/veroeffentlichen/:id/zurueckgeben', frei, async (req) => {
    const { id } = pId.parse(req.params);
    const { kommentar } = z.object({ kommentar: z.string({ error: 'Bitte einen Kommentar angeben.' }).trim().min(1, 'Bitte einen Kommentar angeben.').max(1000) }).parse(req.body ?? {});
    await change(req, (tx) => zurueckgeben(tx, id, kommentar, wer(req)), { action: 'PUB_ZURUECKGEBEN', reason: kommentar.slice(0, 500) });
    return { ...(await voll(req, id)), meldung: 'Zurückgegeben.' };
  });

  /** Freigeben (Vier-Augen-Prinzip) – ohne Zeitpunkt in der Zukunft wird gleich übertragen */
  app.post('/veroeffentlichen/:id/freigeben', frei, async (req) => {
    const { id } = pId.parse(req.params);
    const art = await change(req, (tx) => freigeben(tx, id, wer(req)), { action: 'PUB_FREIGEBEN' });
    if (art === 'GEPLANT') return { ...(await voll(req, id)), meldung: 'Freigegeben – wird zum geplanten Zeitpunkt veröffentlicht.', ergebnisse: [] };
    const ergebnisse = await uebertragen(DB, id, wer(req).name);
    const fehler = ergebnisse.filter((e) => !e.ok);
    const meldung = !fehler.length ? `Freigegeben und ${ergebnisse.map((e) => e.text).join(', ') || 'übertragen'}.`
      : fehler.length === ergebnisse.length ? `Freigegeben, aber nicht übertragen: ${fehler.map((e) => e.text).join(' ')}`
        : `Freigegeben und ${ergebnisse.filter((e) => e.ok).map((e) => e.text).join(', ')}. Nicht übertragen: ${fehler.map((e) => `${KANAL_TEXT[e.kanal]} – ${e.text}`).join(' ')}`;
    return { ...(await voll(req, id)), ergebnisse, meldung: mitHinweisen(meldung, ergebnisse) };
  });

  /** Fehlgeschlagene Übertragung nachholen bzw. den Stand erneut übertragen (nur freigegebene Beiträge) */
  app.post('/veroeffentlichen/:id/uebertragen', frei, async (req) => {
    const { id } = pId.parse(req.params);
    const b = await beitragLesen(DB, id);
    if (b.status !== 'VEROEFFENTLICHT') throw new BusinessError('Erneut übertragen geht nur bei veröffentlichten Beiträgen.', 409);
    const ergebnisse = await uebertragen(DB, id, wer(req).name);
    const fehler = ergebnisse.filter((e) => !e.ok);
    return { ...(await voll(req, id)), ergebnisse, meldung: mitHinweisen(fehler.length ? fehler.map((e) => e.text).join(' ') : 'Übertragen.', ergebnisse) };
  });

  app.post('/veroeffentlichen/:id/ueberarbeiten', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => ueberarbeiten(tx, id, wer(req)), { action: 'PUB_UEBERARBEITEN' });
    return { ...(await voll(req, id)), meldung: 'Der Beitrag ist wieder ein Entwurf – nach dem Ändern erneut einreichen.' };
  });

  app.post('/veroeffentlichen/:id/zuruecknehmen', frei, async (req) => {
    const { id } = pId.parse(req.params);
    const { kanal } = z.object({ kanal: z.enum(KANAELE) }).parse(req.body);
    await zuruecknehmen(DB, id, kanal, wer(req).name);
    return {
      ...(await voll(req, id)),
      meldung: kanal === 'FACEBOOK' ? 'Zurückgenommen (bei Facebook gelöscht).' : kanal === 'INSTAGRAM' ? 'Zurückgenommen (bei Instagram gelöscht).' : 'Zurückgenommen (in WordPress im Papierkorb).',
    };
  });

  /**
   * Für Instagram aufbereitetes Bild – öffentlich, weil Instagram es selbst aus dem Internet lädt. Nur über den nicht
   * erratbaren Schlüssel, nur für freigegebene Beiträge, nur bis zur Übertragung (spätestens 7 Tage).
   */
  app.get(`${IG_BILD_PFAD.replace('/api/m/tco', '')}/:datei`, async (req, reply) => {
    const { datei } = z.object({ datei: z.string().regex(/^[0-9a-f]{48}\.jpg$/) }).parse(req.params);
    const inhalt = await igBildLesen(DB, datei.slice(0, 48));
    if (!inhalt) return reply.code(404).send({ message: 'Dieses Bild gibt es nicht (mehr).' });
    return reply.type('image/jpeg').header('cache-control', 'no-store').send(inhalt);
  });
}
