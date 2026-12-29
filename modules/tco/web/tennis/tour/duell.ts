import { Punkt, type Ereignis } from '../logik/ablauf';
import { BELAEGE, zufall, type BelagId, type Seite } from '../logik/platz';
import type { PlanId, Profil } from '../logik/spieler';
import type { Umfeld } from '../logik/taktik';
import { FORMATE, feld, neuerStand, punkt, type FormatId, type Stand } from '../logik/zaehlen';
import { planBonus } from './plan';

/**
 * Club-Tour – ein Spiel zweier Tour-Spieler, das der Computer nach den Matchplänen spielt. Der Verlauf hängt nur von
 * den Eingaben ab (Saat, Profile, Pläne): Der Server rechnet das Ergebnis, der Browser spielt dasselbe Spiel in 3D nach.
 * `wechsel`: Taktikwechsel – gilt ab dem Spiel mit dieser laufenden Nummer (0 = erstes Spiel). Bis dahin verläuft das
 * Spiel Punkt für Punkt gleich, weil jeder Punkt seine eigene Zufallsfolge aus Saat und Punktnummer bekommt.
 * `version`: Fassung des Motors, mit der das Spiel gerechnet wurde. Stimmt sie nicht mit `MOTOR_VERSION` überein,
 * lässt sich das Spiel nicht mehr nachspielen (der Verlauf wäre ein anderer).
 */
export const MOTOR_VERSION = 3;
/** Sekunden Spielzeit zwischen dem Ende eines Punkts und dem Beginn des nächsten */
export const PUNKT_PAUSE = 2.2;
/** So viel besser (in LK-Stufen) spielt ein Spieler, solange sein Charakterzug greift */
const ZUG_BONUS = 0.8;

export interface DuellOpt {
  saat: number; profile: [Profil, Profil]; belag: BelagId; format: FormatId;
  wechsel?: { seite: Seite; abSpiel: number; plan: PlanId }[];
  version?: number;
}
export interface DuellErgebnis {
  sieger: Seite; saetze: [number, number][]; /** gewonnene Punkte */ punkte: [number, number]; spiele: number;
  asse: [number, number]; doppelfehler: [number, number]; gewinner: [number, number]; fehler: [number, number];
  /** Ballwechsel mit mindestens 9 Schlägen, die jede Seite gewann */ lange: [number, number]; schlaege: number;
  /**
   * Spielzeit in Sekunden am Ende jedes Spiels (Games), Punktpausen eingerechnet – so wie `Zuschauen` sie abspielt.
   * Eintrag n gehört zum Spiel mit der laufenden Nummer n (`Duell.spielNr`, wie `wechsel.abSpiel`); ein Tiebreak und
   * der Match-Tiebreak zählen als ein Spiel. Der letzte Eintrag ist das Ende des ganzen Spiels.
   */
  spielEnde: number[];
  /** Spielzeit gesamt in Sekunden bis zum letzten Punkt */ dauer: number;
}
/** Was `Duell.weiter` meldet: die Ereignisse des Punkts und `neu`, wenn nach der Pause der nächste Punkt beginnt */
export type DuellEreignis = Ereignis | { typ: 'neu' };
const runden = (x: number) => Math.round(x * 100) / 100;

export class Duell {
  readonly u: Umfeld;
  stand: Stand;
  punkt!: Punkt;
  punktNr = 0;
  /** Spielzeit in Sekunden seit dem ersten Aufschlag, Pausen zwischen den Punkten eingerechnet */ zeit = 0;
  readonly zahlen = { punkte: [0, 0], asse: [0, 0], doppelfehler: [0, 0], gewinner: [0, 0], fehler: [0, 0], lange: [0, 0], schlaege: 0 };
  readonly spielEnde: number[] = [];
  /** Spielzeit am Ende des letzten Punkts */ dauer = 0;
  private saat: number;
  /** Spielzeit, zu der der laufende Punkt begann */ private punktAb = 0;
  /** Profile ohne Charakterzug-Bonus (Plan nach dem letzten Wechsel) und ihre stärkeren Fassungen */
  private basis: [Profil, Profil];
  private stark: [Profil | null, Profil | null] = [null, null];

  constructor(readonly o: DuellOpt) {
    this.saat = o.saat | 0;
    this.basis = [{ ...o.profile[0] }, { ...o.profile[1] }];
    this.u = { profile: [this.basis[0], this.basis[1]], belag: BELAEGE[o.belag] };
    this.stand = neuerStand(o.format, zufall(this.saat)() < 0.5 ? 0 : 1);
    this.neuerPunkt();
  }
  get fertig(): boolean { return this.stand.sieger !== null; }
  /** laufende Nummer des aktuellen Spiels über alle Sätze (Tiebreak und Match-Tiebreak zählen als ein Spiel) */
  get spielNr(): number { return this.spielEnde.length; }

