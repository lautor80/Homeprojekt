import fs from 'node:fs';
import path from 'node:path';
import { sql, type Tx } from '../../../server/src/db.js';
import { APP_ROOT } from '../../../server/src/config.js';
import { Paperless, paperlessKonfiguriert } from '../../../server/src/lib/paperless.js';
import { istDruckbaresBild } from '../../../server/src/lib/pdfdoc.js';
import { authHeader, paperlessZugang, verbindungLesen } from '../../../server/src/lib/verbindungen.js';
import { absenderListe, mailVerbindung } from '../../../server/src/lib/mail.js';

export type Db = Tx;
export const DB = sql as unknown as Tx;

export interface Verein {
  name: string;
  strasse: string | null;
  plz_ort: string | null;
  iban: string | null;
  bic: string | null;
  bank: string | null;
  steuernr: string | null;
  ansprechpartner: string | null;
  email: string | null;
  zahlungsziel_tage: number;
  logo: string | null;
  /** aus der zentralen Anbindung „paperless“ (Administration → Schnittstellen), nur lesend */
  paperless_url: string | null;
  paperless_token: string | null;
  /** Adresse für Freigabelinks (Einstellung der Anbindung „paperless“), nur lesend */
  paperless_freigabe_url: string | null;
  /** aus der zentralen Anbindung „mail“ (Administration → Schnittstellen), nur lesend */
  n8n_mail_url: string | null;
  n8n_mail_key: string | null;
  /** Ersatzabsender je Anwendung (Einstellungen der Anbindung „mail“), nur lesend */
  mail_absender: { anwendung: string; email: string; name?: string | null; antwort_an?: string | null }[];
  /** n8n-Webhooks der Importe aus den zentralen Anbindungen tco.ep3 / tco.stunden / tco.ferien, nur lesend (…_auth = Authorization-Header) */
  n8n_ep3_url: string | null;
  n8n_ep3_auth: string | null;
  n8n_stunden_url: string | null;
  n8n_ferien_url: string | null;
  n8n_stunden_auth: string | null;
  n8n_ferien_auth: string | null;
  n8n_stunden_user: string | null;
  n8n_ep3_user: string | null;
  halle_stichtag: string;
  halle_ausschluss: string;
  halle_plaetze: string;
  /** Sammelversand als Job (Issue 680): Mindestbetrag je Empfänger, Probelauf, Adresse des gewählten Absenders */
  halle_versand_mindestbetrag: number;
  halle_versand_pruefen: boolean;
  halle_versand_absender: string;
  /** Altersgrenze in Wochen: älteste Rechnung so alt → auch unter dem Mindestbetrag versenden (0 = aus) */
  halle_versand_wochen: number;
  /** Produkt, das beim Übernehmen eines Spieltags der Winterhallenrunde vorbelegt wird (leer = keines) */
  halle_spieltag_produkt: string;
  fi_bankkonten: string;
  fi_manuell_konten: string;
  fi_beleg_typen: string;
  fi_beleg_pfad: string;
  fi_feld_beleg: string;
  fi_feld_betrag: string;
  fi_feld_sap: string;
  ch_konto_einnahmen: string;
  ch_konto_ware: string;
  ch_reinigung: number;
  ch_provision: number;
  ch_wirt: string;
  ch_feld_json: string;
  /** Clubhaus: Kartenzahlungen zählen ab diesem Monat (JJJJ-MM) im Monat des Zahlungstags */
  ch_zahlungstag_ab: string | null;
  /** Ansprechpartner-Zeilen für die Mitglieder-Mailtexte */
  mg_ansprechpartner: string;
  /** LSVS-Bestandsmeldung (Kopf der DOSB-Austauschdatei) */
  lsvs_vereinsnr: string | null;
  lsvs_ansprechpartner: string;
  lsvs_fachverband: string;
  lsvs_schluessel: string;
}

/** Komma-Liste aus den Einstellungen */
export const liste = (s: string | null | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

export async function vereinLesen(db: Db = DB): Promise<Verein> {
  const [v] = await db`select * from tco.verein where id = 1`;
  const pl = await paperlessZugang('tco', db);
  const mail = await mailVerbindung(db);
  const [ep3, stunden, ferien] = await Promise.all([verbindungLesen('tco.ep3', db), verbindungLesen('tco.stunden', db), verbindungLesen('tco.ferien', db)]);
  return {
    ...(v as unknown as Verein), halle_versand_mindestbetrag: Number(v?.halle_versand_mindestbetrag ?? 20), paperless_url: pl.url, paperless_token: pl.token, paperless_freigabe_url: pl.freigabeUrl,
    n8n_mail_url: mail.url || null, n8n_mail_key: mail.auth_art === 'header' ? mail.geheimnis : null, mail_absender: absenderListe(mail),
    n8n_ep3_url: ep3.url || null, n8n_ep3_auth: authHeader(ep3).Authorization ?? null, n8n_ep3_user: ep3.auth_user,
    n8n_stunden_url: stunden.url || null, n8n_stunden_auth: authHeader(stunden).Authorization ?? null, n8n_stunden_user: stunden.auth_user,
    n8n_ferien_url: ferien.url || null, n8n_ferien_auth: authHeader(ferien).Authorization ?? null,
  };
}

export const plAktiv = (v: Verein) => paperlessKonfiguriert({ url: v.paperless_url, token: v.paperless_token });

export function paperless(v: Verein): Paperless {
  return new Paperless({ url: v.paperless_url, token: v.paperless_token, freigabeUrl: v.paperless_freigabe_url });
}

const ASSETS = path.join(APP_ROOT, 'modules', 'tco', 'server', 'assets');
const assetCache = new Map<string, Buffer>();
export function asset(name: string): Buffer {
  let b = assetCache.get(name);
  if (!b) {
    b = fs.readFileSync(path.join(ASSETS, name));
    assetCache.set(name, b);
  }
  return b;
}

/**
 * Logo für Ausdrucke: hinterlegtes Logo, sofern druckbar (PNG/JPEG), sonst das weiße TCO-Logo für das orange Kopfband.
 * Ein aus SAP übernommenes BMP-Logo ließ der PDF-Baustein stillschweigend weg – die Drucke hatten dann gar kein Logo.
 */
export function logoWeiss(v: Pick<Verein, 'logo'>): Buffer | string {
  return istDruckbaresBild(v.logo) ? v.logo : asset('logo_weiss.png');
}
