import { BREITE, klemme, LAENGE, vz, type Punkt2 } from './platz';
import { STILE, type Profil } from './spieler';
import { alleBewerten, ampel, bewerten, SCHLAGARTEN, AUFSCHLAEGE, type Ampel, type Bewertung, type Lage, type Umfeld, type Wahl } from './taktik';

/**
 * Tennissimulator – der Coach: Zielzonen, Empfehlung mit Begründung und Bewertung der eigenen Entscheidung.
 * Bewertet wird die Entscheidung, nicht das Ergebnis: Ein guter Plan bleibt gut, auch wenn der Ball knapp ins Aus geht.
 */
export type Note = 'stark' | 'gut' | 'ok' | 'schwach';
export const NOTEN: Record<Note, { name: string; punkte: number }> = {
  stark: { name: 'Stark entschieden', punkte: 100 }, gut: { name: 'Gute Wahl', punkte: 80 }, ok: { name: 'Geht besser', punkte: 50 }, schwach: { name: 'Falsche Idee', punkte: 15 },
};
export const AMPEL: Record<Ampel, { name: string; text: string }> = {
  verteidigung: { name: 'Verteidigen', text: 'Du bist in Bedrängnis. Spiel hoch und lang, am besten cross, und hol dir Zeit zurück.' },
  neutral: { name: 'Aufbauen', text: 'Niemand hat einen Vorteil. Halte den Ball lang und warte auf den kürzeren Ball.' },
  angriff: { name: 'Angreifen', text: 'Das ist deine Gelegenheit. Jetzt darfst du Druck machen.' },
};
export interface Zone { ziel: Punkt2; wert: number; art: Wahl['art'] }
export interface Analyse {
  ampel: Ampel; beste: Bewertung; /** bis zu drei unterschiedliche gute Lösungen */ tipps: { b: Bewertung; name: string; grund: string }[];
  zonen: Zone[]; /** kleinster und größter Wert der Zonen */ spanne: [number, number];
}

/**
 * Chance auf den Punkt, wie der Coach sie ansetzt. `bewerten` rechnet nur bis zur nächsten Antwort des Gegners und überschätzt
 * deshalb Tempo und Winkel: Im ganzen Ballwechsel gleicht sich viel wieder aus. Die Zahlen sind an rund 6900 Schlägen aus 401
 * Lagen geeicht, die je 30-mal zu Ende gespielt wurden (docs/tco/tennissimulator.md, „Bewertung des Coachs“). Nur Coach und
 * Taktik-Wert rechnen so; der Computergegner und die Turnierspiele der Club-Tour bleiben bei `bewerten`.
 */
export function coachWert(l: Lage, b: Bewertung): number {
  if (l.aufschlag) return b.wert;
  const { ziel, art, vor } = b.wahl, tief = Math.abs(l.kontakt.ball.z);
  let z = 0;
  // lang durch die Mitte: kein Winkel für den Gegner, kaum eigene Fehler
  if (art !== 'stopp' && art !== 'lob' && Math.abs(ziel.x) < 1.1 && Math.abs(ziel.z) > 8.5) z += 0.06;
  if (art === 'druck') z -= 0.02;
  if (art === 'lob') z -= 0.04;
  // Stopp: gut aus dem Feld heraus und in Ruhe, schlecht von hinten und in Bedrängnis
  if (art === 'stopp') z += 0.5 * klemme((LAENGE - tief) / 6, 0, 1) - 0.1 - 0.33 * l.kontakt.druck;
  // Nachrücken lohnt sich nur aus dem Feld heraus; ein guter Stopp gewinnt auch ohne
  if (vor) z += (art === 'stopp' ? 0.075 : 0.15) * klemme((11.2 - tief) / 0.8, 0, 1);
  return b.imFeld * klemme(0.15 + 0.4 * b.zwang + 0.65 * (1 - b.zwang) * (1 - b.gefahr) + z, 0, 1);
}
const geeicht = (l: Lage, b: Bewertung): Bewertung => ({ ...b, wert: coachWert(l, b) });

