/**
 * Spielerdaten (nuLiga): Mitgliederliste über das Browser-Skript holen statt die CSV-Datei von Hand herunter- und hochzuladen.
 *
 *   Portal „Aus nuLiga holen“ → Abruf mit Einmal-Schlüssel (2 h) in die Zwischenablage
 *   → nuLiga: Skript „Mitgliederliste ans Portal senden“ löst „Download Mitgliederdaten“ aus und schickt die CSV hierher
 *   → das offene Portal-Fenster holt die Datei ab und zeigt die übliche Vorschau; übernommen wird erst nach Prüfung.
 *
 * Der Eingang braucht keine Anmeldung (das Skript läuft auf stb.liga.nu), nur den Schlüssel; er nimmt genau eine Datei an
 * und ändert keine Mitglieder.
 */
import { createHash, randomBytes } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql } from '../../../../server/src/db.js';
import type { Db } from '../verein.js';
import { istMitgliederliste } from './nuliga-austrittslauf.js';

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

export interface ListenAuftrag { typ: 'tco-mitgliederliste'; v: 1; token: string; ziel: string; gueltig_bis: string }

/** Abruf anlegen (Recht tco.sport:edit); alte Abrufe werden dabei aufgeräumt */
export async function abrufAnlegen(tx: Db, wer: string, portal: string): Promise<{ id: string; auftrag: ListenAuftrag }> {
  await tx`delete from tco.nuliga_listenabrufe where gueltig_bis < now() - interval '1 day'`;
  const token = randomBytes(24).toString('base64url');
  const [a] = await tx`insert into tco.nuliga_listenabrufe (token_hash, erstellt_von, gueltig_bis)
                       values (${sha256(token)}, ${wer}, now() + interval '2 hours') returning id::text, gueltig_bis::text`;
  return { id: a.id, auftrag: { typ: 'tco-mitgliederliste', v: 1, token, ziel: `${portal}/api/m/tco/sport/spielerdaten/eingang`, gueltig_bis: a.gueltig_bis } };
}

/** Eingang vom Browser-Skript: nur mit gültigem Schlüssel, nur einmal */
export async function eingangSpeichern(token: string, datei: Buffer, name: string): Promise<string> {
  if (!istMitgliederliste(datei)) throw new BusinessError('Die Datei ist nicht die Mitgliederliste aus nuLiga (Kopfzeile mit Nachname und ID-Nr fehlt).');
  const r = await sql`update tco.nuliga_listenabrufe set datei = ${datei}, name = ${name || 'Mitgliederdaten.csv'}, eingegangen = now()
                       where token_hash = ${sha256(token)} and gueltig_bis > now() and eingegangen is null returning id`;
  if (!r.length) throw new BusinessError('Der Abruf ist ungültig, abgelaufen oder schon erledigt – bitte im Portal neu „Aus nuLiga holen“.');
  return 'Mitgliederliste im Portal angekommen – dort prüfen und übernehmen.';
}

/** Stand eines Abrufs für das wartende Portal-Fenster; die Datei kommt als Base64 wie beim Ablegen */
export async function abrufLesen(id: string): Promise<{ eingegangen: boolean; abgelaufen: boolean; name: string | null; datei: string | null }> {
  if (!/^\d{1,18}$/.test(id)) throw new BusinessError('Unbekannter Abruf.');
  const [a] = await sql`select name, datei, eingegangen is not null as eingegangen, gueltig_bis < now() as abgelaufen
                          from tco.nuliga_listenabrufe where id = ${id}`;
  if (!a) throw new BusinessError('Unbekannter Abruf.');
  return { eingegangen: a.eingegangen, abgelaufen: a.abgelaufen && !a.eingegangen, name: a.name, datei: a.datei ? Buffer.from(a.datei).toString('base64') : null };
}
