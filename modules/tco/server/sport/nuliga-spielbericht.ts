/**
 * Spielbericht aus nuLiga lesen (stb.liga.nu, öffentliche Seite „Spielbericht“ einer Begegnung, ohne Anmeldung) – für
 * Auswärtsspiele, bei denen der Gastgeber das Ergebnis in nuLiga erfasst: Aufstellung und Sätze werden als Vorschlag in
 * die Maske übernommen (wie beim Foto: nichts wird gespeichert, der Mensch prüft und sichert).
 *
 * Diese Datei hat bewusst keine Importe aus Datenbank oder Routen – reine Text- und Zuordnungslogik (Tests ohne Datenbank).
 *
 * Aufbau der Seite: Überschrift „<Liga> <Heim> : <Gast> - 7:7, Termin: Sa. 07.11.2026 17:00“, darunter je eine Tabelle
 * „Einzel“ und „Doppel“ mit den Zeilen
 *   Nr. | Name, Vorname (Rang, LK) | … | Nr. | Name, Vorname (Rang, LK) | … | 1.Satz | 2.Satz | 3.Satz | Matches | Sätze | Games
 * (im Doppel: Positionen „1<br>4“ | Doppel-Nr. | beide Partner untereinander – je Seite). Gelesen wird über die Form der Zeile – die letzten
 * drei Zellen sind Matches/Sätze/Games, die drei davor die Sätze, davor die Spieler –, nicht über feste Spaltennummern.
 *
 * Zuordnung der Spieler: über den Rang der Meldeliste, am Nachnamen gegengeprüft; sonst über den Namen. Wer in der
 * Meldeliste des Portals fehlt, wird mit Rang und Namen aus nuLiga übernommen (mit Hinweis).
 * Wertung: Ergeben die Sätze kein fertiges Spiel, nuLiga nennt aber einen Sieger, wird „Aufgabe“ eingetragen; fehlt eine
 * Seite ganz, „kampflos“. Zum Schluss wird das Gesamtergebnis mit dem aus nuLiga verglichen.
 */
import { htmlText } from '../kalender/nuliga-spielplan.js';
import { gleich, type Hinweis, type ListenSpieler, type Vorschlag } from './bogen-erkennung.js';
import { berichtWerten, formatAnpassen, leeresMatch, matchWerten, type SbDaten, type SbFormat, type SbMatch, type SbSeite, type SbSpieler } from './spielbericht-logik.js';

export const NULIGA_BERICHT = 'https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/meetingReport';
/** Adresse des Spielberichts – immer selbst gebaut (nie einer Adresse aus der Seite folgen) */
export const berichtUrl = (meeting: string) => `${NULIGA_BERICHT}?meeting=${encodeURIComponent(meeting)}&federation=STB`;

type Paar = [number, number];
export interface NuBerichtSpieler { nachname: string; vorname: string; /** Rang der Meldeliste, falls angegeben */ rang: number | null }
export interface NuBerichtMatch {
  heim: NuBerichtSpieler[]; gast: NuBerichtSpieler[];
  /** bis zu drei Sätze [Heim, Gast]; der dritte ist der Match-Tiebreak */
  saetze: Paar[];
  matches: Paar | null; saetzeSumme: Paar | null; spiele: Paar | null;
  /** „w.o.“, „kampflos“ oder „nicht angetreten“ steht in der Zeile */
  kampflos: boolean;
  /** Zeile als Text (zum Nachsehen) */
  text: string;
}
export interface NuBericht {
  titel: string;
  /** JJJJ-MM-TT aus „Termin: …“ */
  datum: string | null;
  heim: string; gast: string;
  einzel: NuBerichtMatch[]; doppel: NuBerichtMatch[];
  /** Gesamtergebnis (Matches) aus der Überschrift bzw. der Summenzeile */
  gesamt: Paar | null;
}

const paar = (t: string): Paar | null => { const m = /^(\d{1,2})\s*:\s*(\d{1,2})$/.exec(t.trim()); return m ? [Number(m[1]), Number(m[2])] : null; };
const ABWESEND = /nicht\s+(angetreten|anwesend)|unbekannt|wird\s+nachgenannt|^n\.\s*a\.?$/i;
const KAMPFLOS = /\bw\.\s?o\b|kampflos|nicht\s+angetreten/i;