export function zielName(l: Lage, w: Wahl, gegner: Profil): string {
  const s = l.schlaeger, v = vz(s), x = w.ziel.x, tief = Math.abs(w.ziel.z), bx = l.kontakt.ball.x;
  if (l.aufschlag) {
    const aussen = Math.abs(x) > BREITE * 0.62, mitte = Math.abs(x) < BREITE * 0.36;
    return aussen ? 'nach außen' : mitte ? 'durch die Mitte (T-Linie)' : 'auf den Körper';
  }
  // Rückhandseite des Gegners (Rechtshänder: aus Sicht des Schlägers rechts)
  const rh = (gegner.hand === 'rechts' ? 1 : -1) * v;
  const seite = Math.abs(x) < 1.1 ? 'durch die Mitte' : Math.abs(bx) < 0.9 ? (x * v > 0 ? 'nach rechts' : 'nach links') : x * bx < 0 ? 'cross' : 'longline';
  const hand = Math.abs(x) < 1.1 ? '' : x * rh > 0 ? ' auf die Rückhand' : ' auf die Vorhand';
  const laenge = w.art === 'stopp' ? '' : tief > 9.8 ? 'lang ' : tief < 7 ? 'kurz ' : '';
  return `${laenge}${seite}${hand}`.trim();
}
export function wahlName(l: Lage, w: Wahl, gegner: Profil): string {
  const art = l.aufschlag ? `${AUFSCHLAEGE[w.art as keyof typeof AUFSCHLAEGE]?.name ?? ''}-Aufschlag` : l.kontakt.volley && (w.art === 'topspin' || w.art === 'slice' || w.art === 'druck')
    ? (l.kontakt.ball.y > 2.15 ? 'Schmetterball' : 'Volley') : SCHLAGARTEN[w.art as keyof typeof SCHLAGARTEN]?.name ?? '';
  return `${art} ${zielName(l, w, gegner)}${w.vor ? ', dann ans Netz' : ''}`;
}
const zehn = (p: number) => `${Math.round(p * 10)} von 10`;

function grund(l: Lage, b: Bewertung, u: Umfeld, a: Ampel): string {
  const s = l.schlaeger, er = u.profile[s === 0 ? 1 : 0], w = b.wahl, teile: string[] = [];
  const x = w.ziel.x, bx = l.kontakt.ball.x, cross = Math.abs(bx) >= 0.9 && x * bx < 0 && Math.abs(x) > 1.1;
  if (l.aufschlag) {
    if (w.art === 'kick') teile.push('Der Kick fliegt hoch übers Netz und kommt sicher ins Feld.');
    if (w.art === 'gerade') teile.push('Mit Tempo bleibt dem Rückschläger wenig Zeit.');
    if (w.art === 'slice') teile.push('Der Slice zieht den Rückschläger aus dem Feld.');
    if (b.antwort) teile.push(b.antwort.schlag === 'RH' ? 'Der Return kommt von der Rückhand.' : 'Der Return kommt von der Vorhand.');
    if (w.vor) teile.push('Mit dem Aufschlag im Rücken stehst du früh am Netz.');
    return teile.join(' ');
  }
  if (!b.antwort) teile.push('Diesen Ball erreicht der Gegner nicht mehr.');
  else if (b.zwang > 0.45) teile.push(`Der Gegner muss ${b.laufGegner.toFixed(0)} m laufen und trifft den Ball nur in Bedrängnis.`);
  else if (b.laufGegner > 4.2) teile.push(`Der Gegner muss ${b.laufGegner.toFixed(0)} m laufen, die andere Seite wird frei.`);
  if (w.art === 'stopp') teile.push('Der Gegner steht weit hinten, der Weg nach vorn ist lang.');
  if (w.art === 'lob') teile.push(a === 'verteidigung' ? 'Der hohe Ball verschafft dir Zeit, zurück in die Mitte zu kommen.' : 'Der Ball geht über den Netzspieler hinweg.');
  if (cross && w.art !== 'stopp') teile.push('Cross ist das Netz tiefer und der Platz länger, und du musst weniger weit zurück in die Stellung.');
  if (!cross && Math.abs(x) > 1.1 && Math.abs(bx) >= 0.9 && b.antwort) teile.push('Longline nimmt dem Gegner Zeit, öffnet aber deine Cross-Seite: nur bei gutem Stand zum Ball.');
  if (Math.abs(x) <= 1.1 && w.art !== 'stopp' && w.art !== 'lob') teile.push('Durch die Mitte hat der Gegner keinen Winkel.');
  if (b.antwort && Math.abs(x) > 1.1) {
    const rh = b.antwort.schlag === 'RH';
    if (rh && er.rueckhand <= er.vorhand) teile.push('Die Rückhand ist seine schwächere Seite.');
  }
  if (w.vor) teile.push('Am Netz nimmst du ihm die Zeit und machst den Winkel zu.');
  if (w.art === 'slice' && !l.kontakt.volley && a !== 'angriff') teile.push('Der Slice bleibt flach, der Gegner kann nicht angreifen.');
  if (b.imFeld > 0.9 && teile.length < 2) teile.push(`Der Schlag kommt in ${zehn(b.imFeld)} Fällen ins Feld.`);
  return teile.slice(0, 3).join(' ');
}

