/**
 * Medenspiele aus nuLiga übernehmen (Job „tco.kalender.nuliga“): alle Heimspiele des ganzen Jahres (Sommer und Winter)
 * werden als Vereinskalender-Einträge (Art „Mannschaft / Spieltag“) angelegt bzw. nachgeführt. Nur vom 1. Mai bis
 * 30. September und nur auf der eigenen Anlage werden die nötigen Freiplätze (Plätze 1–5, nie die Halle) als Sperrzeit
 * „Medenspiel <Altersklasse>“ in der Platzverwaltung geblockt (feste Belegung, Quelle NULIGA, Schlüssel = Liga + Spiel-Nr.).
 *
 * - Abruf ohne Anmeldung von der öffentlichen Seite „Begegnungen“ (je Mannschaft aller Runden, nur Heimspiele).
 * - Von Hand angelegte Einträge (Massenanlage: gleicher Beginn, „Spiel-Nr. …“) werden übernommen statt doppelt angelegt.
 * - Verlegt: Kalendereintrag und Sperre wandern mit. Zurückgezogen oder nicht mehr im Spielplan: Eintrag abgesagt, Sperre inaktiv.
 * - Von Hand geänderte Plätze einer Sperre bleiben, solange es genug sind und sie nicht anderweitig belegt sind.
 * - Bestehende Buchungen werden nie storniert – Konflikte stehen im Laufprotokoll.
 */
import type { Db } from '../verein.js';
import { belegungLesen, plaetzeLesen } from '../platz/logik.js';
import { gruppenLesen } from './logik.js';
import { gruppeZurLiga } from './spielplan.js';
import { saisonZu, vereinUndNummer } from '../sport/spielbericht-logik.js';
import { condense } from '../format.js';
import { ligaMitKonkurrenz } from '../sport/meldeliste.js';
import {
  NULIGA_BASIS, mannschaftenZuRang, meldungLesen, meldungUrl, portraitLesen, portraitUrl, type NuPortrait, type NuSpieler, type NuTeamLink, NULIGA_CLUB, bedarf, begegnungSchluessel, begegnungenLesen, deDatum, eigeneAnlage, imSommer, mannschaftenLesen, medenTexte,
  plaetzeZuordnen, platzText, sperrEnde, suchzeitraum, type NuBegegnung, type NuMannschaft,
} from './nuliga-spielplan.js';

export const QUELLE_NULIGA = 'NULIGA';

