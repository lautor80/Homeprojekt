import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { zuidAusAdrnr } from '../kommunikation.js';
import { VORKASSE_PERSON_TEXT, type VorkassePerson } from '../zahlung/regeln.js';

/**
 * Kennzeichen „Vorkasse“ je Person (Migration 223, tco.vorkasse_person): gepflegt in der Mitgliederanzeige und im Personendetail
 * der App „Rechnungen verwalten“, ausgewertet in vorkassePflicht (platz/vorkasse.ts). Eigene Datei, damit Rechnungen verwalten und Mitglieder
 * es ohne den Buchungsablauf einbinden.
 */

/** Kennzeichen „Vorkasse“ der Person (Mitglied oder Hallenkunde, Adressnummer) – ohne Eintrag STANDARD */
export async function vorkassePersonLesen(db: Db, adrnr: string | null | undefined): Promise<VorkassePerson> {
  if (!adrnr) return 'STANDARD';
  const [r] = await db`select art from tco.vorkasse_person where adrnr = ${adrnr}`;
  return (r?.art as VorkassePerson | undefined) ?? 'STANDARD';
}

/** Kennzeichen setzen; STANDARD löscht den Eintrag (Änderungsbeleg VORKASSE_PERSON) */
export async function vorkassePersonSetzen(tx: Db, adrnr: string, art: VorkassePerson, benutzer: string): Promise<string> {
  if (!/^\d{10}$/.test(adrnr)) throw new BusinessError('Zu dieser Person ist keine Adressnummer bekannt.');
  const [p] = adrnr.startsWith('99')
    ? await tx`select 1 from tco.kunden where zuid = ${zuidAusAdrnr(adrnr)} limit 1`
    : await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!p) throw new BusinessError('Person nicht gefunden.');
  if (art === 'STANDARD') await tx`delete from tco.vorkasse_person where adrnr = ${adrnr}`;
  else await tx`insert into tco.vorkasse_person (adrnr, art, geaendert_am, geaendert_von) values (${adrnr}, ${art}, now(), ${benutzer})
                on conflict (adrnr) do update set art = excluded.art, geaendert_am = excluded.geaendert_am, geaendert_von = excluded.geaendert_von`;
  return `Vorkasse: ${VORKASSE_PERSON_TEXT[art]}.`;
}

/**
 * Infohinweis für Mitglieder- und Kundenstamm: Folge aus dem Mahnwesen (wird live aus den angemahnten Rechnungen ermittelt, nicht
 * gespeichert). null, wenn keine. Das Kennzeichen an der Person schlägt die Vorkasse wegen Mahnung; eine Buchungssperre gilt unabhängig davon.
 */
export async function mahnFolgeText(db: Db, adrnr: string | null | undefined): Promise<string | null> {
  if (!adrnr) return null;
  const { buchungssperreLesen, mahnVorkasseLesen } = await import('../mahnung/lauf.js');
  const sperre = await buchungssperreLesen(db, [adrnr]);
  if (sperre.length) return `Buchungssperre wegen Mahnung (${sperre.map((p) => p.nr).join(', ')}) – bis zur Zahlung keine neuen Hallenstunden.`;
  const vk = await mahnVorkasseLesen(db, [adrnr]);
  if (!vk.length) return null;
  const nie = (await vorkassePersonLesen(db, adrnr)) === 'NIE';
  return `Vorkasse wegen Mahnung (${vk.map((p) => p.nr).join(', ')})${nie ? ' – hier nicht wirksam, weil „nie Vorkasse“ eingetragen ist' : ' – endet automatisch mit der Zahlung'}.`;
}
