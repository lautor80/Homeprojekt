/**
 * Medenspiele aus nuLiga übernehmen (Job „tco.kalender.nuliga“): alle Spiele des ganzen Jahres (Sommer und Winter, Heim
 * und auswärts) werden als Vereinskalender-Einträge (Art „Mannschaft / Spieltag“) angelegt bzw. nachgeführt. Nur bei
 * Heimspielen, nur vom 1. Mai bis 30. September und nur auf der eigenen Anlage werden die nötigen Freiplätze (Plätze 1–5,
 * nie die Halle) als Sperrzeit „Medenspiel <Altersklasse>“ in der Platzverwaltung geblockt (feste Belegung, Quelle NULIGA,
 * Schlüssel = Liga + Spiel-Nr.). Meldelisten (Heim und Gast) werden immer gelesen.
 *
 * - Abruf ohne Anmeldung von der öffentlichen Seite „Begegnungen“ (je Mannschaft aller Runden, alle Spiele).
 * - Mannschaft → Mitgliedergruppe wird gelernt (Name, sonst Spieler der Meldeliste), Handzuordnungen bleiben; der
 *   Mannschaftsführer aus nuLiga (Seite „Mannschaften“) bekommt die Gruppenrolle, wenn die Gruppe noch keinen hat.
 * - Von Hand angelegte Einträge (Massenanlage: gleicher Beginn, „Spiel-Nr. …“) werden übernommen statt doppelt angelegt.
 * - Verlegt: Kalendereintrag und Sperre wandern mit. Zurückgezogen oder nicht mehr im Spielplan: Eintrag abgesagt, Sperre inaktiv.
 * - Von Hand geänderte Plätze einer Sperre bleiben, solange es genug sind und sie nicht anderweitig belegt sind.
 * - Bestehende Buchungen werden nie storniert – Konflikte stehen im Laufprotokoll.
 * - Mehrere nuLiga-Vereine (Einstellung „nuLiga-Vereine“, z. B. die SG Altenkessel/Oberthal): je Verein wird dessen
 *   eigene Seite gelesen und der eigene Verein der Begegnungen getrennt erkannt (Heim/auswärts). Plätze auf der eigenen
 *   Anlage sperren nur Spiele, deren Spielort ausdrücklich „Oberthal“ nennt (ein leerer Spielort ist bei einer SG die
 *   Anlage des Partners).
 */
import type { Db } from '../verein.js';
import { belegungLesen, plaetzeLesen } from '../platz/logik.js';
import { gruppenLesen } from './logik.js';
import { gruppeZurLiga } from './spielplan.js';
import { saisonZu, vereinUndNummer } from '../sport/spielbericht-logik.js';
import { condense } from '../format.js';
import { ligaMitKonkurrenz } from '../sport/meldeliste.js';
import { eigenerVerein, gruppeFuerKonkurrenz, istHeimspiel, mannschaftsfuehrerLesen, mitgliedZumNamen, type NuFuehrer } from './nuliga-mannschaften.js';
import {
  NULIGA_BASIS, mannschaftenZuRang, meldungLesen, meldungUrl, portraitLesen, portraitUrl, type NuPortrait, type NuSpieler, type NuTeamLink, NULIGA_CLUB, bedarf, begegnungSchluessel, begegnungenLesen, deDatum, eigeneAnlage, imSommer, mannschaftenLesen, medenTexte,
  plaetzeZuordnen, platzText, sperrEnde, suchzeitraum, type NuBegegnung, type NuMannschaft, vereinsAdressenLesen, vereinsSeiteUrl,
} from './nuliga-spielplan.js';
import { adresseText, gastgeberName, routenLink, spielortErmitteln, spielortFinden, spielortSchluessel, spielortVorschlag, type Spielort, type VereinsAdressen } from './spielorte.js';
import { geokodieren, spielortSpeichern, spielorteLesen } from './spielorte-db.js';

export const QUELLE_NULIGA = 'NULIGA';