async function holen(init?: { method?: string; body?: URLSearchParams; headers?: Record<string, string> }, url = `${NULIGA_BASIS}?club=${NULIGA_CLUB}`): Promise<string> {
  const res = await fetch(url, {
    ...init, headers: { 'User-Agent': 'TC-Oberthal-Vereinsportal', ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`nuLiga antwortet mit HTTP ${res.status}.`);
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
  const buf = new Uint8Array(await res.arrayBuffer());
  return new TextDecoder(/8859|latin|1252/.test(charset) ? 'windows-1252' : 'utf-8').decode(buf);
}

export interface NuligaStand {
  mannschaften: NuMannschaft[]; spiele: { m: NuMannschaft; b: NuBegegnung }[]; vollstaendig: boolean; fehler: string[];
  /** Mannschaftsportraits (Spieler) je Team-Id – eigene und Gegner */
  portraits?: Map<string, NuPortrait>;
  /** Vereinsmeldelisten (alle Spieler eines Vereins je Konkurrenz) je Adresse (meldungUrl) */
  meldungen?: Map<string, NuSpieler[]>;
}

/** relevante Begegnungen: ab Beginn des Suchzeitraums (Monatserster), nicht zurückgezogen (ganzes Jahr) */
const relevant = (b: NuBegegnung, heute: string) => b.datum >= heute && !b.entfaellt;

/** Spielerlisten aller beteiligten Mannschaften (Heim und Gast) der relevanten Begegnungen lesen */
export async function portraitsAbrufen(stand: NuligaStand, heute: string, log: (t: string) => void = () => {}): Promise<void> {
  const teams = new Map<string, NuTeamLink>();
  for (const { b } of stand.spiele) {
    if (!relevant(b, heute)) continue;
    for (const t of [b.heimTeam, b.gastTeam]) if (t && !teams.has(t.team)) teams.set(t.team, t);
  }
  stand.portraits = new Map();
  for (const t of [...teams.values()].slice(0, 120)) {
    try {
      const p = portraitLesen(await holen(undefined, portraitUrl(t)));
      if (p) { stand.portraits.set(t.team, p); log(`Spieler ${p.verein} ${p.konkurrenz} ${p.nr}: ${p.spieler.length}`); }
      else stand.fehler.push(`Mannschaftsportrait ${t.team}: Seite nicht lesbar`);
    } catch (e) {
      stand.fehler.push(`Mannschaftsportrait ${t.team}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  // Vereinsmeldelisten: das Portrait zeigt nur die Spieler der Mannschaft (oft nur 15) – im Spielbericht stehen alle
  // Spieler des Vereins dieser Konkurrenz zur Wahl (Ersatz aus anderen Mannschaften)
  stand.meldungen = new Map();
  const urls = [...new Set([...stand.portraits.values()].flatMap((p) => (p.meldung ? [meldungUrl(p.meldung)] : [])))];
  for (const u of urls.slice(0, 120)) {
    try {
      const s = meldungLesen(await holen(undefined, u));
      if (s.length) { stand.meldungen.set(u, s); log(`Vereinsmeldeliste ${decodeURIComponent(u.replace(/.*contestType=/, '').replace(/\+/g, ' '))}: ${s.length}`); }
      else stand.fehler.push(`Vereinsmeldeliste ${u}: keine Spieler lesbar – nur die Mannschaftsspieler übernommen`);
    } catch (e) {
      stand.fehler.push(`Vereinsmeldeliste: ${(e as Error).message} – nur die Mannschaftsspieler übernommen`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** Sommer-Mannschaften und ihre Heimspiele im Zeitraum abrufen (je Mannschaft eine Anfrage, kurze Pause dazwischen) */
export async function nuligaAbrufen(von: string, bis: string, log: (t: string) => void = () => {}): Promise<NuligaStand> {
  const mannschaften = mannschaftenLesen(await holen());   // alle Runden (Sommer und Winter)
  const spiele: NuligaStand['spiele'] = [];
  const fehler: string[] = [];
  for (const m of mannschaften) {
    const body = new URLSearchParams({
      club: NULIGA_CLUB, searchType: '1', searchTimeRangeFrom: deDatum(von), searchTimeRangeTo: deDatum(bis), selectedTeamId: m.id,
      onlyHomeMeetings: 'true', searchMeetings: 'Suchen',
    });
    try {
      const html = await holen({ method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      const bs = begegnungenLesen(html);
      for (const b of bs) spiele.push({ m, b });
      log(`${m.saison}: ${m.name} (${m.groesse}er) – ${bs.length} Heimspiel(e)`);
    } catch (e) {
      fehler.push(`${m.name}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return { mannschaften, spiele, vollstaendig: !fehler.length, fehler };
}

const isoWt = (iso: string) => String(((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
const minuten = (hhmm: string) => (hhmm === '24:00' ? 1440 : Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));

export interface AbgleichErgebnis {
  neu: number; geaendert: number; unveraendert: number; abgesagt: number; gesperrt: number; ohneSperre: number; warnungen: string[]; protokoll: string[];
  /** Spielberichte: angelegte/aktualisierte Spieltage und Meldelisten (Mannschaften) */
  spieltage?: number; meldelisten?: number;
}

/**
 * Für die App Spielberichte: je relevanter Begegnung ein Spieltag (vorhanden = gleicher Tag, Heim und Gast – Liga bleibt,
 * wie sie ist), und je beteiligter Mannschaft deren Spieler in die Meldeliste (Saison, Verein, Konkurrenz) mit der
 * Mannschaftsnummer. Gibt es die Vereinsmeldeliste (namentliche Mannschaftsmeldung der Konkurrenz), ersetzt sie die Liste
 * ganz – mit allen Spielern des Vereins, nicht nur denen der Mannschaft; sonst bleiben Spieler anderer Mannschaften derselben
 * Liste. Spielberichte behalten ihre Aufstellung.
 */
export async function spielberichtDaten(tx: Db, stand: NuligaStand, heute: string): Promise<{ spieltage: number; listen: number; protokoll: string[] }> {
  const protokoll: string[] = [];
  let spieltage = 0;
  const gesehen = new Set<string>();
  const listen = new Map<string, { saison: string; verein: string; p: NuPortrait }>();
  for (const { m, b } of stand.spiele) {
    if (!relevant(b, heute)) continue;
    const format = `${m.groesse}er`;
    const ph = b.heimTeam ? stand.portraits?.get(b.heimTeam.team) : undefined;
    const pg = b.gastTeam ? stand.portraits?.get(b.gastTeam.team) : undefined;
    const heim = condense(b.heim), gast = condense(b.gast);
    const key = `${b.datum}|${heim}|${gast}`.toLowerCase();
    if (!gesehen.has(key)) {
      gesehen.add(key);
      const [da] = await tx`select id from tco.sb_spieltage where datum = ${b.datum} and lower(heim) = lower(${heim}) and lower(gast) = lower(${gast}) limit 1`;
      // lange Liganame aus dem Portrait („Herren 40 Verbandsliga VL 2“), damit die Meldeliste („Herren 40“) gefunden wird;
      // bei Jugend nennt das Portrait nur den Bezirk („Neunkirchen/Sulzbach“) – dann die Konkurrenz voranstellen
      const p0 = ph ?? pg;
      const liga = condense(p0 ? ligaMitKonkurrenz(p0.liga || b.liga, p0.konkurrenz) : b.liga);
      if (da) {
        await tx`update tco.sb_spieltage set uhrzeit = ${b.uhrzeit}, nr = ${b.nr}, halle = ${b.ort}, format = ${format} where id = ${da.id}`;
        // Liga ohne erkennbare Konkurrenz (ältere Läufe): nachziehen, sofern kein gleicher Spieltag entsteht
        if (p0) await tx`update tco.sb_spieltage s set liga = ${liga} where s.id = ${da.id} and s.liga <> ${liga}
                           and s.liga = ${condense(p0.liga || '')}
                           and not exists (select 1 from tco.sb_spieltage x where x.datum = s.datum and x.liga = ${liga} and x.heim = s.heim and x.gast = s.gast)`;
      } else {
        await tx`insert into tco.sb_spieltage (saison, datum, uhrzeit, nr, halle, platz, liga, heim, gast, format)
                 values (${saisonZu(b.datum)}, ${b.datum}, ${b.uhrzeit}, ${b.nr}, ${b.ort}, '', ${liga}, ${heim}, ${gast}, ${format})
                 on conflict (datum, liga, heim, gast) do nothing`;
        protokoll.push(`Spielberichte: Spieltag ${deDatum(b.datum)} ${heim} – ${gast} angelegt`);
      }
      spieltage++;
    }
    for (const [team, p] of [[heim, ph], [gast, pg]] as const) {
      if (!p) continue;
      const saison = saisonZu(b.datum), verein = vereinUndNummer(team).verein;
      listen.set(`${saison}|${verein}|${p.konkurrenz}|${p.nr}`.toLowerCase(), { saison, verein, p });
    }
  }
  const t = (v: unknown) => (v == null ? '' : String(v));
  const erledigt = new Set<string>();
  for (const { saison, verein, p } of listen.values()) {
    if (!p.spieler.length) continue;
    const [l] = await tx`
      insert into tco.sb_meldelisten (saison, verein, konkurrenz) values (${saison}, ${condense(verein)}, ${condense(p.konkurrenz)})
      on conflict (saison, verein, konkurrenz) do update set updated_at = now() returning id`;
    const alle = p.meldung ? stand.meldungen?.get(meldungUrl(p.meldung)) : undefined;
    let s: (NuSpieler & { ms: number | null })[];
    if (alle?.length) {
      // ganze Vereinsmeldeliste ersetzt die Liste; Mannschaft aus den Portraits (dieser Lauf), sonst aus der Tabelle oder wie bisher
      if (erledigt.has(String(l.id))) continue;
      erledigt.add(String(l.id));
      const ms = mannschaftenZuRang([...listen.values()].filter((x) => x.saison === saison && x.verein.toLowerCase() === verein.toLowerCase()
        && x.p.konkurrenz.toLowerCase() === p.konkurrenz.toLowerCase()).map((x) => x.p));
      const bisher = new Map<number, number | null>((await tx`select rang, mannschaft from tco.sb_meldespieler where liste_id = ${l.id}`)
        .map((r) => [Number(r.rang), r.mannschaft == null ? null : Number(r.mannschaft)] as [number, number | null]));
      s = alle.map((x) => ({ ...x, ms: ms.get(x.rang) ?? x.mannschaft ?? bisher.get(x.rang) ?? null }));
      await tx`delete from tco.sb_meldespieler where liste_id = ${l.id}`;
    } else {
      s = p.spieler.map((x) => ({ ...x, ms: p.nr }));
      await tx`delete from tco.sb_meldespieler where liste_id = ${l.id} and (mannschaft = ${p.nr} or rang = any(${s.map((x) => x.rang)}::int[]))`;
    }
    await tx`
      insert into tco.sb_meldespieler (liste_id, rang, mannschaft, nachname, vorname, id_nr, lk, nation)
      select ${l.id}, u.r, nullif(u.m, '')::int, u.n, u.v, nullif(u.i, ''), nullif(u.l, '')::numeric, u.na
        from unnest(${s.map((x) => x.rang)}::int[], ${s.map((x) => t(x.ms))}::text[], ${s.map((x) => x.nachname)}::text[], ${s.map((x) => x.vorname)}::text[],
                    ${s.map((x) => t(x.id_nr))}::text[], ${s.map((x) => t(x.lk))}::text[], ${s.map((x) => x.nation)}::text[]) as u(r, m, n, v, i, l, na)
      on conflict (liste_id, rang) do update set mannschaft = excluded.mannschaft, nachname = excluded.nachname, vorname = excluded.vorname,
        id_nr = excluded.id_nr, lk = excluded.lk, nation = excluded.nation`;
  }
  if (listen.size) protokoll.push(`Spielberichte: Spieler von ${listen.size} Mannschaft(en) übernommen`);
  return { spieltage, listen: listen.size, protokoll };
}

/** Begegnungen in Kalender und Platzverwaltung übernehmen */
export async function medenspieleAbgleichen(tx: Db, stand: NuligaStand, heute: string, wer: string, ab = heute): Promise<AbgleichErgebnis> {
  const r: AbgleichErgebnis = { neu: 0, geaendert: 0, unveraendert: 0, abgesagt: 0, gesperrt: 0, ohneSperre: 0, warnungen: [], protokoll: [] };
  const alle = await plaetzeLesen(tx, true);
  const frei = alle.filter((p) => p.art === 'FREI');   // nur Freiplätze (Plätze 1–5), nie die Halle
  const gruppen = (await gruppenLesen(tx)).filter((g) => g.aktiv);
  const gesehen = new Set<string>();
  const spiele = [...stand.spiele].sort((a, b) => `${a.b.datum}${a.b.uhrzeit}`.localeCompare(`${b.b.datum}${b.b.uhrzeit}`));

  for (const { m, b } of spiele) {
    if (b.datum < ab) continue;                                      // vor dem Rückblick nicht anfassen
    const key = begegnungSchluessel(b);
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    const tag = `${deDatum(b.datum)}${b.uhrzeit ? ` ${b.uhrzeit}` : ''} ${m.altersklasse}`;
    const [block] = await tx`select id, plaetze, aktiv, datum_von::text as datum, to_char(zeit_von, 'HH24:MI') as von from tco.platzbelegungen
                              where quelle = ${QUELLE_NULIGA} and ext_id = ${key}`;
    let [ev] = await tx`select id, abgesagt from tco.kal_events where nuliga_id = ${key}`;

    if (b.entfaellt) {
      if (ev && !ev.abgesagt) { await tx`update tco.kal_events set abgesagt = true where id = ${ev.id}`; r.abgesagt++; r.protokoll.push(`${tag}: in nuLiga zurückgezogen – Eintrag abgesagt`); }
      if (block?.aktiv) await tx`update tco.platzbelegungen set aktiv = false where id = ${block.id}`;
      continue;
    }

    // Sperre: nur auf der eigenen Anlage und mit Uhrzeit
    const n = bedarf(m.groesse);
    let sperre: { von: string; bis: string } | null = null;
    let zuordnung: number[] = [];
    if (b.datum >= heute && imSommer(b.datum) && eigeneAnlage(b) && b.uhrzeit && frei.length) {   // Sperre nur Mai–September, nur Freiplätze
      sperre = { von: b.uhrzeit, bis: sperrEnde(b.uhrzeit, n.stunden) };
      const belegt = (await belegungLesen(tx, frei, b.datum, b.datum))
        .filter((x) => !x.reserviert && x.datum === b.datum)
        .map((x) => ({ platzId: x.platzId, von: x.von, bis: x.bis, eigen: !!block && x.fest?.id === block.id }));
      const bisher = block && block.datum === b.datum && block.von === b.uhrzeit ? (block.plaetze ?? []).map(Number) : [];
      const z = plaetzeZuordnen(frei, n.plaetze, sperre.von, sperre.bis, belegt, bisher);
      zuordnung = z.plaetze;
      if (z.konflikt.length) r.warnungen.push(`${tag}: ${z.konflikt.join(', ')} ist zur Sperrzeit bereits belegt (Buchung oder andere Belegung) – bitte klären.`);
      if (z.fehlen) r.warnungen.push(`${tag}: ${n.plaetze} Plätze nötig, nur ${zuordnung.length} vorhanden.`);
      const werte = {
        bezeichnung: '', art: 'SPERRE', plaetze: zuordnung, wochentage: isoWt(b.datum), datum_von: b.datum, datum_bis: b.datum,
        zeit_von: sperre.von, zeit_bis: sperre.bis === '24:00' ? '00:00' : sperre.bis, hinweis: '', aktiv: true, quelle: QUELLE_NULIGA, ext_id: key,
      };
      const t = medenTexte(b, m, platzText(zuordnung, frei), sperre);
      werte.bezeichnung = t.bezeichnung;
      werte.hinweis = t.hinweis;
      if (block) await tx`update tco.platzbelegungen set ${tx(werte as never)} where id = ${block.id}`;
      else await tx`insert into tco.platzbelegungen ${tx(werte as never)}`;
      r.gesperrt++;
    } else {
      if (b.datum >= heute) r.ohneSperre++;
      // vergangene Spiele (Rückblick): bestehende Sperre bleiben lassen
      if (block?.aktiv && b.datum >= heute) await tx`update tco.platzbelegungen set aktiv = false where id = ${block.id}`;
      if (b.datum >= heute && imSommer(b.datum) && eigeneAnlage(b) && !b.uhrzeit) r.warnungen.push(`${tag}: keine Uhrzeit in nuLiga – Plätze nicht gesperrt.`);
    }

    // Kalendereintrag
    const t = medenTexte(b, m, sperre ? platzText(zuordnung, frei) : '', sperre);
    const zeit = b.uhrzeit ?? '00:00';
    const ende = b.uhrzeit ? minuten(sperrEnde(b.uhrzeit, n.stunden)) - minuten(b.uhrzeit) : 0;
    if (!ev) {
      // bisher von Hand angelegt (Massenanlage aus dem Spielplan): gleicher Beginn, Art Mannschaft, gleiche Spiel-Nr. → übernehmen
      [ev] = await tx`select id, abgesagt from tco.kal_events
                       where nuliga_id is null and kategorie = 'MANNSCHAFT' and beginn = (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin'
                         and coalesce(beschreibung, '') ~ ${`Spiel-Nr\\.? ${b.nr}\\y`} limit 1`;
      if (ev) await tx`update tco.kal_events set nuliga_id = ${key} where id = ${ev.id}`;
    }
    const werte = (s: Db) => s`
      titel = ${t.titel}, ort = ${t.ort}, beschreibung = ${t.beschreibung}, ganztags = ${!b.uhrzeit}, abgesagt = false,
      beginn = (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin',
      ende = case when ${ende}::int > 0 then ((${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin') + make_interval(mins => ${ende}::int) end`;
    if (ev) {
      const [alt] = await tx`select titel, ort, beschreibung, beginn, abgesagt from tco.kal_events where id = ${ev.id}`;
      await tx`update tco.kal_events set ${werte(tx)} where id = ${ev.id}`;
      const [neu] = await tx`select titel, ort, beschreibung, beginn, abgesagt from tco.kal_events where id = ${ev.id}`;
      if (JSON.stringify(alt) === JSON.stringify(neu)) r.unveraendert++;
      else { r.geaendert++; r.protokoll.push(`${tag}: aktualisiert${t.ort ? ` (${t.ort})` : ''}`); }
    } else {
      const gruppe = gruppeZurLiga(m.name, gruppen) ?? gruppeZurLiga(m.altersklasse, gruppen);
      await tx`insert into tco.kal_events (titel, ort, beschreibung, kategorie, beginn, ende, ganztags, anmeldung, gruppen, erstellt_von, nuliga_id)
               values (${t.titel}, ${t.ort}, ${t.beschreibung}, 'MANNSCHAFT', (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin',
                       case when ${ende}::int > 0 then ((${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin') + make_interval(mins => ${ende}::int) end,
                       ${!b.uhrzeit}, true, ${gruppe ? [gruppe.id] : []}::int[], ${wer}, ${key})`;
      r.neu++;
      r.protokoll.push(`${tag}: angelegt${t.ort ? ` (${t.ort})` : ''}`);
    }
  }

  // Spielberichte: Spieltage und Spieler (Meldelisten) aller beteiligten Mannschaften
  if (stand.portraits?.size) {
    const sb = await spielberichtDaten(tx, stand, ab);
    r.spieltage = sb.spieltage;
    r.meldelisten = sb.listen;
    r.protokoll.push(...sb.protokoll);
  }

  // nicht mehr im Spielplan (nur wenn alle Mannschaften gelesen wurden): künftige Einträge absagen, Sperren lösen
  if (stand.vollstaendig) {
    const weg = await tx`select id, ext_id from tco.platzbelegungen where quelle = ${QUELLE_NULIGA} and aktiv and datum_von >= ${heute}
                          and not (ext_id = any(${[...gesehen]}::text[]))`;
    for (const w of weg) await tx`update tco.platzbelegungen set aktiv = false where id = ${w.id}`;
    const ev = await tx`update tco.kal_events set abgesagt = true
                         where nuliga_id is not null and not abgesagt and beginn >= ${heute}::date and not (nuliga_id = any(${[...gesehen]}::text[]))
                         returning titel`;
    for (const e of ev) { r.abgesagt++; r.protokoll.push(`${e.titel}: nicht mehr im nuLiga-Spielplan – abgesagt`); }
  }
  return r;
}

/** Job: abrufen und übernehmen; Text fürs Laufprotokoll */
export async function nuligaLauf(
  heute: string, wer: string, imTx: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, log: (t: string, stufe?: 'info' | 'warnung') => void,
): Promise<string> {
  const z = suchzeitraum(heute);
  const stand = await nuligaAbrufen(z.von, z.bis, (t) => log(t));
  if (!stand.mannschaften.length) throw new Error('In nuLiga wurden keine Mannschaften des TC Oberthal gefunden (Seite geändert?).');
  const vollstaendig = stand.vollstaendig;
  await portraitsAbrufen(stand, z.von, (t) => log(t));
  stand.vollstaendig = vollstaendig;   // fehlende Spielerlisten sagen keine Spiele ab
  for (const f of stand.fehler) log(`Abruf fehlgeschlagen – ${f}`, 'warnung');
  const r = await imTx((tx) => medenspieleAbgleichen(tx, stand, heute, wer, z.von));
  for (const p of r.protokoll) log(p);
  for (const w of r.warnungen) log(w, 'warnung');
  const anzahl = stand.spiele.filter((s) => s.b.datum >= z.von).length;
  return `${anzahl} Heimspiel(e) in nuLiga: ${r.neu} neu, ${r.geaendert} geändert, ${r.unveraendert} unverändert, ${r.abgesagt} abgesagt; `
    + `${r.gesperrt} mit Platzsperre${r.ohneSperre ? `, ${r.ohneSperre} ohne` : ''}`
    + `${r.meldelisten ? `; Spielberichte: ${r.spieltage} Spieltag(e), Spieler von ${r.meldelisten} Mannschaft(en)` : ''}`
    + `${r.warnungen.length ? ` – ${r.warnungen.length} Hinweis(e) im Protokoll` : ''}.`;
}
