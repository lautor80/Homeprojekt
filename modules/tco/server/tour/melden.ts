import { benutzerMitRecht, pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { RUNDEN_NAME } from '../../web/tennis/tour/regeln.js';
import { PUSH, eigeneBenutzer } from '../push.js';
import { DB, type Db } from '../verein.js';
import { P_TOUR, SPIEL_MINUTEN } from './regeln.js';

/**
 * Club-Tour – Push „Dein nächster Gegner steht fest“ (Art tco:TOUR_GEGNER) an das Mitglied, dem der Tour-Spieler gehört.
 *  - Turnier: nach der Auslosung (erste Runde) und nach jeder gewonnenen Runde, sobald beide Spiele davor im Tableau
 *    entschieden sind – nie früher, sonst verriete die Nachricht ein Ergebnis, das noch übertragen wird. Je Spiel genau
 *    einmal (`tour_spiele.gegner_gemeldet`) und nur, solange das Spiel nicht begonnen hat.
 *  - Forderung: Der Fordernde erfährt, dass sie angenommen ist und wann gespielt wird (Aufruf aus routes.ts).
 * Abschalten: Karte „Dein nächstes Spiel“ in der Club-Tour oder Benutzermenü → Benachrichtigungen – dieselbe Einstellung.
 */
const ZEIT = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const PFAD = '/tco/tour';

function melden(adrnr: string, titel: string, text: string): void {
  pushStill(async () => {
    // nur wer die Club-Tour (noch) nutzen darf – nur der sieht die Art auch in seinen Einstellungen
    const darf = new Set(await benutzerMitRecht(P_TOUR.edit));
    await pushAnBenutzer((await eigeneBenutzer(DB, [adrnr])).filter((id) => darf.has(id)), PUSH.tourGegner, { titel, text, pfad: PFAD });
  });
}

/** Feststehende Paarungen melden – darf beliebig oft laufen. Rückgabe: Anzahl der gemeldeten Spieler (auch ohne Gerät). */
export async function gegnerMelden(jetzt: Date, db: Db = DB): Promise<number> {
  const sichtbar = new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000);
  const l = await db`
    update tco.tour_spiele g set gegner_gemeldet = ${jetzt}
      from tco.tour_turniere t
     where t.id = g.turnier_id and g.gegner_gemeldet is null and g.status = 'offen' and g.termin > ${jetzt}
       and (g.a_spieler is not null or g.a_cpu is not null) and (g.b_spieler is not null or g.b_cpu is not null)
       and not exists (select 1 from tco.tour_spiele v where v.turnier_id = g.turnier_id and v.runde = g.runde - 1 and v.pos in (g.pos * 2, g.pos * 2 + 1)
                          and (v.status <> 'fertig' or v.termin > ${sichtbar}))
    returning g.runde, t.runden, t.name as turnier, g.termin, g.a_name, g.b_name, g.a_cpu is not null as a_cpu, g.b_cpu is not null as b_cpu,
              (select s.adrnr from tco.tour_spieler s where s.id = g.a_spieler) as a_adrnr, (select s.adrnr from tco.tour_spieler s where s.id = g.b_spieler) as b_adrnr`;
  let n = 0;
  for (const g of l) {
    const runde = RUNDEN_NAME(g.runden as number, g.runde as number), wann = `${ZEIT.format(g.termin as Date)} Uhr`;
    const paar = [[g.a_adrnr, g.b_name, g.b_cpu], [g.b_adrnr, g.a_name, g.a_cpu]] as [string | null, string, boolean][];
    for (const [adrnr, gegner, cpu] of paar) {
      if (!adrnr) continue;
      n++;
      melden(adrnr, 'Club-Tour: Dein nächster Gegner steht fest', `${gegner}${cpu ? ' (Computer)' : ''}, ${runde} am ${wann}, ${g.turnier}. Passt dein Matchplan?`);
    }
  }
  return n;
}

/** Forderung angenommen: dem Fordernden Gegner und Spielbeginn melden */
export async function annahmeMelden(spiel: string, db: Db = DB): Promise<void> {
  const [g] = await db`select g.b_name, g.termin, s.adrnr from tco.tour_spiele g join tco.tour_spieler s on s.id = g.a_spieler where g.id = ${spiel}`;
  if (g) melden(g.adrnr as string, 'Club-Tour: Forderung angenommen', `Gegen ${g.b_name}, ${ZEIT.format(g.termin as Date)} Uhr. Passt dein Matchplan?`);
}