/** Seite von stb.liga.nu holen (öffentlich, ohne Anmeldung; Zeichensatz aus der Antwort) */
export async function holen(init?: { method?: string; body?: URLSearchParams; headers?: Record<string, string> }, url = `${NULIGA_BASIS}?club=${NULIGA_CLUB}`): Promise<string> {
  const res = await fetch(url, {
    ...init, headers: { 'User-Agent': 'TC-Oberthal-Vereinsportal', ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`nuLiga antwortet mit HTTP ${res.status}.`);
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
  const buf = new Uint8Array(await res.arrayBuffer());
  return new TextDecoder(/8859|latin|1252/.test(charset) ? 'windows-1252' : 'utf-8').decode(buf);
}

/** eine Begegnung einer Mannschaft; club = nuLiga-Verein, von dessen Seite sie stammt (fehlt: TC Oberthal) */
export interface NuSpiel { m: NuMannschaft; b: NuBegegnung; club?: string }

export interface NuligaStand {
  mannschaften: NuMannschaft[]; spiele: NuSpiel[]; vollstaendig: boolean; fehler: string[];
  /** Mannschaftsportraits (Spieler) je Team-Id – eigene und Gegner */
  portraits?: Map<string, NuPortrait>;
  /** Vereinsmeldelisten (alle Spieler eines Vereins je Konkurrenz) je Adresse (meldungUrl) */
  meldungen?: Map<string, NuSpieler[]>;
  /** Mannschaftsführer von der Vereinsseite „Mannschaften“ (laufende Runde) */
  fuehrer?: (NuFuehrer & { club?: string })[];
  /** Platz- und Hallenadressen der beteiligten Vereine (nuLiga-Vereinsseite) – nur gelesen, wenn Spielorte fehlen */
  vereinsAdressen?: VereinsAdressen[];
}

const clubVon = (x: { club?: string }) => x.club ?? NULIGA_CLUB;

/** Stände mehrerer nuLiga-Vereine zu einem zusammenführen (vollständig nur, wenn jeder vollständig ist) */
export function staendeZusammen(staende: NuligaStand[]): NuligaStand {
  return {
    mannschaften: staende.flatMap((s) => s.mannschaften),
    spiele: staende.flatMap((s) => s.spiele),
    vollstaendig: staende.every((s) => s.vollstaendig),
    fehler: staende.flatMap((s) => s.fehler),
    fuehrer: staende.flatMap((s) => s.fuehrer ?? []),
  };
}

/**
 * eigener Verein je nuLiga-Verein (er spielt in jeder seiner Begegnungen mit); beim TC Oberthal entscheidet bei Gleichstand
 * der Name aus den Stammdaten
 */
export function vereineJeClub(spiele: NuSpiel[], stammName: string | null): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const c of new Set(spiele.map(clubVon))) {
    out.set(c, eigenerVerein(spiele.filter((x) => clubVon(x) === c).map((x) => x.b), c === NULIGA_CLUB ? stammName : null));
  }
  return out;
}

/** Sperre auf der eigenen Anlage: beim TC Oberthal leerer Spielort oder „Oberthal“, bei weiteren Vereinen (SG) nur „Oberthal“ */
export const aufEigenerAnlage = (x: NuSpiel) => (clubVon(x) === NULIGA_CLUB ? eigeneAnlage(x.b) : /oberthal/i.test(x.b.ort));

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

