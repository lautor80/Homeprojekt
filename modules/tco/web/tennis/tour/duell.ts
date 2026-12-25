import { Punkt, type Ereignis } from '../logik/ablauf';
import { BELAEGE, zufall, type BelagId, type Seite } from '../logik/platz';
import type { PlanId, Profil } from '../logik/spieler';
import type { Umfeld } from '../logik/taktik';
import { feld, neuerStand, punkt, type FormatId, type Stand } from '../logik/zaehlen';

/**
 * Club-Tour – ein Spiel zweier Tour-Spieler, das der Computer nach den Matchplänen spielt. Der Verlauf hängt nur von
 * den Eingaben ab (Saat, Profile, Pläne): Der Server rechnet das Ergebnis, der Browser spielt dasselbe Spiel in 3D nach.
 * `wechsel`: Taktikwechsel beim Seitenwechsel – gilt ab dem Spiel mit dieser laufenden Nummer (0 = erstes Spiel).
 */
export interface DuellOpt {
  saat: number; profile: [Profil, Profil]; belag: BelagId; format: FormatId;
  wechsel?: { seite: Seite; abSpiel: number; plan: PlanId }[];
}
export interface DuellErgebnis {
  sieger: Seite; saetze: [number, number][]; /** gewonnene Punkte */ punkte: [number, number]; spiele: number;
  asse: [number, number]; doppelfehler: [number, number]; gewinner: [number, number]; fehler: [number, number];
  /** Ballwechsel mit mindestens 9 Schlägen, die jede Seite gewann */ lange: [number, number]; schlaege: number;
}

export class Duell {
  readonly u: Umfeld;
  stand: Stand;
  punkt!: Punkt;
  punktNr = 0;
  readonly zahlen = { punkte: [0, 0], asse: [0, 0], doppelfehler: [0, 0], gewinner: [0, 0], fehler: [0, 0], lange: [0, 0], schlaege: 0 };
  private saat: number;

  constructor(readonly o: DuellOpt) {
    this.saat = o.saat | 0;
    this.u = { profile: [{ ...o.profile[0] }, { ...o.profile[1] }], belag: BELAEGE[o.belag] };
    this.stand = neuerStand(o.format, zufall(this.saat)() < 0.5 ? 0 : 1);
    this.neuerPunkt();
  }
  get fertig(): boolean { return this.stand.sieger !== null; }
  /** laufende Nummer des aktuellen Spiels über alle Sätze */
  get spielNr(): number { return this.stand.saetze.reduce((a, s) => a + s[0] + s[1], 0) + this.stand.spiele[0] + this.stand.spiele[1]; }

  neuerPunkt() {
    this.punktNr++;
    for (const w of this.o.wechsel ?? []) if (w.abSpiel <= this.spielNr) this.u.profile[w.seite].plan = w.plan;
    this.punkt = new Punkt(this.u, zufall((this.saat + this.punktNr * 7919) | 0), { mensch: null, aufschlag: this.stand.aufschlag, feld: feld(this.stand) });
  }
  /** Zeit weiterdrehen; nach dem Ende eines Punkts beginnt der Aufrufer mit `neuerPunkt()` den nächsten */
  weiter(dt: number): Ereignis[] {
    this.punkt.weiter(dt);
    const e = this.punkt.ereignisse.splice(0), z = this.zahlen;
    for (const x of e) {
      if (x.typ === 'schlag') z.schlaege++;
      if (x.typ !== 'ende') continue;
      const s = x.sieger, v: Seite = s === 0 ? 1 : 0, lang = this.punkt.laenge;
      z.punkte[s]++;
      if (lang >= 9) z.lange[s]++;
      if (/Ass/i.test(x.grund)) z.asse[s]++;
      else if (/Doppelfehler/i.test(x.grund)) z.doppelfehler[v]++;
      else if (/Fehler|Netz|Aus/i.test(x.grund)) z.fehler[v]++;
      else z.gewinner[s]++;
      this.stand = punkt(this.stand, s);
    }
    return e;
  }
  ergebnis(): DuellErgebnis {
    const z = this.zahlen, t = <T,>(a: T[]) => [a[0], a[1]] as [T, T];
    return {
      sieger: this.stand.sieger as Seite, saetze: this.stand.saetze.map((s) => [s[0], s[1]] as [number, number]), punkte: t(z.punkte),
      spiele: this.spielNr, asse: t(z.asse), doppelfehler: t(z.doppelfehler), gewinner: t(z.gewinner), fehler: t(z.fehler), lange: t(z.lange), schlaege: z.schlaege,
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
  while (!d.fertig && sicher++ < 2000) {
    let k = 0;
    while (!d.punkt.ende && k++ < 20000) d.weiter(0.25);
    d.weiter(0);
    if (!d.fertig) d.neuerPunkt();
    if (pause) await pause();
  }
  if (!d.fertig) throw new Error('Spiel endet nicht');
  return d.ergebnis();
}
