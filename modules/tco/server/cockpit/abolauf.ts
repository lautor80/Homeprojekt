import { loadUser } from '../../../../server/src/auth.js';
import { hasPermission } from '../../../../server/src/permissions.js';
import { benachrichtigen } from '../../../../server/src/lib/benachrichtigung.js';
import { DB } from '../verein.js';
import { datenLaden, type Daten } from '../praesentation/bausteine.js';
import { aboFaellig, aboText, alarmErfuellt, alarmMelden, alarmText, cockpitPfad, RHYTHMUS_TEXT, zahlAus, type Bedingung, type Rhythmus } from './abos.js';
import { bereichErlaubt, darfSehen, P_COCKPIT, standardBausteine, STANDARD_ID, type Baustein, type Freigabe } from './modell.js';

/**
 * Täglicher Lauf der Abos und Alarme (B3, Job „tco.cockpit.abos“): je Benutzer mit seinen heutigen Rechten. Wer das Recht
 * „Cockpits ansehen“ verloren hat oder ein privates Cockpit nicht mehr sehen darf, bekommt nichts. Kennzahlen eines Bereichs
 * ohne Recht fehlen in der Meldung, wie im Cockpit. Abos verschwundener Cockpits werden gelöscht.
 */
export async function abosAusfuehren(heute: string, log: (t: string) => void) {
  const abos = await DB`select * from tco.cockpit_abos where aktiv order by user_id, id`;
  const r = { geprueft: 0, abos: 0, alarme: 0, entfernt: 0 };
  if (!abos.length) return r;
  const jahr = Number(heute.slice(0, 4));
  let daten: Daten | null = null;
  const kpis = async () => (daten ??= await datenLaden(DB, jahr, {})).kpis;
  const cockpits = new Map<number, { name: string; besitzer: string; freigabe: Freigabe; bausteine: Baustein[] } | null>();
  const cockpit = async (id: number) => {
    if (!cockpits.has(id)) {
      const [c] = await DB`select name, besitzer, freigabe, bausteine from tco.cockpits where id = ${id}`;
      cockpits.set(id, c ? { name: c.name as string, besitzer: c.besitzer as string, freigabe: c.freigabe as Freigabe, bausteine: c.bausteine as Baustein[] } : null);
    }
    return cockpits.get(id)!;
  };
  const benutzer = new Map<string, Awaited<ReturnType<typeof loadUser>>>();

  for (const a of abos) {
    r.geprueft++;
    const uid = a.user_id as string;
    if (!benutzer.has(uid)) benutzer.set(uid, await loadUser(uid));
    const u = benutzer.get(uid);
    if (!u || !hasPermission(u.permissions, P_COCKPIT.display)) continue;
    const darf = (recht: string) => hasPermission(u.permissions, recht);
    const cid = Number(a.cockpit_id);
    let name = 'Verein';
    let bausteine: Baustein[];
    if (cid === STANDARD_ID) bausteine = standardBausteine(darf);
    else {
      const c = await cockpit(cid);
      if (!c) {
        await DB`delete from tco.cockpit_abos where id = ${a.id}`;
        r.entfernt++;
        log(`${u.displayName}: Cockpit ${cid} gibt es nicht mehr – ${a.art === 'ABO' ? 'Abo' : 'Alarm'} entfernt.`);
        continue;
      }
      if (!darfSehen(c, uid)) continue;
      name = c.name;
      bausteine = c.bausteine;
    }
    const k = await kpis();

    if (a.art === 'ABO') {
      if (!aboFaellig(a.rhythmus as Rhythmus, heute, (a.letzte_meldung as string | null) ?? null)) continue;
      const zeilen: { titel: string; wert: string; einheit: string }[] = [];
      let hinweise = 0;
      for (const b of bausteine) {
        if (b.typ !== 'KPI') continue;
        const x = k.get(b.schluessel);
        if (!x || !bereichErlaubt(x.bereich, darf)) { hinweise++; continue; }
        zeilen.push({ titel: x.title, wert: x.value, einheit: x.unit === 'EUR' ? '€' : x.unit });
      }
      await benachrichtigen(uid, {
        schluessel: `cockpit-abo:${a.id}`, titel: `Cockpit „${name}“ – ${a.rhythmus === 'WOCHE' ? 'Wochenstand' : 'Monatsstand'}`,
        text: aboText(zeilen, hinweise), pfad: cockpitPfad(cid),
      });
      await DB`update tco.cockpit_abos set letzte_meldung = ${heute} where id = ${a.id}`;
      r.abos++;
      log(`${u.displayName}: Abo „${name}“ (${RHYTHMUS_TEXT[a.rhythmus as Rhythmus]}) gemeldet.`);
    } else {
      const x = k.get(a.schluessel as string);
      if (!x || !bereichErlaubt(x.bereich, darf)) continue;
      const wert = zahlAus(x.value);
      if (wert == null) continue;
      const jetzt = alarmErfuellt(wert, a.bedingung as Bedingung, Number(a.schwelle));
      const melden = alarmMelden(a.letzter_zustand as boolean | null, jetzt);
      if (melden) {
        const einheit = x.unit === 'EUR' ? '€' : x.unit;
        await benachrichtigen(uid, {
          schluessel: `cockpit-alarm:${a.id}`, titel: `Alarm: ${x.title}`,
          text: alarmText(x.title, x.value, einheit, a.bedingung as Bedingung, Number(a.schwelle)), pfad: cockpitPfad(cid),
        });
        r.alarme++;
        log(`${u.displayName}: Alarm „${x.title}“ ausgelöst (${x.value}).`);
      }
      await DB`update tco.cockpit_abos set letzter_zustand = ${jetzt}, letzter_wert = ${x.value},
                                           letzte_meldung = ${melden ? heute : (a.letzte_meldung as string | null)}
                where id = ${a.id}`;
    }
  }
  return r;
}