  /** LK-Stufen dazu oder weg: Passt der Matchplan zum Gegner, greift ein Charakterzug? `nervenstark` im entscheidenden Satz, `kaempfer` bei Satzrückstand. Ohne Zufall. */
  private bonus(i: Seite): number {
    const p = this.basis[i], f = FORMATE[this.stand.format];
    const passt = p.plan ? planBonus(p.plan, p, this.basis[i === 0 ? 1 : 0]) : 0;
    if (!p.nervenstark && !p.kaempfer) return passt;
    const s = [0, 1].map((w) => this.stand.saetze.filter((x) => x[w] > x[1 - w]).length);
    const entscheidend = f.saetze > 1 && s[0] === f.saetze - 1 && s[1] === f.saetze - 1;
    return passt + (p.nervenstark && entscheidend ? ZUG_BONUS : 0) + (p.kaempfer && s[i] < s[1 - i] ? ZUG_BONUS : 0);
  }
  /** Nächsten Punkt beginnen: Taktikwechsel und Charakterzüge anwenden. `weiter` ruft das nach der Pause selbst. */
  neuerPunkt() {
    this.punktNr++;
    for (const i of [0, 1] as Seite[]) {
      // der jüngste Wechsel, der schon gilt, bestimmt den Plan
      let plan = this.o.profile[i].plan;
      for (const w of this.o.wechsel ?? []) if (w.seite === i && w.abSpiel <= this.spielNr) plan = w.plan;
      if (this.basis[i].plan !== plan) { this.basis[i] = { ...this.basis[i], plan }; this.stark[i] = null; }
    }
    for (const i of [0, 1] as Seite[]) {
      const b = this.bonus(i), p = this.basis[i];
      // Ohne Bonus bleibt das Profil dasselbe Objekt: Spiele ohne Charakterzug verlaufen genau wie bisher
      this.u.profile[i] = b ? (this.stark[i]?.lk === Math.max(1, p.lk - b) ? this.stark[i]! : (this.stark[i] = { ...p, lk: Math.max(1, p.lk - b) })) : p;
    }
    this.punkt = new Punkt(this.u, zufall((this.saat + this.punktNr * 7919) | 0), { mensch: null, aufschlag: this.stand.aufschlag, feld: feld(this.stand) });
  }
  /**
   * Spielzeit weiterdrehen. Nach dem Ende eines Punkts läuft die Pause (`PUNKT_PAUSE`), danach beginnt von selbst der
   * nächste Punkt (Ereignis `neu`). Punktende und Punktbeginn liegen auf festen Zeiten – unabhängig von der Schrittweite.
   */
  weiter(dt: number): DuellEreignis[] {
    const aus: DuellEreignis[] = [];
    let rest = Math.max(0, dt);
    for (let i = 0; i < 1000; i++) {
      this.punkt.weiter(rest); this.zeit += rest;
      this.sammeln(aus);
      if (this.fertig || !this.punkt.ende) break;
      const naechster = this.punktAb + this.punkt.endeT + PUNKT_PAUSE;
      if (this.zeit < naechster) break;
      rest = this.zeit - naechster;
      this.zeit = this.punktAb = naechster;
      this.neuerPunkt();
      aus.push({ typ: 'neu' });
    }
    return aus;
  }
  private sammeln(aus: DuellEreignis[]) {
    const z = this.zahlen;
    for (const x of this.punkt.ereignisse.splice(0)) {
      aus.push(x);
      if (x.typ === 'schlag') z.schlaege++;
      if (x.typ !== 'ende') continue;
      const s = x.sieger, v: Seite = s === 0 ? 1 : 0, lang = this.punkt.laenge;
      z.punkte[s]++;
      if (lang >= 9) z.lange[s]++;
      if (/Ass/i.test(x.grund)) z.asse[s]++;
      else if (/Doppelfehler/i.test(x.grund)) z.doppelfehler[v]++;
      else if (/Fehler|Netz|Aus/i.test(x.grund)) z.fehler[v]++;
      else z.gewinner[s]++;
      const alt = this.stand;
      this.stand = punkt(alt, s);
      this.dauer = runden(this.punktAb + this.punkt.endeT);
      const spiele = (t: Stand) => t.saetze.length * 100 + t.spiele[0] + t.spiele[1];
      if (this.fertig || spiele(this.stand) !== spiele(alt)) this.spielEnde.push(this.dauer);
    }
  }
  ergebnis(): DuellErgebnis {
    const z = this.zahlen, t = <T,>(a: T[]) => [a[0], a[1]] as [T, T];
    const st = this.stand, spiele = st.saetze.reduce((a, s) => a + s[0] + s[1], 0) + st.spiele[0] + st.spiele[1];
    return {
      sieger: st.sieger as Seite, saetze: st.saetze.map((s) => [s[0], s[1]] as [number, number]), punkte: t(z.punkte),
      spiele, asse: t(z.asse), doppelfehler: t(z.doppelfehler), gewinner: t(z.gewinner), fehler: t(z.fehler), lange: t(z.lange), schlaege: z.schlaege,
      spielEnde: [...this.spielEnde], dauer: this.dauer,
    };
  }
}

/**
 * Ein ganzes Spiel durchrechnen. `pause` wird nach jedem Punkt gerufen, damit der Server zwischendurch andere
 * Anfragen bedienen kann (ein Spiel über zwei Sätze braucht rund zehn Sekunden Rechenzeit).
 */
export async function ausspielen(o: DuellOpt, pause?: () => Promise<void>): Promise<DuellErgebnis> {
  const d = new Duell(o);
  let sicher = 0;
  while (!d.fertig && sicher++ < 400_000) {
    const ende = d.weiter(0.25).some((e) => e.typ === 'ende');
    if (ende && pause) await pause();
  }
  if (!d.fertig) throw new Error('Spiel endet nicht');
  return d.ergebnis();
}