/** Spieler einer Zelle: „Kuhn, Patrik (2, LK4,1)“; im Doppel zwei, getrennt durch Zeilenumbruch */
export function spielerAusZelle(html: string): NuBerichtSpieler[] {
  const out: NuBerichtSpieler[] = [];
  for (const teil of html.split(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/i)) {
    const t = htmlText(teil);
    if (!/[a-zäöüß]{2}/i.test(t) || ABWESEND.test(t)) continue;
    // in der Klammer: Rang (erste Zahl, die nicht zur LK gehört) und LK
    const klammer = /\(([^)]*)\)\s*$/.exec(t)?.[1] ?? '';
    const rang = /(?:^|[,;\s])(\d{1,3})(?=\s*(?:[,;]|$))/.exec(klammer.replace(/LK\s*\d{1,2}(?:[.,]\d)?/gi, ''))?.[1];
    const name = t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const [nach, ...vor] = name.split(',');
    out.push({ nachname: nach.trim(), vorname: vor.join(',').trim(), rang: rang ? Number(rang) : null });
  }
  return out;
}

/** Spielbericht-Seite lesen; null, wenn die Seite keine Spielzeilen enthält */
export function spielberichtLesen(html: string): NuBericht | null {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const titel = h1 ? htmlText(h1[1]) : '';
  const termin = /Termin:?\s*(?:[A-Za-z]{2}\.?\s*)?(\d{2})\.(\d{2})\.(\d{4})/.exec(titel);
  const kopfErgebnis = /\s-\s(\d{1,2}):(\d{1,2})\s*,/.exec(titel);
  const r: NuBericht = {
    titel, datum: termin ? `${termin[3]}-${termin[2]}-${termin[1]}` : null, heim: '', gast: '', einzel: [], doppel: [],
    gesamt: kopfErgebnis ? [Number(kopfErgebnis[1]), Number(kopfErgebnis[2])] : null,
  };
  let abschnitt: 'einzel' | 'doppel' | null = null;
  // Überschriften „Einzel“ / „Doppel“ stehen je nach Fassung in oder vor der Tabelle – deshalb der Reihe nach lesen
  for (const teil of html.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>|<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    if (teil[1] != null) {
      const t = htmlText(teil[1]);
      if (/^einzel\b/i.test(t)) abschnitt = 'einzel'; else if (/^doppel\b/i.test(t)) abschnitt = 'doppel';
      if (teil[2] == null) continue;
    }
    const zeile = teil[2] ?? '';
    const zellen = [...zeile.matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => ({ kopf: c[1].toLowerCase() === 'h', html: c[2], text: htmlText(c[2]) }));
    if (!zellen.length) continue;
    const ganz = zellen.map((c) => c.text).join(' ').trim();
    if (/^einzel\b/i.test(ganz)) abschnitt = 'einzel'; else if (/^doppel\b/i.test(ganz)) abschnitt = 'doppel';
    // Kopfzeile: Heim | Gast | 1.Satz | …
    const satz1 = zellen.findIndex((c) => /^1\.\s*Satz$/i.test(c.text));
    if (satz1 >= 0) {
      const namen = zellen.slice(0, satz1).map((c) => c.text).filter((t) => /[a-zäöüß]{2}/i.test(t));
      if (namen.length >= 2 && !r.heim) { r.heim = namen[0]; r.gast = namen[1]; }
      continue;
    }
    if (zellen.length < 8 || zellen.every((c) => c.kopf)) continue;
    const ende = zellen.slice(-3), saetzeZ = zellen.slice(-6, -3), vorn = zellen.slice(0, -6);
    if (!ende.every((c) => c.text === '' || paar(c.text))) continue;
    // Spielerzellen: die ersten beiden Zellen mit Namen (Buchstaben). Daneben stehen je nach Zeile laufende Nr. und
    // Positionsnummern – im Doppel „1<br>4“ (zwei Zahlen), deshalb zählt nur, wo Buchstaben stehen
    const namen = vorn.filter((c) => /[a-zäöüß]{2}/i.test(c.text));
    const [zh, zg] = namen;
    const heim = zh ? spielerAusZelle(zh.html) : [], gast = zg ? spielerAusZelle(zg.html) : [];
    if (!heim.length && !gast.length) continue;   // Summenzeile
    const m: NuBerichtMatch = {
      heim, gast, saetze: saetzeZ.map((c) => paar(c.text)).filter((p): p is Paar => !!p),
      matches: paar(ende[0].text), saetzeSumme: paar(ende[1].text), spiele: paar(ende[2].text),
      kampflos: KAMPFLOS.test(ganz), text: zellen.map((c) => c.text).filter(Boolean).join(' | '),
    };
    // ohne Überschrift entscheidet die Zahl der Spieler je Seite
    const art = Math.max(heim.length, gast.length) >= 2 ? 'doppel' : abschnitt ?? 'einzel';
    r[art].push(m);
  }
  return r.einzel.length || r.doppel.length ? r : null;
}

