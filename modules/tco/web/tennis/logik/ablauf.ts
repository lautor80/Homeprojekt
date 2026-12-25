import { andere, vz, type Punkt2, type Punkt3, type Seite, type Zufall } from './platz';
import { bahnOrt, bahnTempo, type Bahn } from './spieler';
import { aufschlagLage, ausfuehren, ballOrt, gegnerWahl, W, type Kontakt, type Lage, type Schlag, type Umfeld, type Wahl } from './taktik';

/**
 * Tennissimulator – Ablauf eines Punkts in Echtzeit: wer wann schlägt, wo beide laufen, wann der Ball aufspringt und
 * wie der Punkt endet. Kennt weder Bildschirm noch Eingabegeräte; die Oberfläche ruft `weiter(dt)` und liest den Zustand.
 */
export type Ereignis =
  | { typ: 'schlag'; seite: Seite; art: Wahl['art']; kontakt: Kontakt; aufschlag: boolean; hart: number }
  | { typ: 'aufsprung'; ort: Punkt2; gut: boolean }
  | { typ: 'netz'; ort: Punkt3 }
  | { typ: 'fehler'; text: string }
  | { typ: 'ende'; sieger: Seite; grund: string };

export interface PunktOpt {
  /** Seite, die ein Mensch steuert (null: Computer gegen Computer) */ mensch: Seite | null;
  aufschlag: Seite; feld: 'einstand' | 'vorteil';
  /** Übung: Ausgangslage und fester erster Schlag statt eines Aufschlags */ start?: { lage: Lage; wahl: Wahl };
  /** wird gerufen, wenn der Mensch schlägt – für die Bewertung */ beiSchlag?: (l: Lage, w: Wahl, entschieden: boolean, s: Schlag) => void;
}
export const SICHER: Wahl = { ziel: { x: 0, z: -9.3 }, art: 'topspin', vor: false };

export class Punkt {
  t = 0;
  /** Lage des nächsten Schlags (null: Ball ist entschieden) */ lage: Lage | null;
  schlag: Schlag | null = null;
  bahnen: [Bahn, Bahn];
  wahl: Wahl | null = null;
  ereignisse: Ereignis[] = [];
  ende: { sieger: Seite; grund: string } | null = null;
  /** Zeitpunkt des Punktendes (Sekunden seit Punktbeginn) */ endeT = 0;
  zweiter = false;
  /** Zahl der gültigen Schläge im Ballwechsel */ laenge = 0;
  letzter: [{ t: number; kontakt: Kontakt; art: Wahl['art']; aufschlag: boolean } | null, { t: number; kontakt: Kontakt; art: Wahl['art']; aufschlag: boolean } | null] = [null, null];
  private gemeldet = false;
  private endeZeit = Infinity;
  private wartetAufschlag = false;

  constructor(readonly u: Umfeld, readonly r: Zufall, readonly o: PunktOpt) {
    if (o.start) {
      this.lage = { ...o.start.lage, kontakt: { ...o.start.lage.kontakt, t: 1.1 } };
      const s = this.lage.schlaeger;
      this.bahnen = s === 0 ? [stehen(this.lage.kontakt.stand), this.lage.gegner] : [this.lage.gegner, stehen(this.lage.kontakt.stand)];
    } else {
      this.lage = this.aufschlag(false);
      this.bahnen = [stehen(this.lage.kontakt.stand), stehen(this.lage.kontakt.stand)];
      this.bahnen[andere(o.aufschlag)] = this.lage.gegner;
    }
  }
  private aufschlag(zweiter: boolean): Lage {
    const mensch = this.o.aufschlag === this.o.mensch;
    this.wartetAufschlag = mensch;
    this.wahl = null;
    return aufschlagLage(this.o.aufschlag, this.o.feld, zweiter, mensch ? Infinity : this.t + (zweiter ? 1.9 : 1.5));
  }
  /** der Mensch ist am Zug und muss sich entscheiden */
  get amZug(): boolean { return !!this.lage && this.lage.schlaeger === this.o.mensch && !this.ende; }
  get wartet(): boolean { return this.wartetAufschlag && !this.wahl; }

  waehlen(w: Wahl) {
    if (!this.amZug) return;
    this.wahl = w;
    if (this.wartetAufschlag && this.lage) { this.wartetAufschlag = false; this.lage.kontakt.t = this.t + 0.95; }
  }
  /** eigene Stellung, während der Ball zum Gegner fliegt */
  stellen(p: Punkt2): boolean {
    const m = this.o.mensch;
    if (m === null || this.ende || !this.lage || this.lage.schlaeger === m || !this.schlag) return false;
    const b: Bahn = { von: this.ort(m), nach: { x: p.x, z: vz(m) * Math.max(1.4, Math.abs(p.z)) }, t0: this.t, warten: 0.05 };
    this.bahnen[m] = b;
    this.lage.gegner = b;
    return true;
  }
  ort(s: Seite): Punkt2 { return bahnOrt(this.bahnen[s], W(this.u.profile[s]), this.t); }
  lauf(s: Seite): Punkt2 { return bahnTempo(this.bahnen[s], W(this.u.profile[s]), this.t); }
  ball(): Punkt3 {
    if (this.schlag) {
      const w = this.schlag.weg;
      return ballOrt(w, Math.min(this.t, w.t0 + w.bogen.dauer + w.sprung.dauer));
    }
    const k = this.lage!.kontakt;
    if (this.lage!.aufschlag) {
      // Ballwurf: 0,95 s vor dem Treffen aus der Hand
      const d = k.t - this.t;
      if (d < 0.95) { const f = 1 - d / 0.95; return { x: k.ball.x, y: 1.25 + (k.ball.y - 1.25) * f + 2.2 * f * (1 - f), z: k.ball.z }; }
      return { x: k.ball.x - 0.25 * vz(this.lage!.schlaeger), y: 1.05, z: k.ball.z };
    }
    return { x: k.stand.x, y: 0.9, z: k.stand.z - vz(this.lage!.schlaeger) * 0.4 };
  }

