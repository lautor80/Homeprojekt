import { Punkt, type Ereignis } from './ablauf';
import { analysieren, bilanz, urteilen, wahlName, type Analyse, type Bilanz, type Urteil } from './coach';
import { GRADE, type GradId } from './grad';
import { BELAEGE, zufall, type BelagId, type Seite, type Zufall } from './platz';
import type { Profil } from './spieler';
import { ACHT, achtRolle, formMeldung, formPunkt, formZuspiel, neuerFormStand, type FormId, type FormStand } from './spielformen';
import { ampel, type Ampel, type Lage, type Umfeld, type Wahl } from './taktik';
import { DURCHGAENGE, sterne, uebungsGegner, type Uebung } from './uebungen';
import { feld, neuerStand, punkt, type FormatId, type Stand } from './zaehlen';

/**
 * Tennissimulator – ein Spiel: Match (frei), Coaching (Match mit Pause und Empfehlung vor jedem eigenen Schlag) oder
 * Training (eine Übung in mehreren Durchgängen). Hält Spielstand, Urteile des Coachs und den laufenden Punkt.
 */
export type Modus = 'match' | 'coach' | 'training';
export interface SpielOpt {
  modus: Modus; ich: Profil; gegner: Profil; belag: BelagId; format: FormatId; uebung?: Uebung; saat?: number;
  /** Spielform (eigene Zählweise, Zuspiel statt Aufschlag); `format` gilt dann nicht */ form?: FormId;
  /** Schwierigkeitsgrad (ohne Angabe: Einsteiger – die Figur läuft und trifft von selbst) */ grad?: GradId;
}
export interface Eintrag { u: Urteil; ampel: Ampel; art: Wahl['art']; imFeld: number; ausgang: string; punktNr: number; schluessel: boolean }

export class Spiel {
  readonly u: Umfeld;
  readonly gegner: Profil;
  stand: Stand;
  /** Spielform: Punktestand und Überschrift zum letzten Ballwechsel */ formStand: FormStand | null = null;
  formText: string | null = null;
  punkt!: Punkt;
  punktNr = 0;
  eintraege: Eintrag[] = [];
  /** Urteil zum letzten eigenen Schlag */ letztes: Urteil | null = null;
  /** Punkte im Training: gewonnen / gespielt */ gewonnen = 0;
  private r: Zufall;
  private saat: number;
  private saatPunkt = 0;
  private analyseVon: Lage | null = null;
  private analyseWert: Analyse | null = null;
  private imPunkt = 0;

  constructor(readonly o: SpielOpt) {
    this.gegner = o.uebung ? uebungsGegner(o.uebung) : o.gegner;
    this.u = { profile: [o.ich, this.gegner], belag: BELAEGE[o.belag] };
    this.saat = o.saat ?? (Math.random() * 2 ** 31) | 0;
    this.r = zufall(this.saat);
    this.stand = neuerStand(o.format, this.r() < 0.5 ? 0 : 1);
    if (o.form) this.formStand = neuerFormStand(o.form);
    this.neuerPunkt();
  }
  /** Die 8, die lacht: eigene Rolle in diesem Ballwechsel (1 = cross, −1 = longline), sonst null */
  get rolle(): 1 | -1 | null { return this.o.form === 'acht' ? achtRolle(this.punktNr) : null; }
  get training(): boolean { return this.o.modus === 'training'; }
  get fertig(): boolean { return this.training ? this.punktNr >= DURCHGAENGE && !!this.punkt.ende : this.stand.sieger !== null; }