// ---------------------------------------------------------------- Vorschlag für die Maske

const SEITE = { a: 'Heim', b: 'Gast' } as const;
const zuSb = (s: ListenSpieler): SbSpieler => ({ rang: s.rang, name: `${s.vorname} ${s.nachname}`.replace(/\s+/g, ' ').trim(), id_nr: s.id_nr, mannschaft: s.mannschaft });

/** Spieler aus nuLiga in der Meldeliste finden: Rang + Nachname, sonst eindeutig über den Namen */
export function spielerZuordnen(p: NuBerichtSpieler, liste: ListenSpieler[]): { spieler: SbSpieler; hinweis: string | null } {
  const nach = gleich(p.nachname), vor = gleich(p.vorname);
  const gleicherName = (l: ListenSpieler) => gleich(l.nachname) === nach && (!vor || !gleich(l.vorname) || gleich(l.vorname).split(' ')[0] === vor.split(' ')[0]);
  const perRang = p.rang != null ? liste.find((l) => l.rang === p.rang) : undefined;
  if (perRang && gleich(perRang.nachname) === nach) return { spieler: zuSb(perRang), hinweis: null };
  const perName = liste.filter(gleicherName);
  const name = `${p.vorname} ${p.nachname}`.replace(/\s+/g, ' ').trim();
  if (perName.length === 1) {
    return {
      spieler: zuSb(perName[0]),
      hinweis: p.rang != null && perName[0].rang !== p.rang ? `${name}: nuLiga nennt Melde-Pos. ${p.rang}, in der Meldeliste des Portals steht ${perName[0].rang} – Meldeliste prüfen.` : null,
    };
  }
  return {
    spieler: { rang: p.rang, name, id_nr: null, mannschaft: null },
    hinweis: liste.length ? `${name}${p.rang != null ? ` (Melde-Pos. ${p.rang})` : ''} steht nicht ${perName.length > 1 ? 'eindeutig ' : ''}in der Meldeliste des Portals – aus nuLiga übernommen.` : null,
  };
}

const paarText = (p: Paar | null) => (p ? `${p[0]}:${p[1]}` : '–');

/**
 * Vorschlag aus dem nuLiga-Spielbericht: Aufstellung und Ergebnisse ersetzen die der Maske; Format, Oberschiedsrichter,
 * Zuschauer, Zeiten und Bemerkungen bleiben. `teams`: Heim und Gast des Spieltags im Portal – führt nuLiga die Begegnung
 * andersherum, werden die Seiten getauscht.
 */