  /**
   * Zeit weiterdrehen. Schläge und das Punktende geschehen genau zu ihrer Zeit, auch wenn `dt` darüber hinausreicht –
   * der Verlauf hängt deshalb nicht von der Schrittweite ab (Server rechnet grob, der Browser fein).
   */
  weiter(dt: number) {
    if (this.wartet) return;
    const bis = this.t + dt;
    for (let i = 0; i < 8; i++) {
      const s = this.schlag;
      if (s && !this.gemeldet && s.ausgang !== 'netz' && bis >= s.weg.t0 + s.weg.bogen.dauer && !(s.naechste?.kontakt.volley)) {
        this.gemeldet = true;
        this.ereignisse.push({ typ: 'aufsprung', ort: s.landung, gut: s.ausgang === 'imSpiel' || s.ausgang === 'gewinner' });
      }
      if (s && !this.gemeldet && s.ausgang === 'netz' && bis >= s.weg.t0 + s.weg.bogen.dauer) {
        this.gemeldet = true;
        this.ereignisse.push({ typ: 'netz', ort: ballOrt(s.weg, s.weg.t0 + s.weg.bogen.dauer) });
      }
      if (this.lage && bis >= this.lage.kontakt.t) { this.t = Math.max(this.t, this.lage.kontakt.t); this.schlagen(); continue; }
      if (!this.lage && !this.ende && bis >= this.endeZeit) { this.t = Math.max(this.t, this.endeZeit); this.abschluss(); continue; }
      break;
    }
    this.t = bis;
  }

  private schlagen() {
    const l = this.lage!, s = l.schlaeger, mensch = s === this.o.mensch;
    let wahl: Wahl, entschieden = true, ruhe = 1;
    if (this.o.start && !this.schlag) { wahl = this.o.start.wahl; ruhe = 0.25; }
    else if (mensch) {
      entschieden = !!this.wahl;
      const v = -vz(s);
      wahl = this.wahl ?? { ...SICHER, ziel: { x: 0, z: v * 9.3 } };
      if (!entschieden) ruhe = 1.15;
    } else wahl = gegnerWahl(l, this.u, this.r);
    let sch = ausfuehren(l, wahl, this.u, this.r, ruhe);
    // Zuspiel der Übung: muss im Feld landen
    if (this.o.start && !this.schlag) for (let i = 0; i < 12 && sch.ausgang !== 'imSpiel'; i++) sch = ausfuehren(l, wahl, this.u, this.r, 0.1);
    if (mensch && !(this.o.start && !this.schlag)) this.o.beiSchlag?.(l, wahl, entschieden, sch);
    this.schlag = sch;
    this.gemeldet = false;
    this.wahl = null;
    this.letzter[s] = { t: this.t, kontakt: l.kontakt, art: wahl.art, aufschlag: !!l.aufschlag };
    this.bahnen[s] = sch.bahnSchlaeger;
    this.bahnen[andere(s)] = sch.bahnGegner;
    const v0 = sch.weg.bogen.v;
    this.ereignisse.push({ typ: 'schlag', seite: s, art: wahl.art, kontakt: l.kontakt, aufschlag: !!l.aufschlag, hart: Math.hypot(v0.x, v0.y, v0.z) });
    this.lage = sch.naechste;
    if (sch.ausgang === 'imSpiel' || sch.ausgang === 'gewinner') this.laenge++;
    if (!sch.naechste) {
      const w = sch.weg;
      this.endeZeit = w.t0 + w.bogen.dauer + (sch.ausgang === 'gewinner' ? Math.min(w.sprung.dauer, 1.1) : sch.ausgang === 'netz' ? 0.55 : 0.4);
    }
  }

  private abschluss() {
    const sch = this.schlag!, s = sch.lage.schlaeger, auf = sch.lage.aufschlag;
    if (auf && (sch.ausgang === 'netz' || sch.ausgang === 'aus')) {
      if (!auf.zweiter) {
        this.ereignisse.push({ typ: 'fehler', text: sch.ausgang === 'netz' ? 'Netz, zweiter Aufschlag' : 'Aus, zweiter Aufschlag' });
        this.zweiter = true;
        this.schlag = null;
        this.endeZeit = Infinity;
        this.lage = this.aufschlag(true);
        this.bahnen[s] = stehen(this.lage.kontakt.stand);
        this.bahnen[andere(s)] = this.lage.gegner;
        return;
      }
      return this.fertig(andere(s), 'Doppelfehler');
    }
    if (sch.ausgang === 'gewinner') return this.fertig(s, auf ? 'Ass' : sch.lage.kontakt.volley ? 'Gewinnschlag am Netz' : sch.lage.nr === 1 ? 'Return-Gewinnschlag' : 'Gewinnschlag');
    const erzwungen = sch.lage.kontakt.druck > 0.55;
    this.fertig(andere(s), `${erzwungen ? 'Erzwungener Fehler' : 'Fehler'}: ${sch.ausgang === 'netz' ? 'Netz' : 'Aus'}`);
  }
  private fertig(sieger: Seite, grund: string) {
    this.ende = { sieger, grund };
    this.endeT = this.t;
    this.ereignisse.push({ typ: 'ende', sieger, grund });
  }
}
const stehen = (p: Punkt2): Bahn => ({ von: p, nach: p, t0: 0, warten: 0 });