  /** nächsten Punkt beginnen; `nochmal`: denselben Punkt mit demselben Zufall wiederholen */
  neuerPunkt(nochmal = false) {
    if (nochmal) {
      this.eintraege = this.eintraege.filter((e) => e.punktNr !== this.punktNr);
    } else {
      this.punktNr++;
      this.saatPunkt = (this.saat + this.punktNr * 7919) | 0;
    }
    this.r = zufall(this.saatPunkt);
    this.imPunkt = 0;
    this.letztes = null;
    this.analyseVon = null;
    const ue = this.o.uebung, form = this.o.form, aufbau = ue?.aufbau?.(this.r), start = form ? formZuspiel(form, this.punktNr, this.r) : aufbau, grad = GRADE[this.o.grad ?? 'einsteiger'];
    const auf: Seite = ue ? (ue.aufschlag ?? 0) : this.stand.aufschlag;
    this.punkt = new Punkt(this.u, this.r, {
      mensch: 0, aufschlag: auf, feld: ue ? (this.punktNr % 2 ? 'einstand' : 'vorteil') : feld(this.stand),
      start, timing: grad.timing, laufen: grad.laufen,
      regel: ue ? { sp: ue.schwerpunkt, seite: aufbau?.seite ?? 0 } : this.rolle ? { sp: ACHT, seite: this.rolle } : undefined,
      // Schwerpunkt verlassen: zählt als Schlüsselentscheidung mit 0 Punkten
      beiVerstoss: (text, l, w) => {
        const er = this.gegner, an = l ? this.analyse(l) : null;
        const ur: Urteil = {
          note: 'schwach', punkte: 0, wert: 0, bestWert: an?.beste.wert ?? 0, titel: 'Schwerpunkt verlassen', text,
          empfehlung: an && l ? wahlName(l, an.beste.wahl, er) : 'Bleib beim Schwerpunkt der Übung', grund: an?.tipps[0]?.grund ?? '',
          deine: l && w ? wahlName(l, w, er) : 'Stellung hinter der Aufschlaglinie', entschieden: true,
        };
        this.letztes = ur;
        this.eintraege.push({ u: ur, ampel: l ? ampel(l) : 'neutral', art: w?.art ?? 'topspin', imFeld: 1, ausgang: 'verstoss', punktNr: this.punktNr, schluessel: true });
      },
      beiSchlag: (l, w, entschieden, sch) => {
        const an = this.analyse(l), ur = urteilen(l, w, an, this.u, entschieden);
        this.imPunkt++;
        this.letztes = ur;
        this.eintraege.push({ u: ur, ampel: ampel(l), art: w.art, imFeld: sch.imFeld, ausgang: sch.ausgang, punktNr: this.punktNr, schluessel: !ue || this.imPunkt <= ue.bewertet });
      },
    });
  }
  /** Analyse der Lage, in der du am Zug bist (einmal je Lage gerechnet) */
  analyse(l: Lage | null = this.punkt.amZug ? this.punkt.lage : null): Analyse {
    if (l && this.analyseVon === l && this.analyseWert) return this.analyseWert;
    this.analyseVon = l;
    // in einer Übung nur Schläge innerhalb des Schwerpunkts
    this.analyseWert = analysieren(l!, this.u, l === this.punkt?.lage ? this.punkt.erlaubt : undefined);
    return this.analyseWert;
  }
  weiter(dt: number): Ereignis[] {
    this.punkt.weiter(dt);
    const e = this.punkt.ereignisse.splice(0);
    for (const x of e) {
      if (x.typ !== 'ende') continue;
      if (this.training) { if (x.sieger === 0) this.gewonnen++; } else if (this.formStand) this.formZaehlen(this.formStand, x.sieger); else this.stand = punkt(this.stand, x.sieger);
    }
    return e;
  }
  private formZaehlen(alt: FormStand, sieger: Seite) {
    // Winner: Der letzte Schlag kam vom Sieger. Sonst hat der Verlierer ins Netz oder ins Aus gespielt
    const winner = this.punkt.schlag?.lage.schlaeger === sieger, neu = formPunkt(alt, sieger, winner);
    this.formStand = neu;
    this.formText = formMeldung(alt, neu, sieger, winner, this.gegner.name);
    if (neu.sieger !== null) this.stand = { ...this.stand, saetze: [[...neu.punkte]], sieger: neu.sieger };
  }
  /** bewertete Entscheidungen (im Training nur die Schlüsselentscheidungen) */
  get bewertet(): Eintrag[] { return this.eintraege.filter((e) => e.schluessel); }
  get schnitt(): number { const b = this.bewertet; return b.length ? Math.round(b.reduce((a, e) => a + e.u.punkte, 0) / b.length) : 0; }
  get sterne(): number { return sterne(this.schnitt); }
  bilanz(): Bilanz { return bilanz(this.bewertet, this.gegner); }
}
