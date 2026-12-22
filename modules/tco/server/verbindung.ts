import { heute } from './format.js';
import { qualifizierungAuftrag } from './upload/qualifizierung-auftrag.js';
import { wpPruefen } from './veroeffentlichen/wordpress.js';
import { FB_ADRESSE, FB_VERSION, fbEinstellungen, fbPruefen } from './veroeffentlichen/facebook.js';
import { igPruefen } from './veroeffentlichen/instagram.js';
import { IMMICH_VERBINDUNG } from './immich.js';
import { authHeader, paperlessDef, type Verbindung, type VerbindungDef } from '../../../server/src/lib/verbindungen.js';

/**
 * Anbindungen des Vereinsmoduls (Administration → Schnittstellen): n8n-Webhooks für Importe. Zugangsdaten zu Nextcloud oder
 * EP3 liegen in den n8n-Workflows; hier steht nur die Anmeldung am jeweiligen Webhook (Basic Auth wie in SM59).
 * Die Verbindungstests rufen die lesenden Endpunkte wirklich auf, übernehmen aber nichts.
 * Dazu das Paperless des Vereins (je Bereich ein eigenes, #232 S5). Den Mailversand meldet der Kern.
 */

import { ROUTEN_VERBINDUNG } from './kalender/route.js';
import { bankEinstellungenPruefen } from './fi/bank-einstellungen.js';
export const V_EP3 = 'tco.ep3';
export const V_STUNDEN = 'tco.stunden';
export const V_FERIEN = 'tco.ferien';
// der eine Zugang des Portals zur Nextcloud (#232, S2 – server/src/lib/nextcloud.ts); bisher eigene Anbindung „tco.nextcloud“
export const V_NEXTCLOUD = 'nextcloud';
export const V_MAILABRUF = 'tco.mailabruf';
export const V_QUALIFIZIERUNG = 'tco.qualifizierung';

async function abrufen(url: string, init: RequestInit, timeout = 30_000): Promise<{ res: Response; text: string }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
  return { res, text: await res.text() };
}

function httpFehler(status: number, text: string, mitAnmeldung: boolean): string {
  if (status === 401 || status === 403) {
    return mitAnmeldung ? 'Anmeldung abgelehnt – die Zugangsdaten stimmen nicht mit dem Webhook in n8n überein.'
      : 'Der Webhook verlangt eine Anmeldung – bitte die Zugangsdaten eintragen.';
  }
  if (status === 404) return 'Webhook nicht gefunden – ist der Workflow in n8n aktiv und die URL (Production-URL, nicht /webhook-test/) richtig?';
  return `HTTP ${status}: ${text.replace(/\s+/g, ' ').slice(0, 200)}`;
}

const mitAnmeldung = (v: Verbindung) => v.auth_art !== 'keine' && !!v.geheimnis;

/**
 * Dokumenteneingang: n8n-Workflow „TCO Maileingang“ sofort starten (Webhook „Alle Mails jetzt“). n8n liest dann alle Mails
 * im Posteingang und liefert sie erneut; der Aufruf kehrt sofort zurück, die Verarbeitung läuft in n8n weiter.
 */
export async function mailabrufAnstossen(v: Verbindung, quelle: string): Promise<string> {
  const { res, text } = await abrufen(v.url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(v) }, body: JSON.stringify({ quelle, alle: true }),
  });
  if (!res.ok) throw new Error(httpFehler(res.status, text, mitAnmeldung(v)));
  return 'n8n liest den Posteingang jetzt ein; neue und bisher regellose E-Mails erscheinen in wenigen Minuten.';
}

/**
 * Paperless-Qualifizierung: n8n-Workflow „TCO Paperless Qualifizierung“ für ein Dokument sofort starten (Betrag, Ausstellungsdatum,
 * ggf. Titel/Korrespondent per Bildanalyse). n8n füllt nur leere Felder; `erneut` analysiert auch Dokumente mit gesetzter DOKID.
 * Der Webhook antwortet sofort, die Analyse läuft in n8n weiter.
 */
export async function qualifizierungAnstossen(v: Verbindung, dokumentId: number, erneut: boolean, quelle: string): Promise<string> {
  const { res, text } = await abrufen(v.url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(v) }, body: JSON.stringify(qualifizierungAuftrag(dokumentId, erneut, quelle)),
  }, 15_000);
  if (!res.ok) throw new Error(httpFehler(res.status, text, mitAnmeldung(v)));
  return `Paperless-Qualifizierung für Dokument ${dokumentId} gestartet – Betrag und Datum stehen in der Regel nach weniger als einer Minute im Dokument.`;
}