export function vorschlagAusNuliga(nu: NuBericht, heim: ListenSpieler[], gast: ListenSpieler[], aktuell: SbDaten, teams?: { heim: string; gast: string }): Vorschlag {
  const hinweise: Hinweis[] = [];
  let getauscht = false;
  if (teams && nu.heim && nu.gast) {
    const [nh, ng, th, tg] = [nu.heim, nu.gast, teams.heim, teams.gast].map(gleich);
    if (nh === tg && ng === th && nh !== ng) getauscht = true;
    else if (nh !== th || ng !== tg) hinweise.push({ bereich: 'Begegnung', text: `nuLiga nennt „${nu.heim} : ${nu.gast}“ – bitte prüfen, ob das diese Begegnung ist.` });
  }
  const drehen = (p: Paar | null): Paar | null => (p && getauscht ? [p[1], p[0]] : p);
  const ne = nu.einzel.length, nd = nu.doppel.length;
  const format: SbFormat = ne > 4 || nd > 2 ? '6er' : ne > 0 || nd > 0 ? '4er' : aktuell.format;
  const d = formatAnpassen(structuredClone(aktuell), format);
  if (ne > d.einzel.length) hinweise.push({ bereich: 'Einzel', text: `nuLiga nennt ${ne} Einzel – übernommen sind ${d.einzel.length}.` });
  if (nd > d.doppel.length) hinweise.push({ bereich: 'Doppel', text: `nuLiga nennt ${nd} Doppel – übernommen sind ${d.doppel.length}.` });
  if (!heim.length || !gast.length) {
    hinweise.push({ bereich: 'Meldeliste', text: `Für ${[!heim.length ? 'Heim' : '', !gast.length ? 'Gast' : ''].filter(Boolean).join(' und ')} gibt es im Portal keine Meldeliste – Spieler mit Namen und Melde-Pos. aus nuLiga übernommen.` });
  }
  let spieler = 0, saetze = 0;

  const uebernehmen = (art: 'einzel' | 'doppel', liste: NuBerichtMatch[], titel: string) => {
    d[art].forEach((_, i) => {
      const n = liste[i];
      const bereich = `${titel} ${i + 1}`;
      const m: SbMatch = leeresMatch(art === 'doppel');
      d[art][i] = m;
      if (!n) { hinweise.push({ bereich, text: 'steht nicht im nuLiga-Spielbericht – bitte von Hand eintragen.' }); return; }
      const seiten = { a: getauscht ? n.gast : n.heim, b: getauscht ? n.heim : n.gast };
      for (const s of ['a', 'b'] as const) {
        const meldeliste = s === 'a' ? heim : gast;
        m[s].forEach((_x, k) => {
          const p = seiten[s][k];
          if (!p) return;
          const z = spielerZuordnen(p, meldeliste);
          m[s][k] = z.spieler; spieler++;
          if (z.hinweis) hinweise.push({ bereich: `${bereich}, ${SEITE[s]}`, text: z.hinweis });
        });
      }
      const matches = drehen(n.matches);
      const nuSieger: SbSeite | null = matches && matches[0] !== matches[1] ? (matches[0] > matches[1] ? 'a' : 'b') : null;
      const gelesen = n.saetze.slice(0, 3).map((p) => drehen(p)!);
      const fehlt = (['a', 'b'] as const).filter((s) => !seiten[s].length);
      if (fehlt.length === 2) { hinweise.push({ bereich, text: 'ohne Spieler in nuLiga – bitte von Hand eintragen.' }); return; }
      if (fehlt.length === 1 || n.kampflos) {
        // kampflos: Sieger laut nuLiga, sonst die Seite, die angetreten ist
        const sieger = nuSieger ?? (fehlt.length === 1 ? (fehlt[0] === 'a' ? 'b' : 'a') : null);
        m.wertung = 'wo'; m.sieger = sieger;
        hinweise.push({ bereich, text: sieger ? `kampflos für ${SEITE[sieger]} gewertet – bitte prüfen.` : 'kampflos, Sieger in nuLiga nicht erkennbar – bitte wählen.' });
        if (sieger) saetze++;
        return;
      }
      gelesen.forEach((p, j) => { m.saetze[j] = [p[0], p[1]]; });
      if (!gelesen.length && !nuSieger) { hinweise.push({ bereich, text: 'in nuLiga steht noch kein Ergebnis.' }); return; }
      let e = matchWerten(m);
      if (e.status !== 'fertig' && nuSieger) {
        // Sätze ergeben kein fertiges Spiel, nuLiga nennt aber einen Sieger → Aufgabe
        const aufgabe: SbMatch = { ...m, wertung: 'aufgabe', sieger: nuSieger };
        const ea = matchWerten(aufgabe);
        if (ea.status === 'fertig') {
          m.wertung = 'aufgabe'; m.sieger = nuSieger; e = ea;
          hinweise.push({ bereich, text: `Sätze ${gelesen.map(paarText).join(' ') || '–'} unvollständig – als Aufgabe gewertet, Sieger laut nuLiga ${SEITE[nuSieger]}. Bitte prüfen.` });
        }
      }
      if (e.status !== 'fertig') { hinweise.push({ bereich, text: `Sätze ${gelesen.map(paarText).join(' ') || '–'} ergeben kein gültiges Ergebnis – bitte prüfen.` }); return; }
      saetze++;
      if (nuSieger && e.sieger !== nuSieger) hinweise.push({ bereich, text: `Die Sätze ergeben einen Sieg für ${SEITE[e.sieger!]}, nuLiga wertet für ${SEITE[nuSieger]} – bitte prüfen.` });
      else {
        const sp = drehen(n.spiele), sa = drehen(n.saetzeSumme);
        if ((sa && (sa[0] !== e.saetze[0] || sa[1] !== e.saetze[1])) || (sp && (sp[0] !== e.spiele[0] || sp[1] !== e.spiele[1]))) {
          hinweise.push({ bereich, text: `nuLiga zählt Sätze ${paarText(sa)} und Spiele ${paarText(sp)}, das Portal ${e.saetze[0]}:${e.saetze[1]} und ${e.spiele[0]}:${e.spiele[1]} – bitte prüfen (Aufgabe oder kampflos?).` });
        }
      }
    });
  };
  uebernehmen('einzel', nu.einzel, 'Einzel');
  uebernehmen('doppel', nu.doppel, 'Doppel');

  // Gegenprobe: Gesamtergebnis (Match-Punkte) wie in nuLiga?
  const gesamt = drehen(nu.gesamt);
  const p = berichtWerten(d).summe.punkte;
  if (gesamt && (gesamt[0] !== p[0] || gesamt[1] !== p[1])) {
    hinweise.unshift({ bereich: 'Gesamtergebnis', text: `nuLiga nennt ${gesamt[0]}:${gesamt[1]}, die übernommenen Spiele ergeben ${p[0]}:${p[1]} – bitte die Zeilen vergleichen.` });
  }
  const zeile = (t: string, l: NuBerichtMatch[]) => l.map((m, i) => `${t} ${i + 1}: ${m.text}`);
  return {
    daten: d, hinweise, erkannt: { einzel: Math.min(ne, d.einzel.length), doppel: Math.min(nd, d.doppel.length), spieler, saetze }, quelle: 'nuliga',
    text: [nu.titel, getauscht ? '(Heim und Gast gegenüber nuLiga getauscht)' : '', ...zeile('Einzel', nu.einzel), ...zeile('Doppel', nu.doppel),
      gesamt ? `Gesamt laut nuLiga ${gesamt[0]}:${gesamt[1]}, übernommen ${p[0]}:${p[1]}` : ''].filter(Boolean).join('\n'),
  };
}

// ---------------------------------------------------------------- Begegnung in nuLiga finden

export interface BegegnungZeile { datum: string; nr: string; heim: string; gast: string; meeting?: string | null }
/** dieselbe Begegnung: gleicher Tag und gleiche Mannschaften (auch vertauscht), sonst gleicher Tag, Spiel-Nr. und eine Mannschaft */
export function begegnungFinden<T extends BegegnungZeile>(zeilen: T[], st: { datum: string; nr: string; heim: string; gast: string }): T | null {
  const h = gleich(st.heim), g = gleich(st.gast);
  const amTag = zeilen.filter((b) => b.datum === st.datum);
  return amTag.find((b) => (gleich(b.heim) === h && gleich(b.gast) === g) || (gleich(b.heim) === g && gleich(b.gast) === h))
    ?? amTag.find((b) => !!st.nr && b.nr === st.nr && [gleich(b.heim), gleich(b.gast)].some((t) => t === h || t === g))
    ?? null;
}