/** Mannschaften und alle ihre Spiele (Heim und auswärts) im Zeitraum abrufen (je Mannschaft eine Anfrage, kurze Pause dazwischen) */
export async function nuligaAbrufen(von: string, bis: string, log: (t: string) => void = () => {}, club = NULIGA_CLUB): Promise<NuligaStand> {
  const seite = `${NULIGA_BASIS}?club=${encodeURIComponent(club)}`;
  const mannschaften = mannschaftenLesen(await holen(undefined, seite));   // alle Runden (Sommer und Winter)
  const spiele: NuligaStand['spiele'] = [];
  const fehler: string[] = [];
  for (const m of mannschaften) {
    const body = new URLSearchParams({
      club, searchType: '1', searchTimeRangeFrom: deDatum(von), searchTimeRangeTo: deDatum(bis), selectedTeamId: m.id,
      searchMeetings: 'Suchen',
    });
    try {
      const html = await holen({ method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, seite);
      const bs = begegnungenLesen(html);
      for (const b of bs) spiele.push({ m, b, club });
      log(`${m.saison}: ${m.name} (${m.groesse}er) – ${bs.length} Spiel(e)`);
    } catch (e) {
      fehler.push(`${m.name}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  // Mannschaftsführer (Seite „Mannschaften“); ein Fehler hier hält den Abgleich nicht auf
  let fuehrer: NonNullable<NuligaStand['fuehrer']> = [];
  try {
    fuehrer = mannschaftsfuehrerLesen(await holen(undefined, `${NULIGA_BASIS.replace(/clubMeetings$/, 'clubTeams')}?club=${encodeURIComponent(club)}`))
      .map((f) => ({ ...f, club }));
    log(`Mannschaftsführer in nuLiga: ${fuehrer.map((f) => `${f.konkurrenz} ${f.nr}: ${f.name}`).join(', ') || 'keine'}`);
  } catch (e) {
    fehler.push(`Mannschaften (Mannschaftsführer): ${(e as Error).message}`);
  }
  return { mannschaften, spiele, vollstaendig: !fehler.filter((f) => !f.startsWith('Mannschaften (')).length, fehler, fuehrer };
}

const isoWt = (iso: string) => String(((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
const minuten = (hhmm: string) => (hhmm === '24:00' ? 1440 : Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));

export interface AbgleichErgebnis {
  neu: number; geaendert: number; unveraendert: number; abgesagt: number; gesperrt: number; ohneSperre: number; warnungen: string[]; protokoll: string[];
  /** Spielberichte: angelegte/aktualisierte Spieltage und Meldelisten (Mannschaften) */
  spieltage?: number; meldelisten?: number;
  /** Spiele nach Heim und auswärts */
  heim?: number; auswaerts?: number;
  /** in diesem Lauf automatisch angelegte Spielorte (Ids) – bekommen danach Koordinaten aus OpenStreetMap */
  neueSpielorte?: number[];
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

const mKey = (konkurrenz: string, nr: number) => `${condense(konkurrenz).toLowerCase()}|${nr}`;
/** Gruppenrolle des Mannschaftsführers – geschlechtsneutral, eine Form (Migration 144); frühere Formen zählen beim Lesen mit */
export const MF_ROLLE = 'MannschaftsführerIn';
const MF_ROLLEN_KLEIN = ['mannschaftsführerin', 'mannschaftsführer'];

/** eigene Mannschaft einer Begegnung: Konkurrenz aus dem Portrait der eigenen Seite, sonst die Altersklasse aus nuLiga */
function eigeneMannschaft(stand: NuligaStand, m: NuMannschaft, b: NuBegegnung, verein: string | null): { konkurrenz: string; nr: number } {
  const seite = istHeimspiel(b, verein) ? b.heimTeam : b.gastTeam;
  const p = seite ? stand.portraits?.get(seite.team) : undefined;
  return p ? { konkurrenz: p.konkurrenz, nr: p.nr } : { konkurrenz: m.altersklasse, nr: vereinUndNummer(m.name).nr };
}

/**
 * Mannschaft → Mitgliedergruppe lernen (Spielberichte → Mannschaften, Kalender) und den Mannschaftsführer aus nuLiga
 * übernehmen. Handzuordnungen (auto = false) bleiben; die Gruppenrolle wird nur vergeben, wenn die Gruppe noch keinen
 * Mannschaftsführer hat. Rückgabe: Gruppe je Mannschaft (Schlüssel mKey).
 */
export async function mannschaftenLernen(tx: Db, stand: NuligaStand, vereine: string | null | Map<string, string | null>, heute: string): Promise<{ zuordnung: Map<string, number>; protokoll: string[]; warnungen: string[] }> {
  const protokoll: string[] = [], warnungen: string[] = [];
  const vereinVon = (x: { club?: string }) => (vereine instanceof Map ? vereine.get(clubVon(x)) ?? null : vereine);
  const teams = new Map<string, { konkurrenz: string; nr: number; saison: string | null; verein: string | null }>();
  for (const x of stand.spiele) {
    const { m, b } = x;
    if (!relevant(b, heute)) continue;
    const e = eigeneMannschaft(stand, m, b, vereinVon(x));
    if (!teams.has(mKey(e.konkurrenz, e.nr))) teams.set(mKey(e.konkurrenz, e.nr), { ...e, saison: saisonZu(b.datum), verein: vereinVon(x) });
  }
  for (const f of stand.fuehrer ?? []) {
    if (!teams.has(mKey(f.konkurrenz, f.nr))) teams.set(mKey(f.konkurrenz, f.nr), { konkurrenz: f.konkurrenz, nr: f.nr, saison: null, verein: vereinVon(f) });
  }

  const gruppen = (await tx`select g.id, g.name, (select count(*) from tco.kal_gruppe_mitglieder x where x.gruppe_id = g.id)::int as groesse
                              from tco.kal_gruppen g where g.aktiv`).map((g) => ({ id: Number(g.id), name: String(g.name), groesse: Number(g.groesse) }));
  const gName = new Map(gruppen.map((g) => [g.id, g.name]));
  const zuordnung = new Map<string, number>();
  for (const [k, t] of teams) {
    const [alt] = await tx`select konkurrenz, gruppe_id, auto from tco.sb_mannschaften where lower(konkurrenz) = lower(${condense(t.konkurrenz)}) and nr = ${t.nr}`;
    if (alt && !alt.auto) {   // von Hand gesetzt (auch „keine“) – bleibt
      if (alt.gruppe_id != null) zuordnung.set(k, Number(alt.gruppe_id));
      continue;
    }
    // Spieler der Mannschaft (Meldeliste des eigenen Vereins), als Mitglied über die ID-Nr. erkannt
    const spieler = (await tx`
      select distinct a.adrnr from tco.sb_meldelisten l
        join tco.sb_meldespieler s on s.liste_id = l.id and s.mannschaft = ${t.nr}
        join tco.mitgliedera a on a.id_nr = s.id_nr
       where lower(l.verein) = ${t.verein ?? ''} and lower(l.konkurrenz) = lower(${condense(t.konkurrenz)})
         and (${t.saison}::text is null or l.saison = ${t.saison})`).map((r) => String(r.adrnr));
    const abdeckung = new Map<number, number>(spieler.length
      ? (await tx`select gruppe_id, count(*)::int as n from tco.kal_gruppe_mitglieder where adrnr = any(${spieler}) group by gruppe_id`)
        .map((r) => [Number(r.gruppe_id), Number(r.n)] as [number, number])
      : []);
    const treffer = gruppeFuerKonkurrenz(t.konkurrenz, gruppen, abdeckung, spieler.length);
    if (!treffer) {
      warnungen.push(`Mannschaft ${t.konkurrenz} ${t.nr}: keine passende Mitgliedergruppe gefunden – bitte unter Spielberichte → Mannschaften zuordnen.`);
      continue;
    }
    zuordnung.set(k, treffer.id);
    if (!alt || Number(alt.gruppe_id) !== treffer.id) {
      await tx`insert into tco.sb_mannschaften (konkurrenz, nr, gruppe_id, auto) values (${condense(t.konkurrenz)}, ${t.nr}, ${treffer.id}, true)
               on conflict (konkurrenz, nr) do update set gruppe_id = excluded.gruppe_id, auto = true`;
      protokoll.push(`Mannschaft ${t.konkurrenz} ${t.nr} → Gruppe „${gName.get(treffer.id)}“ (${treffer.grund === 'name' ? 'über den Namen' : `über ${spieler.length} Spieler der Meldeliste`})`);
    }
  }

  // Mannschaftsführer aus nuLiga
  if (stand.fuehrer?.length) {
    const mitglieder = (await tx`select adrnr, vorname, nachname, geschlecht from tco.mitglieder
                                  where eintritt is not null and (austritt is null or austritt >= current_date)`)
      .map((r) => ({ adrnr: String(r.adrnr), vorname: String(r.vorname ?? ''), nachname: String(r.nachname ?? ''), geschlecht: String(r.geschlecht ?? '').trim() }));
    for (const f of stand.fuehrer) {
      const k = mKey(f.konkurrenz, f.nr);
      await tx`update tco.sb_mannschaften set nuliga_mf = ${f.name} where lower(konkurrenz) = lower(${condense(f.konkurrenz)}) and nr = ${f.nr} and nuliga_mf is distinct from ${f.name}`;
      const g = zuordnung.get(k);
      if (g == null) continue;
      const da = await tx`select m.vorname, m.nachname from tco.kal_gruppe_mitglieder x join tco.mitglieder m on m.adrnr = x.adrnr
                           where x.gruppe_id = ${g} and exists (select 1 from unnest(string_to_array(lower(x.rolle), ',')) t where trim(t) = any(${MF_ROLLEN_KLEIN}))`;
      const p = mitgliedZumNamen(f.name, mitglieder);
      if (da.length) {
        if (p && !da.some((d) => condense(`${d.vorname} ${d.nachname}`).toLowerCase() === condense(`${p.vorname} ${p.nachname}`).toLowerCase())) {
          warnungen.push(`Mannschaft ${f.konkurrenz} ${f.nr}: in nuLiga ist ${f.name} Mannschaftsführer, im Portal ${da.map((d) => condense(`${d.vorname} ${d.nachname}`)).join(', ')} – bleibt so.`);
        }
        continue;
      }
      if (!p) { warnungen.push(`Mannschaft ${f.konkurrenz} ${f.nr}: Mannschaftsführer „${f.name}“ aus nuLiga ist keinem Mitglied eindeutig zuzuordnen.`); continue; }
      const [aus] = await tx`select 1 from tco.kal_gruppe_ausschluesse where gruppe_id = ${g} and adrnr = ${p.adrnr}`;
      if (aus) { warnungen.push(`Mannschaft ${f.konkurrenz} ${f.nr}: ${f.name} wurde aus der Gruppe „${gName.get(g)}“ ausgetragen – Rolle nicht vergeben.`); continue; }
      const rolle = MF_ROLLE;
      await tx`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g}, ${p.adrnr}, ${rolle})
               on conflict (gruppe_id, adrnr) do update set rolle = excluded.rolle`;
      protokoll.push(`Mannschaft ${f.konkurrenz} ${f.nr}: ${condense(`${p.vorname} ${p.nachname}`)} als ${rolle} der Gruppe „${gName.get(g)}“ eingetragen (aus nuLiga)`);
    }
  }
  return { zuordnung, protokoll, warnungen };
}

/**
 * Platz- und Hallenadressen der beteiligten Vereine von deren nuLiga-Seite lesen – nur wenn eine Halle der Winterhallenrunde
 * noch keinem Spielort zugeordnet ist oder im Sommer eine Begegnung ohne Routenplan-Adresse des Gastgebers dabei ist
 * (Spielorte fehlen dann womöglich). Vereine aus den Mannschaftsportraits (Link zur Vereinsseite).
 */
export async function vereinsAdressenAbrufen(stand: NuligaStand, orte: Spielort[], heute: string, log: (t: string) => void = () => {}): Promise<void> {
  const fehlt = stand.spiele.some(({ b }) => relevant(b, heute) && (imSommer(b.datum)
    ? !b.ort.trim() && !b.heimAdresse
    : !!b.ort.trim() && !b.ortAdresse && !spielortFinden(b.ort, orte)));
  if (!fehlt || !stand.portraits?.size) return;
  const clubs = new Map<string, string>();
  for (const p of stand.portraits.values()) if (p.club && !clubs.has(p.club)) clubs.set(p.club, p.verein);
  stand.vereinsAdressen = [];
  for (const [club, verein] of [...clubs].slice(0, 80)) {
    try {
      const a = vereinsAdressenLesen(await holen(undefined, vereinsSeiteUrl(club)));
      if (a.platz || a.halle) stand.vereinsAdressen.push({ verein, ...a });
    } catch (e) {
      stand.fehler.push(`Vereinsseite ${verein}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  log(`Adressen von ${stand.vereinsAdressen.length} Verein(en) gelesen (für fehlende Spielorte)`);
}

/** Begegnungen in Kalender und Platzverwaltung übernehmen */
export async function medenspieleAbgleichen(tx: Db, stand: NuligaStand, heute: string, wer: string, ab = heute): Promise<AbgleichErgebnis> {
  const r: AbgleichErgebnis = { neu: 0, geaendert: 0, unveraendert: 0, abgesagt: 0, gesperrt: 0, ohneSperre: 0, warnungen: [], protokoll: [] };
  const alle = await plaetzeLesen(tx, true);
  const frei = alle.filter((p) => p.art === 'FREI');   // nur Freiplätze (Plätze 1–5), nie die Halle
  const gruppen = (await gruppenLesen(tx)).filter((g) => g.aktiv);
  const gesehen = new Set<string>();
  const spiele = [...stand.spiele].sort((a, b) => `${a.b.datum}${a.b.uhrzeit}`.localeCompare(`${b.b.datum}${b.b.uhrzeit}`));
  const [stamm] = await tx`select name from tco.verein where id = 1`;
  const vereine = vereineJeClub(stand.spiele, (stamm?.name ?? null) as string | null);
  // Spielorte (Vereinskalender → Spielorte): Halle bzw. Anlage mit Koordinaten; ungeklärte Texte gesammelt fürs Protokoll
  let orte = await spielorteLesen(tx);
  const neueSpielorte: number[] = [];
  r.neueSpielorte = neueSpielorte;
  const ungeklaert = new Map<string, { text: string; n: number; grund: string }>();

  // Spielberichte: Spieltage und Spieler (Meldelisten) aller beteiligten Mannschaften – vor dem Lernen der Gruppen
  if (stand.portraits?.size) {
    const sb = await spielberichtDaten(tx, stand, ab);
    r.spieltage = sb.spieltage;
    r.meldelisten = sb.listen;
    r.protokoll.push(...sb.protokoll);
  }
  const gelernt = await mannschaftenLernen(tx, stand, vereine, ab);
  r.protokoll.push(...gelernt.protokoll);
  r.warnungen.push(...gelernt.warnungen);

  for (const x of spiele) {
    const { m, b } = x;
    const verein = vereine.get(clubVon(x)) ?? null;
    if (b.datum < ab) continue;                                      // vor dem Rückblick nicht anfassen
    const key = begegnungSchluessel(b);
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    const heim = istHeimspiel(b, verein);
    if (heim) r.heim = (r.heim ?? 0) + 1; else r.auswaerts = (r.auswaerts ?? 0) + 1;
    const tag = `${deDatum(b.datum)}${b.uhrzeit ? ` ${b.uhrzeit}` : ''} ${m.altersklasse}${heim ? '' : ' (auswärts)'}`;
    const [block] = await tx`select id, plaetze, aktiv, datum_von::text as datum, to_char(zeit_von, 'HH24:MI') as von from tco.platzbelegungen
                              where quelle = ${QUELLE_NULIGA} and ext_id = ${key}`;
    let [ev] = await tx`select id, abgesagt from tco.kal_events where nuliga_id = ${key}`;

    if (b.entfaellt) {
      if (ev && !ev.abgesagt) { await tx`update tco.kal_events set abgesagt = true where id = ${ev.id}`; r.abgesagt++; r.protokoll.push(`${tag}: in nuLiga zurückgezogen – Eintrag abgesagt`); }
      if (block?.aktiv) await tx`update tco.platzbelegungen set aktiv = false where id = ${block.id}`;
      continue;
    }

    // Sperre: nur bei Heimspielen auf der eigenen Anlage und mit Uhrzeit
    const n = bedarf(m.groesse);
    let sperre: { von: string; bis: string } | null = null;
    let zuordnung: number[] = [];
    if (heim && b.datum >= heute && imSommer(b.datum) && aufEigenerAnlage(x) && b.uhrzeit && frei.length) {   // Sperre nur Mai–September, nur Freiplätze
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
      if (heim && b.datum >= heute) r.ohneSperre++;
      // vergangene Spiele (Rückblick): bestehende Sperre bleiben lassen
      if (block?.aktiv && b.datum >= heute) await tx`update tco.platzbelegungen set aktiv = false where id = ${block.id}`;
      if (heim && b.datum >= heute && imSommer(b.datum) && aufEigenerAnlage(x) && !b.uhrzeit) r.warnungen.push(`${tag}: keine Uhrzeit in nuLiga – Plätze nicht gesperrt.`);
    }

    // Spielort: Winter Halle aus dem Spielplan, Sommer Heimspiel beim TCO, auswärts Spielplan bzw. Anlage des Gastgebers
    let so = spielortErmitteln(b, heim, clubVon(x) === NULIGA_CLUB, orte);
    // fehlt der Spielort, legt der Lauf ihn mit der Adresse aus nuLiga an (Routenplan bzw. Vereinsseite); ohne Adresse bleibt er ungeklärt
    if (so.status === 'UNGEKLAERT' && b.datum >= ab) {
      const v = spielortVorschlag(b, heim, clubVon(x) === NULIGA_CLUB, orte, stand.vereinsAdressen ?? []);
      if (v && !orte.some((o) => o.name.toLowerCase() === v.name.toLowerCase())) {
        try {
          const id = await tx.savepoint((sp) => spielortSpeichern(sp as unknown as Db, null, { ...v, aktiv: true }, wer));
          neueSpielorte.push(id);
          r.protokoll.push(`Spielort „${v.name}“ (${adresseText(v)}) automatisch angelegt – ${v.hinweis.replace(/^Automatisch aus nuLiga angelegt /, '')}`);
          orte = await spielorteLesen(tx);
          so = spielortErmitteln(b, heim, clubVon(x) === NULIGA_CLUB, orte);
        } catch (e) {
          r.warnungen.push(`Spielort „${v.name}“ konnte nicht angelegt werden: ${(e as Error).message}`);
        }
      }
    }
    const soText = so.nuliga || (so.status === 'UNGEKLAERT' ? (heim && clubVon(x) === NULIGA_CLUB ? 'TC Oberthal' : gastgeberName(b.heim)) : '');
    const [vorher] = await tx`select spielort_bestaetigt from tco.kal_events where nuliga_id = ${key}`;
    const soStatus = so.status === 'ABWEICHUNG' && so.spielort && Number(vorher?.spielort_bestaetigt) === so.spielort.id ? 'OK' : so.status;
    if (b.datum >= heute && soStatus === 'UNGEKLAERT') {
      const k = spielortSchluessel(soText);
      const u = ungeklaert.get(k) ?? { text: soText, n: 0, grund: so.grund };
      u.n++;
      ungeklaert.set(k, u);
    }
    if (b.datum >= heute && soStatus === 'ABWEICHUNG') r.warnungen.push(`${tag}: ${so.grund} („${so.nuliga}“) – unter Vereinskalender → Spielorte bestätigen.`);

    // Kalendereintrag
    const t = medenTexte(b, m, sperre ? platzText(zuordnung, frei) : '', sperre, heim,
      so.spielort ? { name: so.spielort.name, route: routenLink(so.spielort), eigen: so.spielort.eigen } : null);
    const em = eigeneMannschaft(stand, m, b, verein);
    const gruppeId = gelernt.zuordnung.get(mKey(em.konkurrenz, em.nr)) ?? null;
    const zeit = b.uhrzeit ?? '00:00';
    const ende = b.uhrzeit ? minuten(sperrEnde(b.uhrzeit, n.stunden)) - minuten(b.uhrzeit) : 0;
    if (!ev) {
      // bisher von Hand angelegt (Massenanlage aus dem Spielplan): gleicher Beginn, Art Mannschaft, gleiche Spiel-Nr. → übernehmen
      [ev] = await tx`select id, abgesagt from tco.kal_events
                       where nuliga_id is null and kategorie = 'MANNSCHAFT' and beginn = (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin'
                         and coalesce(beschreibung, '') ~ ${`Spiel-Nr\\.? ${b.nr}\\y`} limit 1`;
      if (ev) await tx`update tco.kal_events set nuliga_id = ${key} where id = ${ev.id}`;
    }
    // eigene Mannschaft am Termin: nur deren gemeldete Spieler melden sich an (kalender/logik.ts, medenSpieler)
    const werte = (s: Db) => s`
      titel = ${t.titel}, ort = ${t.ort}, beschreibung = ${t.beschreibung}, ganztags = ${!b.uhrzeit}, abgesagt = false,
      nuliga_konkurrenz = ${condense(em.konkurrenz)}, nuliga_nr = ${em.nr}, nuliga_verein = ${verein}, nuliga_saison = ${saisonZu(b.datum)},
      spielort_id = ${so.spielort?.id ?? null}, spielort_text = ${soText || null}, spielort_status = ${soStatus}, spielort_grund = ${so.grund},
      beginn = (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin',
      ende = case when ${ende}::int > 0 then ((${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin') + make_interval(mins => ${ende}::int) end`;
    if (ev) {
      const [alt] = await tx`select titel, ort, beschreibung, beginn, abgesagt from tco.kal_events where id = ${ev.id}`;
      await tx`update tco.kal_events set ${werte(tx)} where id = ${ev.id}`;
      // noch ohne Gruppe: die gelernte Gruppe der Mannschaft nachtragen (von Hand gesetzte Gruppen bleiben)
      if (gruppeId != null) await tx`update tco.kal_events set gruppen = ${[gruppeId]}::int[] where id = ${ev.id} and coalesce(cardinality(gruppen), 0) = 0`;
      const [neu] = await tx`select titel, ort, beschreibung, beginn, abgesagt from tco.kal_events where id = ${ev.id}`;
      if (JSON.stringify(alt) === JSON.stringify(neu)) r.unveraendert++;
      else { r.geaendert++; r.protokoll.push(`${tag}: aktualisiert${t.ort ? ` (${t.ort})` : ''}`); }
    } else {
      const gruppe = gruppeId != null ? { id: gruppeId } : gruppeZurLiga(m.name, gruppen) ?? gruppeZurLiga(m.altersklasse, gruppen);
      await tx`insert into tco.kal_events (titel, ort, beschreibung, kategorie, beginn, ende, ganztags, anmeldung, gruppen, erstellt_von, nuliga_id,
                                           nuliga_konkurrenz, nuliga_nr, nuliga_verein, nuliga_saison, homepage,
                                           spielort_id, spielort_text, spielort_status, spielort_grund)
               values (${t.titel}, ${t.ort}, ${t.beschreibung}, 'MANNSCHAFT', (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin',
                       case when ${ende}::int > 0 then ((${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin') + make_interval(mins => ${ende}::int) end,
                       ${!b.uhrzeit}, true, ${gruppe ? [gruppe.id] : []}::int[], ${wer}, ${key},
                       ${condense(em.konkurrenz)}, ${em.nr}, ${verein}, ${saisonZu(b.datum)}, ${heim},
                       ${so.spielort?.id ?? null}, ${soText || null}, ${soStatus}, ${so.grund})`;   // Heimspiele: „Auf der Homepage zeigen“ vorbelegt (#640)
      r.neu++;
      r.protokoll.push(`${tag}: angelegt${t.ort ? ` (${t.ort})` : ''}`);
    }
  }

  for (const u of ungeklaert.values()) {
    r.warnungen.push(`Spielort ungeklärt: „${u.text}“ (${u.n} Termin${u.n === 1 ? '' : 'e'}; ${u.grund}) – unter Vereinskalender → Spielorte zuordnen.`);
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
  clubs: string[] = [NULIGA_CLUB],
  /** Datenbank für die Spielberichte der Auswärtsspiele (ohne: werden nicht übernommen) */
  db?: Db,
): Promise<string> {
  const z = suchzeitraum(heute);
  const staende: NuligaStand[] = [];
  for (const club of clubs) {
    if (clubs.length > 1) log(`nuLiga-Verein ${club}`);
    try {
      const s = await nuligaAbrufen(z.von, z.bis, (t) => log(t), club);
      if (!s.mannschaften.length) { s.vollstaendig = false; s.fehler.push(`nuLiga-Verein ${club}: keine Mannschaften gefunden (Nummer falsch oder Seite geändert?)`); }
      staende.push(s);
    } catch (e) {
      staende.push({ mannschaften: [], spiele: [], vollstaendig: false, fehler: [`nuLiga-Verein ${club}: ${(e as Error).message}`] });
    }
  }
  const stand = staendeZusammen(staende);
  if (!stand.mannschaften.length) throw new Error(`In nuLiga wurden keine Mannschaften gefunden (Vereine ${clubs.join(', ')}; Seite geändert?). ${stand.fehler.join(' ')}`.trim());
  const vollstaendig = stand.vollstaendig;
  await portraitsAbrufen(stand, z.von, (t) => log(t));
  try {
    await vereinsAdressenAbrufen(stand, await imTx((tx) => spielorteLesen(tx)), z.von, (t) => log(t));
  } catch (e) {
    log(`Adressen der Vereine nicht gelesen – ${(e as Error).message}`, 'warnung');
  }
  stand.vollstaendig = vollstaendig;   // fehlende Spielerlisten sagen keine Spiele ab
  for (const f of stand.fehler) log(`Abruf fehlgeschlagen – ${f}`, 'warnung');
  const r = await imTx((tx) => medenspieleAbgleichen(tx, stand, heute, wer, z.von));
  for (const p of r.protokoll) log(p);
  for (const w of r.warnungen) log(w, 'warnung');
  // neue Spielorte: Koordinaten aus der Adresse (OpenStreetMap) – ungeprüft; Ort und Route im Termin zieht der nächste Lauf nach
  for (const id of r.neueSpielorte ?? []) {
    try {
      const o = (await imTx((tx) => spielorteLesen(tx))).find((x) => x.id === id);
      if (!o || o.lat != null || !adresseText(o)) continue;
      const [t] = await geokodieren(`${adresseText(o)}`);
      if (t) {
        await imTx((tx) => tx`update tco.spielorte set lat = ${t.lat}, lng = ${t.lng}, updated_at = now() where id = ${id} and lat is null`);
        log(`Spielort „${o.name}“: Koordinaten aus OpenStreetMap ${t.lat}, ${t.lng} (ungeprüft)`);
      } else log(`Spielort „${o.name}“: keine Koordinaten zur Adresse gefunden – Karte sucht nach Adresse`, 'warnung');
    } catch (e) {
      log(`Koordinaten für neuen Spielort nicht ermittelt – ${(e as Error).message}`, 'warnung');
    }
    await new Promise((res) => setTimeout(res, 1100));   // Nominatim: höchstens eine Anfrage je Sekunde
  }
  // Auswärtsspiele: Spielbericht aus nuLiga übernehmen (neue Ergebnisse und Korrekturen der letzten zwei Wochen)
  let auswaerts = '';
  if (db) {
    try {
      const { auswaertsImportieren } = await import('../sport/nuliga-bericht-abruf.js');
      const [v] = await db`select name from tco.verein where id = 1`;
      const ab = new Date(`${heute}T12:00:00Z`); ab.setUTCDate(ab.getUTCDate() - 14);
      const e = await auswaertsImportieren(db, stand, heute, imTx, log, { stammName: (v?.name as string | null) ?? null, abDatum: ab.toISOString().slice(0, 10) });
      if (e.neu || e.geaendert) auswaerts = `; Spielberichte aus nuLiga: ${e.neu} neu, ${e.geaendert} aktualisiert`;
    } catch (e) {
      log(`Spielberichte der Auswärtsspiele aus nuLiga fehlgeschlagen – ${(e as Error).message}`, 'warnung');
    }
  }
  const anzahl = stand.spiele.filter((s) => s.b.datum >= z.von).length;
  return `${anzahl} Spiel(e) in nuLiga (${r.heim ?? 0} Heim, ${r.auswaerts ?? 0} auswärts): ${r.neu} neu, ${r.geaendert} geändert, ${r.unveraendert} unverändert, ${r.abgesagt} abgesagt; `
    + `${r.gesperrt} mit Platzsperre${r.ohneSperre ? `, ${r.ohneSperre} ohne` : ''}`
    + `${r.meldelisten ? `; Spielberichte: ${r.spieltage} Spieltag(e), Spieler von ${r.meldelisten} Mannschaft(en)` : ''}`
    + auswaerts
    + `${r.warnungen.length ? ` – ${r.warnungen.length} Hinweis(e) im Protokoll` : ''}.`;
}