export const TCO_VERBINDUNGEN: VerbindungDef[] = [
  // Vereinskalender, Anfahrt: Strecke und Fahrzeit vom Clubhaus zum Spielort
  ROUTEN_VERBINDUNG,
  // eigener Paperless-Zugang des Vereins (#232, S5) – der bisherige gemeinsame Zugang „paperless“ bleibt hier bestehen
  paperlessDef('tco', 'TC Oberthal'),
  // Fotoverwaltung: Ablage der in Folien hochgeladenen Bilder (immich.ts)
  IMMICH_VERBINDUNG,
  {
    id: 'tco.wordpress', text: 'Homepage (WordPress)', reiter: 'Homepage',
    beschreibung: 'Beiträge aus der App „Veröffentlichen“ auf die Vereinshomepage übertragen (WordPress-REST-Schnittstelle, kein Plugin nötig). '
      + 'In WordPress einen eigenen Benutzer mit der Rolle „Autor“ anlegen und in dessen Profil ein Anwendungspasswort erzeugen (Benutzer → Profil → Anwendungspasswörter). '
      + 'Der Test meldet sich an und liest die Kategorien, legt aber nichts an.',
    auth: ['basic'],
    felder: { url: 'Adresse der Homepage (z. B. https://www.tc-oberthal.de)', auth_user: 'WordPress-Benutzer', geheimnis: 'Anwendungspasswort' },
    pruefen: wpPruefen,
  },
  {
    id: 'tco.facebook', text: 'Facebook-Seite und Instagram', reiter: 'Facebook',
    beschreibung: 'Beiträge aus der App „Veröffentlichen“ auf die Facebook-Seite und das Instagram-Konto des Vereins übertragen (Graph-Schnittstelle von Meta). '
      + 'Nötig sind eine eigene Meta-App (developers.facebook.com, kostenlos) und daraus ein dauerhafter Seiten-Token mit den Rechten '
      + 'pages_manage_posts, pages_read_engagement und pages_show_list, für Instagram zusätzlich instagram_basic und instagram_content_publish – '
      + 'die Schritte stehen in der Dokumentation „Veröffentlichen“. Instagram braucht ein Business-Konto, das mit der Facebook-Seite verknüpft ist. '
      + 'Der Test meldet sich an, prüft, ob der Token zur Seite gehört, und sucht das Instagram-Konto, legt aber nichts an. Das Portal prüft den Zugang täglich und meldet im Arbeitsvorrat, wenn er abläuft.',
    auth: ['token'],
    felder: { url: `Adresse der Schnittstelle (${FB_ADRESSE})`, geheimnis: 'Seiten-Token (Page Access Token)' },
    zusatz: [
      { key: 'seite', text: 'Kennung der Facebook-Seite (Seiten-ID, nur Ziffern)', platzhalter: 'z. B. 100064812345678' },
      { key: 'version', text: 'Version der Schnittstelle', platzhalter: FB_VERSION },
      { key: 'instagram', text: 'Kennung des Instagram-Kontos (leer = das mit der Seite verknüpfte Konto)', platzhalter: 'z. B. 17841400000000000' },
    ],
    einstellungen: fbEinstellungen,
    // Facebook entscheidet über „in Ordnung“; Instagram ist ein Zusatz und nur nötig, wenn Beiträge dorthin gehen
    pruefen: async (v) => {
      const fb = await fbPruefen(v);
      if (!fb.ok) return fb;
      const ig = await igPruefen(v);
      return { ok: true, text: `${fb.text} ${ig.ok ? ig.text : `${ig.text} (nur nötig, wenn Beiträge auch zu Instagram gehen)`}` };
    },
  },
  {
    id: V_STUNDEN, text: 'Rückmeldungen Jugendtraining (n8n)', reiter: 'Trainerstunden',
    beschreibung: 'Liest die Stundenrückmeldungen der Trainer aus Nextcloud über den n8n-Webhook TCO_N8N_STUNDEN. Anmeldung am Webhook mit Benutzer und Passwort, sofern n8n sie verlangt.',
    auth: ['basic', 'header', 'keine'],
    felder: { url: 'Webhook-URL (z. B. http://n8n:5678/webhook/TCO_N8N_STUNDEN)' },
    pruefen: async (v) => {
      if (!v.url) return { ok: false, text: 'Webhook-URL fehlt.' };
      const u = new URL(v.url);
      u.searchParams.set('format', 'csv');
      const { res, text } = await abrufen(u.toString(), { headers: authHeader(v) });
      if (!res.ok) return { ok: false, text: httpFehler(res.status, text, mitAnmeldung(v)) };
      const zeilen = /^\s*\{/.test(text)
        ? (() => { try { return (JSON.parse(text).rueckmeldungen ?? []).length as number; } catch { return -1; } })()
        : Math.max(0, text.replace(/\r/g, '').trim().split('\n').length - 1);
      if (zeilen < 0) return { ok: false, text: 'Verbunden, aber die Antwort ist nicht lesbar.' };
      return { ok: true, text: `Verbunden: ${zeilen} Rückmeldung(en) aus Nextcloud gelesen (nichts übernommen).` };
    },
  },
  {
    id: V_FERIEN, text: 'Schulferien Saarland (n8n)', reiter: 'Schulferien',
    beschreibung: 'Ferien und Feiertage je Jahr über den n8n-Webhook ferien-saarland. Anmeldung wie bei den Rückmeldungen.',
    auth: ['basic', 'header', 'keine'],
    felder: { url: 'Webhook-URL (z. B. http://n8n:5678/webhook/ferien-saarland)' },
    pruefen: async (v) => {
      if (!v.url) return { ok: false, text: 'Webhook-URL fehlt.' };
      const u = new URL(v.url);
      const jahr = heute().slice(0, 4);
      u.searchParams.set('jahr', jahr);
      const { res, text } = await abrufen(u.toString(), { headers: authHeader(v) });
      if (!res.ok) return { ok: false, text: httpFehler(res.status, text, mitAnmeldung(v)) };
      try {
        const j = JSON.parse(text) as { ferientage?: unknown[]; feiertage?: unknown[]; fehler?: string };
        if (j.fehler) return { ok: false, text: j.fehler };
        return { ok: true, text: `Verbunden: ${j.ferientage?.length ?? 0} Ferientage und ${j.feiertage?.length ?? 0} Feiertage für ${jahr}.` };
      } catch { return { ok: false, text: 'Verbunden, aber die Antwort ist kein JSON.' }; }
    },
  },
  {
    id: V_EP3, text: 'EP3-Export Hallenbuchungen (n8n)', reiter: 'EP3',
    beschreibung: 'Übernahme der Hallenbuchungen und Kunden aus dem EP3-Buchungssystem über n8n. Der Test ruft den Export ab, übernimmt aber nichts.',
    auth: ['keine', 'basic', 'header'],
    felder: { url: 'Webhook-URL' },
    pruefen: async (v) => {
      if (!v.url) return { ok: false, text: 'Webhook-URL fehlt.' };
      const { res, text } = await abrufen(v.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(v) },
        body: JSON.stringify({ quelle: 'Verbindungstest Portal', test: true }),
      }, 120_000);
      if (!res.ok) return { ok: false, text: httpFehler(res.status, text, mitAnmeldung(v)) };
      try {
        const j = JSON.parse(text) as Record<string, string>;
        const n = (s?: string) => (s ? Math.max(0, s.trim().split('\n').length - 1) : 0);
        if (!j.bookings_csv && !j.kunden_csv) return { ok: false, text: 'Verbunden, aber n8n hat keine EP3-Daten geliefert.' };
        const kopf = (j.bookings_csv ?? '').split('\n')[0].split(/[;,]/).map((x) => x.trim().replace(/"/g, '').toUpperCase());
        const platz = ['PLATZ', 'SQUARE', 'SQUARE_NAME', 'COURT', 'SNAME', 'SID'].find((x) => kopf.includes(x));
        return {
          ok: true,
          text: `Verbunden: ${n(j.bookings_csv)} Buchungen, ${n(j.kunden_csv)} Kunden geliefert (nichts übernommen). `
            + (platz ? `Platz kommt aus Spalte ${platz}.` : `Achtung: keine Platzspalte im Export (Spalten: ${kopf.join(', ')}) – Sommer-Abos gelten als Außenplatz.`),
        };
      } catch { return { ok: false, text: 'Verbunden, aber die Antwort ist kein JSON.' }; }
    },
  },
  {
    id: V_MAILABRUF, text: 'Maileingang jetzt abrufen (n8n)', reiter: 'E-Mail',
    beschreibung: 'Startet im Dokumenteneingang über „Posteingang abrufen“ den n8n-Workflow „TCO Maileingang“ (Webhook-Knoten „Alle Mails jetzt (Webhook)“, '
      + 'Production-URL …/webhook/tco-dokumenteneingang-alle). Anmeldung am Webhook per Header, z. B. Name Authorization, Wert „Bearer <geheimer Wert>“ – '
      + 'derselbe Wert wie in den Header-Auth-Zugangsdaten des Webhook-Knotens. Ohne Verbindungstest, weil jeder Aufruf den Abruf wirklich startet.',
    auth: ['header', 'basic', 'keine'],
    header_name: 'Authorization',
    felder: { url: 'Webhook-URL (z. B. http://n8n:5678/webhook/tco-dokumenteneingang-alle)' },
  },
  {
    id: V_QUALIFIZIERUNG, text: 'Paperless-Qualifizierung (n8n)', reiter: 'Paperless',
    beschreibung: 'Startet direkt nach jedem Dokumenten-Upload den n8n-Workflow „TCO Paperless Qualifizierung“ für das neue Dokument (Betrag, Ausstellungsdatum per Bildanalyse) '
      + '– unabhängig davon, ob der Paperless-Workflow „Dokument hinzugefügt“ eingerichtet ist; ebenso der Knopf „Betrag ermitteln“ in den Zahlungsdaten. '
      + 'Production-URL …/webhook/tco-paperless-qualifizieren; Anmeldung per Header, Name Authorization, Wert „Bearer <geheimer Wert>“ wie in den Zugangsdaten des Webhook-Knotens. '
      + 'Ohne Verbindungstest, weil jeder Aufruf eine Analyse startet.',
    auth: ['header', 'basic', 'keine'],
    header_name: 'Authorization',
    felder: { url: 'Webhook-URL (z. B. http://n8n:5678/webhook/tco-paperless-qualifizieren)' },
  },
  // Online-Zahlung (Echtzeit): Zugangsdaten der Anbieter – eingeschaltet und mit Konten versehen unter Einstellungen → Finanzen → Online-Zahlung
  {
    id: 'tco.sumup', text: 'SumUp (Online-Zahlung)', reiter: 'Online-Zahlung',
    beschreibung: 'SumUp Hosted Checkout: Karte, Apple Pay, Google Pay auf der Bezahlseite von SumUp. API-Schlüssel (sup_sk_…) aus dem SumUp-Konto → '
      + 'Entwickler → API-Schlüssel; für Tests den Schlüssel eines Test-Händlerkontos verwenden. Adresse leer lassen (https://api.sumup.com).',
    auth: ['header'], header_name: 'Authorization', standardUrl: 'https://api.sumup.com',
    felder: { url: 'Adresse der API (leer = https://api.sumup.com)', geheimnis: 'API-Schlüssel (sup_sk_…)', header_name: 'Header (Authorization)' },
    zusatz: [{ key: 'merchant_code', text: 'Händlercode (Merchant Code)', platzhalter: 'z. B. MC1234AB' }],
    pruefen: async (v) => {
      const { sumup } = await import('./zahlung/anbieter.js');
      try { return { ok: true, text: await sumup(v).pruefen() }; } catch (e) { return { ok: false, text: (e as Error).message }; }
    },
  },
  // Bank (FinTS): Umsätze und PDF-Auszüge abrufen, Sammelaufträge senden (fi/bankabruf.ts, docs/tco/bankabruf.md)
  {
    id: 'tco.bank1', text: 'Bankzugang 1 (FinTS)', reiter: 'Bank (FinTS)',
    beschreibung: 'Hauptbank des Vereins. Online-Banking-Zugang per FinTS (PIN/TAN): Adresse der Bank (z. B. Volksbanken https://fints1.atruvia.de/cgi-bin/hbciservlet, '
      + 'die genaue Adresse nennt die Bank), Bankleitzahl, Anmeldename (VR-NetKey oder Alias) und die '
      + 'bei der Deutschen Kreditwirtschaft (fints.org) registrierte Produkt-ID. PIN leer lassen = das Portal fragt bei jedem Abruf danach (dann kein automatischer Abruf); '
      + 'eingetragen wird sie verschlüsselt gespeichert. TAN-Verfahren und Konten: Finanzen → FI-Belege → Bankimport → Bankzugang.',
    auth: ['token'],
    felder: { url: 'FinTS-Adresse der Bank (https://…)', geheimnis: 'PIN (leer = bei jedem Abruf fragen)' },
    zusatz: [
      { key: 'blz', text: 'Bankleitzahl', platzhalter: '8 Ziffern' },
      { key: 'benutzer', text: 'Anmeldename (VR-NetKey, Alias, Legitimations-ID)' },
      { key: 'kunden_id', text: 'Kunden-ID (nur wenn abweichend vom Anmeldenamen)' },
      { key: 'produkt_id', text: 'FinTS-Produkt-ID (Registrierung fints.org)', platzhalter: 'z. B. 9FA6681DEC0CF3046BFC2F8A6' },
      { key: 'senden', text: 'Aufträge an die Bank senden (ja/nein)', platzhalter: 'leer = nein' },
    ],
    einstellungen: (e) => bankEinstellungenPruefen(e),
    pruefen: async (v) => {
      const { bankPruefen } = await import('./fi/bankabruf.js');
      try { return { ok: true, text: await bankPruefen(v) }; } catch (e) { return { ok: false, text: (e as Error).message }; }
    },
  },
  // Bank (FinTS): Umsätze und PDF-Auszüge abrufen, Sammelaufträge senden (fi/bankabruf.ts, docs/tco/bankabruf.md)
  {
    id: 'tco.bank2', text: 'Bankzugang 2 (FinTS)', reiter: 'Bank (FinTS)',
    beschreibung: 'Zweite Bank (optional). Online-Banking-Zugang per FinTS (PIN/TAN): Adresse der Bank (z. B. Volksbanken https://fints1.atruvia.de/cgi-bin/hbciservlet, '
      + 'die genaue Adresse nennt die Bank), Bankleitzahl, Anmeldename (VR-NetKey oder Alias) und die '
      + 'bei der Deutschen Kreditwirtschaft (fints.org) registrierte Produkt-ID. PIN leer lassen = das Portal fragt bei jedem Abruf danach (dann kein automatischer Abruf); '
      + 'eingetragen wird sie verschlüsselt gespeichert. TAN-Verfahren und Konten: Finanzen → FI-Belege → Bankimport → Bankzugang.',
    auth: ['token'],
    felder: { url: 'FinTS-Adresse der Bank (https://…)', geheimnis: 'PIN (leer = bei jedem Abruf fragen)' },
    zusatz: [
      { key: 'blz', text: 'Bankleitzahl', platzhalter: '8 Ziffern' },
      { key: 'benutzer', text: 'Anmeldename (VR-NetKey, Alias, Legitimations-ID)' },
      { key: 'kunden_id', text: 'Kunden-ID (nur wenn abweichend vom Anmeldenamen)' },
      { key: 'produkt_id', text: 'FinTS-Produkt-ID (Registrierung fints.org)', platzhalter: 'z. B. 9FA6681DEC0CF3046BFC2F8A6' },
      { key: 'senden', text: 'Aufträge an die Bank senden (ja/nein)', platzhalter: 'leer = nein' },
    ],
    einstellungen: (e) => bankEinstellungenPruefen(e),
    pruefen: async (v) => {
      const { bankPruefen } = await import('./fi/bankabruf.js');
      try { return { ok: true, text: await bankPruefen(v) }; } catch (e) { return { ok: false, text: (e as Error).message }; }
    },
  },
  {
    id: 'tco.paypal', text: 'PayPal (Online-Zahlung)', reiter: 'Online-Zahlung',
    beschreibung: 'PayPal Checkout (Orders v2): Client-ID und Secret einer REST-App aus developer.paypal.com. Adresse https://api-m.sandbox.paypal.com '
      + 'für Tests (Sandbox), https://api-m.paypal.com für echte Zahlungen.',
    auth: ['basic'],
    felder: { url: 'Adresse der API (Sandbox oder Live)', auth_user: 'Client-ID', geheimnis: 'Secret' },
    pruefen: async (v) => {
      const { paypal } = await import('./zahlung/anbieter.js');
      try { return { ok: true, text: await paypal(v).pruefen() }; } catch (e) { return { ok: false, text: (e as Error).message }; }
    },
  },
];