/** `nur` (Übungen): nur Schläge innerhalb des Schwerpunkts – Empfehlung, Zielzonen und Bestwert richten sich danach */
export function analysieren(l: Lage, u: Umfeld, nur?: (w: Wahl) => boolean): Analyse {
  const alle = alleBewerten(l, u, nur).map((b) => geeicht(l, b)).sort((a, b) => b.wert - a.wert), beste = alle[0], er = u.profile[l.schlaeger === 0 ? 1 : 0];
  // Steht der Gegner so schlecht, dass ein Schlag den Punkt wahrscheinlich bringt, ist es eine Gelegenheit
  const a0 = ampel(l), a: Ampel = a0 === 'neutral' && !l.aufschlag && beste.wert > 0.52 ? 'angriff' : a0;
  // Zonen: je Ziel der beste Wert (ohne Netzangriff doppelt zu zählen)
  const z = new Map<string, Zone>();
  for (const b of alle) {
    const k = `${b.wahl.ziel.x}|${b.wahl.ziel.z}`, alt = z.get(k);
    if (!alt || alt.wert < b.wert) z.set(k, { ziel: b.wahl.ziel, wert: b.wert, art: b.wahl.art });
  }
  const zonen = [...z.values()];
  const tipps: Analyse['tipps'] = [];
  for (const b of alle) {
    if (tipps.length >= 3 || b.wert < beste.wert - 0.07) break;
    if (tipps.some((t) => Math.hypot(t.b.wahl.ziel.x - b.wahl.ziel.x, t.b.wahl.ziel.z - b.wahl.ziel.z) < 3 || (t.b.wahl.art === b.wahl.art && t.b.wahl.vor === b.wahl.vor && Math.abs(t.b.wahl.ziel.x - b.wahl.ziel.x) < 3.2))) continue;
    tipps.push({ b, name: wahlName(l, b.wahl, er), grund: grund(l, b, u, a) });
  }
  return { ampel: a, beste, tipps, zonen, spanne: [Math.min(...zonen.map((x) => x.wert)), Math.max(...zonen.map((x) => x.wert))] };
}

export interface Urteil {
  note: Note; punkte: number; /** Chance auf den Punkt mit deiner Wahl und mit der Empfehlung */ wert: number; bestWert: number;
  titel: string; text: string; empfehlung: string; grund: string; deine: string; entschieden: boolean;
}
/** Bewertung der eigenen Entscheidung gegenüber der besten Lösung */
export function urteilen(l: Lage, wahl: Wahl, an: Analyse, u: Umfeld, entschieden = true): Urteil {
  const er = u.profile[l.schlaeger === 0 ? 1 : 0], m = geeicht(l, bewerten(l, wahl, u)), b = an.beste, d = b.wert - m.wert;
  const note: Note = d < 0.05 ? 'stark' : d < 0.11 ? 'gut' : d < 0.2 ? 'ok' : 'schwach';
  const punkte = Math.round(Math.max(0, Math.min(100, 100 - d * 300)));
  const t: string[] = [];
  if (!entschieden) t.push('Du hast nichts gewählt, deshalb ging der Ball sicher in die Mitte.');
  if (note === 'stark') t.push(grund(l, m, u, an.ampel) || 'Das passt zur Lage.');
  else {
    if (m.imFeld < b.imFeld - 0.1) {
      t.push(`Zu viel Risiko: Dein Schlag kommt nur in ${zehn(m.imFeld)} Fällen ins Feld, die Empfehlung in ${zehn(b.imFeld)}.`);
      if (an.ampel === 'verteidigung') t.push('In Bedrängnis gewinnt man den Punkt selten direkt.');
      else if (Math.abs(wahl.ziel.x) > 3.3 || Math.abs(wahl.ziel.z) > 10.9) t.push('Ziele einen guten Meter neben die Linien.');
    }
    if (m.antwort && m.gefahr > b.gefahr + 0.07) {
      const kurz = Math.abs(wahl.ziel.z) < 8 && wahl.art !== 'stopp';
      t.push(kurz ? 'Dein Ball ist zu kurz, der Gegner kann aus dem Feld heraus angreifen.' : m.eigenerDruck > 0.5 ? 'Danach ist deine Seite offen und du kommst nicht mehr rechtzeitig hin.' : 'Der Gegner trifft den Ball in Ruhe und übernimmt den Ballwechsel.');
    }
    if (m.antwort && b.zwang > m.zwang + 0.12 && t.length < 2) t.push('Du setzt den Gegner zu wenig unter Druck, da war mehr drin.');
    if (wahl.art === 'stopp' && m.antwort && m.antwort.druck < 0.5) t.push('Der Stopp lohnt sich nur, wenn der Gegner weit hinter der Grundlinie steht und du im Feld.');
    if (wahl.vor && !b.wahl.vor && m.gefahr > b.gefahr + 0.04) t.push('Der Angriffsball war nicht gut genug, um ans Netz nachzurücken.');
    if (!wahl.vor && b.wahl.vor && t.length < 2) t.push('Nach diesem Ball lohnt sich der Weg ans Netz.');
    if (t.length === (entschieden ? 0 : 1)) t.push('Die Empfehlung bringt dich etwas besser in den Ballwechsel.');
  }
  return {
    note, punkte, wert: m.wert, bestWert: b.wert, titel: entschieden ? NOTEN[note].name : 'Keine Entscheidung', text: t.slice(0, 3).join(' '),
    empfehlung: wahlName(l, b.wahl, er), grund: grund(l, b, u, an.ampel), deine: wahlName(l, wahl, er), entschieden,
  };
}

/** Hinweis zur eigenen Stellung nach dem Schlag */
export function stellungsText(abweichung: number): string | null {
  return abweichung > 1.6 ? 'Stell dich auf die Winkelhalbierende: nach einem Ball in die Ecke leicht versetzt zur selben Seite.' : null;
}

export interface Bilanz { schlaege: number; schnitt: number; noten: Record<Note, number>; hinweise: string[] }
/** Auswertung nach dem Match oder der Übung aus allen Urteilen */
export function bilanz(urteile: { u: Urteil; ampel: Ampel; art: Wahl['art']; imFeld: number; ausgang: string }[], gegner: Profil): Bilanz {
  const noten: Record<Note, number> = { stark: 0, gut: 0, ok: 0, schwach: 0 };
  for (const x of urteile) noten[x.u.note]++;
  const n = urteile.length, schnitt = n ? Math.round(urteile.reduce((a, x) => a + x.u.punkte, 0) / n) : 0, h: string[] = [];
  const weg = urteile.filter((x) => x.ausgang === 'verstoss').length;
  if (weg) h.push(`Du hast den Schwerpunkt der Übung ${weg === 1 ? 'einmal' : `${weg}-mal`} verlassen. Das kostet jedes Mal den Punkt und zählt mit 0 in den Taktik-Wert.`);
  const anteil = (f: (x: (typeof urteile)[number]) => boolean, von = urteile) => (von.length ? von.filter(f).length / von.length : 0);
  const vert = urteile.filter((x) => x.ampel === 'verteidigung'), ang = urteile.filter((x) => x.ampel === 'angriff');
  if (vert.length >= 3 && anteil((x) => x.art === 'druck' || x.imFeld < 0.6, vert) > 0.34) h.push('In Bedrängnis suchst du zu oft den direkten Punkt. Spiel dort hoch und lang cross und komm zurück in die Mitte.');
  if (ang.length >= 3 && anteil((x) => x.u.note === 'ok' || x.u.note === 'schwach', ang) > 0.45) h.push('Kurze Bälle nutzt du zu selten. Greif sie an und rück ans Netz nach.');
  if (n >= 6 && anteil((x) => x.imFeld < 0.62) > 0.3) h.push('Du spielst oft zu nah an die Linien. Ein Meter Sicherheit kostet wenig Druck und spart viele Fehler.');
  if (n >= 6 && anteil((x) => x.ausgang === 'netz' || x.ausgang === 'aus') > 0.28) h.push('Fast jeder dritte deiner Schläge war ein Fehler. Verlängere die Ballwechsel, die meisten Punkte im Vereinstennis enden durch Fehler.');
  if (n >= 6 && anteil((x) => !x.u.entschieden) > 0.25) h.push('Entscheide früher: Leg dein Ziel fest, sobald der Gegner den Ball getroffen hat.');
  h.push(`Gegen ${gegner.name} (${STILE[gegner.stil].name}): ${STILE[gegner.stil].tipp}`);
  return { schlaege: n, schnitt, noten, hinweise: h.slice(0, 4) };
}
export { LAENGE };
