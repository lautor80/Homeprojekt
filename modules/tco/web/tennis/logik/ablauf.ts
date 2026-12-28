import { LAUF_SELBST_AB, laufGuete, treffGuete, type LaufStufe, type Treffen, type TreffStufe } from './grad';
import { abstand, andere, vz, type Punkt2, type Punkt3, type Seite, type Zufall } from './platz';
import { bahnOrt, bahnTempo, type Bahn } from './spieler';
import { verstossText, type Kontext, type Schwerpunkt } from './uebungen';
import { aufschlagLage, ausfuehren, ballOrt, gegnerWahl, W, type Kontakt, type Lage, type Schlag, type Umfeld, type Wahl } from './taktik';

/**
 * Tennissimulator – Ablauf eines Punkts in Echtzeit: wer wann schlägt, wo beide laufen, wann der Ball aufspringt und
 * wie der Punkt endet. Kennt weder Bildschirm noch Eingabegeräte; die Oberfläche ruft `weiter(dt)` und liest den Zustand.
 */
export type Ereignis =
  | { typ: 'schlag'; seite: Seite; art: Wahl['art']; kontakt: Kontakt; aufschlag: boolean; hart: number; /** selbst getroffen (Schwierigkeitsgrad): wie gut */ treff?: TreffStufe }
  | { typ: 'lauf'; stufe: LaufStufe }
  | { typ: 'verstoss'; text: string }
  | { typ: 'aufsprung'; ort: Punkt2; gut: boolean }
  | { typ: 'netz'; ort: Punkt3 }
  | { typ: 'fehler'; text: string }
  | { typ: 'ende'; sieger: Seite; grund: string };

export interface PunktOpt {
  /** Seite, die ein Mensch steuert (null: Computer gegen Computer) */ mensch: Seite | null;
  aufschlag: Seite; feld: 'einstand' | 'vorteil';
  /** Übung: Ausgangslage und fester erster Schlag statt eines Aufschlags */ start?: { lage: Lage; wahl: Wahl };
  /** wird gerufen, wenn der Mensch schlägt – für die Bewertung */ beiSchlag?: (l: Lage, w: Wahl, entschieden: boolean, s: Schlag) => void;
  /**
   * Übung: Schwerpunkt für den ganzen Ballwechsel. Der Computer wählt nur passende Schläge; weicht der Mensch ab, ist der
   * Punkt sofort verloren (`beiVerstoss` meldet es der Bewertung).
   */
  regel?: { sp: Schwerpunkt; seite: number };
  beiVerstoss?: (text: string, l: Lage | null, w: Wahl | null) => void;
  /** Schwierigkeitsgrad: Der Mensch trifft selbst (`treffen`) – ohne Tippen geht der Ball mit dem Rahmen ins Netz */ timing?: boolean;
  /** Schwierigkeitsgrad: Der Mensch läuft selbst los (`laufen`) – ohne Start ist der Ball vorbei */ laufen?: boolean;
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
  /** eigene Schläge des Menschen in diesem Ballwechsel (ohne Aufschlag und Zuspiel) */ eigene = 0;
  /** Schwierigkeitsgrad: Güte des angesagten Treffens für den nächsten eigenen Schlag */ treff: Treffen | null = null;
  /** Schwierigkeitsgrad: Der Ball fliegt zum Menschen, er ist noch nicht losgelaufen (`spaet`: zu spät gestartet, der Ball ist vorbei) */
  laufOffen: { t0: number; kontakt: Kontakt; spaet: boolean } | null = null;
  private gemeldet = false;
  private endeZeit = Infinity;
  private wartetAufschlag = false;
  private vorbei: string | null = null;
  private geschafft = false;
  private rahmen: Schlag | null = null;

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
  get amZug(): boolean { return !!this.lage && this.lage.schlaeger === this.o.mensch && !this.ende && !this.zuspiel; }
  /** der feste erste Schlag (Übung, Spielform) steht noch aus – auch der eigene geschieht von selbst */
  private get zuspiel(): boolean { return !!this.o.start && !this.schlag; }
  get wartet(): boolean { return this.wartetAufschlag && !this.wahl; }
  /** Schwierigkeitsgrad: Die Entscheidung steht, jetzt muss der Mensch im Treffmoment tippen */
  get wartetAufTreffen(): boolean { return !!this.o.timing && this.amZug && !!this.wahl && !this.treff; }
  /** Schwierigkeitsgrad: Der Mensch muss jetzt loslaufen */
  get mussLaufen(): boolean { return !!this.laufOffen && !this.laufOffen.spaet && !this.ende; }
  private get kontext(): Kontext { return { seite: this.o.regel?.seite ?? 0, nr: this.eigene }; }
  /** Übung: Was an dieser Wahl gegen den Schwerpunkt verstößt (null: nichts) – zum Warnen vor dem Schlag */
  verstossBei(w: Wahl): string | null {
    const sp = this.o.regel?.sp;
    return sp && this.amZug && this.lage ? sp.pruefen(this.lage, w, this.kontext) : null;
  }
  /** Übung: nur Schläge innerhalb des Schwerpunkts (für Empfehlung und Zielzonen des Coachs) */
  get erlaubt(): ((w: Wahl) => boolean) | undefined {
    const sp = this.o.regel?.sp, l = this.lage, k = this.kontext;
    return sp && l ? (w) => sp.pruefen(l, w, k) === null : undefined;
  }

  /** Schwierigkeitsgrad: im Treffmoment tippen. `delta`: Sekunden zu früh (negativ) oder zu spät (positiv), null = verpasst */
  treffen(delta: number | null): Treffen | null {
    if (!this.wartetAufTreffen) return null;
    this.treff = treffGuete(delta);
    return this.treff;
  }
  /**
   * Schwierigkeitsgrad: loslaufen. `seite`: wohin (−1 links, +1 rechts aus eigener Sicht, 0 egal) – kommt der Ball mehr als
   * 1 m neben die Figur, muss die Seite stimmen ('falsch': kein Start). Früh gestartet trifft die Figur in Ruhe, spät im
   * Strecken (mehr Bedrängnis), zu spät gar nicht mehr.
   */
  laufen(seite: -1 | 0 | 1): LaufStufe | 'falsch' | null {
    const lo = this.laufOffen, m = this.o.mensch;
    if (!lo || lo.spaet || m === null || this.ende || !this.lage) return null;
    const ort = this.ort(m), k = lo.kontakt, dx = k.stand.x - ort.x;
    if (Math.abs(dx) >= 1 && seite !== Math.sign(dx)) return 'falsch';
    const g = laufGuete(this.t - lo.t0, k.t - lo.t0, abstand(ort, k.stand), k.druck, W(this.u.profile[m]));
    if (g.stufe === 'vorbei') {
      this.bahnen[m] = { von: ort, nach: k.stand, t0: this.t, warten: 0 };
      lo.spaet = true;
    } else {
      this.bahnen[m] = { von: ort, nach: k.stand, t0: this.t, warten: 0, bis: k.t - 0.05 };
      // neue Lage: Bedrängnis nach dem eigenen Start (die Analyse des Coachs rechnet damit)
      this.lage = { ...this.lage, kontakt: { ...k, druck: g.druck } };
      this.laufOffen = null;
    }
    this.ereignisse.push({ typ: 'lauf', stufe: g.stufe });
    return g.stufe;
  }
  private verstoss(was: string, l: Lage | null, w: Wahl | null) {
    const text = verstossText(this.o.regel!.sp, was);
    this.o.beiVerstoss?.(text, l, w);
    this.lage = null; this.wahl = null; this.laufOffen = null;
    this.ereignisse.push({ typ: 'verstoss', text });
    this.fertig(andere(this.o.mensch!), text);
  }

  waehlen(w: Wahl) {
    if (!this.amZug) return;
    this.wahl = w;
    if (this.wartetAufschlag && this.lage) { this.wartetAufschlag = false; this.lage.kontakt.t = this.t + 0.95; }
  }
  /** eigene Stellung, während der Ball zum Gegner fliegt */
  stellen(p: Punkt2): boolean {
    const m = this.o.mensch;
    if (m === null || this.ende || !this.lage || this.lage.schlaeger === m || !this.schlag) return false;
    const v = this.o.regel?.sp.stellung?.(p, Math.abs(this.bahnen[m].nach.z) < 7);
    if (v) { this.verstoss(v, null, null); return false; }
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
    const zuspiel = this.zuspiel, sp = this.o.regel?.sp, k = this.kontext;
    if (mensch && this.laufOffen) {
      // nicht (rechtzeitig) losgelaufen: Der Ball ist vorbei
      const w = this.schlag!.weg;
      this.vorbei = this.laufOffen.spaet ? 'Zu spät losgelaufen: Der Ball ist vorbei' : 'Nicht losgelaufen: Der Ball ist vorbei';
      this.laufOffen = null; this.lage = null; this.wahl = null;
      this.endeZeit = w.t0 + w.bogen.dauer + Math.min(w.sprung.dauer, 1.1);
      return;
    }
    let wahl: Wahl, entschieden = true, ruhe = 1;
    if (zuspiel) { wahl = this.o.start!.wahl; ruhe = 0.25; }
    else if (mensch) {
      entschieden = !!this.wahl;
      const v = -vz(s);
      wahl = this.wahl ?? { ...SICHER, ziel: { x: 0, z: v * 9.3 } };
      if (!entschieden) ruhe = 1.15;
    } else {
      // Übung: Der Partner bleibt den ganzen Ballwechsel beim Schwerpunkt
      wahl = gegnerWahl(l, this.u, this.r, sp && ((w) => sp.partner(l, w, k)));
      const ps = sp?.partnerStellung?.(l, k);
      if (ps) wahl = { ...wahl, stellung: ps };
    }
    if (mensch && !zuspiel && sp && entschieden) {
      const v = sp.pruefen(l, wahl, k);
      if (v) return this.verstoss(v, l, wahl);
    }
    // Schwierigkeitsgrad: selbst getroffen – ohne Tippen mit dem Rahmen
    const treffen = mensch && !zuspiel && this.o.timing && entschieden ? this.treff ?? treffGuete(null) : undefined;
    this.treff = null;
    let sch = ausfuehren(l, wahl, this.u, this.r, ruhe, treffen);
    // Zuspiel der Übung: muss im Feld landen
    if (zuspiel) for (let i = 0; i < 12 && sch.ausgang !== 'imSpiel'; i++) sch = ausfuehren(l, wahl, this.u, this.r, 0.1);
    if (mensch && !zuspiel) {
      this.o.beiSchlag?.(l, wahl, entschieden, sch);
      if (!l.aufschlag) this.eigene++;
      if (treffen?.rahmen) this.rahmen = sch;
    }
    this.schlag = sch;
    this.gemeldet = false;
    this.wahl = null;
    this.letzter[s] = { t: this.t, kontakt: l.kontakt, art: wahl.art, aufschlag: !!l.aufschlag };
    this.bahnen[s] = sch.bahnSchlaeger;
    // Schwierigkeitsgrad „selbst laufen“: Die eigene Figur bleibt auf ihrem Weg, bis der Mensch losläuft (nicht beim Return, nicht bei schnellen Bällen)
    const selbst = !mensch && !!this.o.laufen && this.o.mensch !== null && !l.aufschlag && !!sch.naechste && sch.naechste.kontakt.t - this.t >= LAUF_SELBST_AB;
    if (selbst) this.laufOffen = { t0: this.t, kontakt: sch.naechste!.kontakt, spaet: false };
    else this.bahnen[andere(s)] = sch.bahnGegner;
    const v0 = sch.weg.bogen.v;
    this.ereignisse.push({ typ: 'schlag', seite: s, art: wahl.art, kontakt: l.kontakt, aufschlag: !!l.aufschlag, hart: Math.hypot(v0.x, v0.y, v0.z), ...(treffen ? { treff: treffen.stufe } : {}) });
    this.lage = sch.naechste;
    if (sch.ausgang === 'imSpiel' || sch.ausgang === 'gewinner') this.laenge++;
    // Übung: Schwerpunkt lange genug gehalten – der Ballwechsel ist gewonnen
    if (mensch && sp?.halten && this.eigene >= sp.halten && sch.ausgang === 'imSpiel') {
      this.geschafft = true; this.lage = null;
      this.endeZeit = sch.weg.t0 + sch.weg.bogen.dauer + 0.4;
    } else if (!sch.naechste) {
      const w = sch.weg;
      this.endeZeit = w.t0 + w.bogen.dauer + (sch.ausgang === 'gewinner' ? Math.min(w.sprung.dauer, 1.1) : sch.ausgang === 'netz' ? 0.55 : 0.4);
    }
  }

  private abschluss() {
    const sch = this.schlag!, s = sch.lage.schlaeger, auf = sch.lage.aufschlag, rahmen = this.rahmen === sch;
    if (this.vorbei) return this.fertig(andere(this.o.mensch!), this.vorbei);
    if (this.geschafft) return this.fertig(s, `Schwerpunkt gehalten: ${this.eigene} Bälle ${this.o.regel!.sp.name}`);
    if (auf && (sch.ausgang === 'netz' || sch.ausgang === 'aus')) {
      if (!auf.zweiter) {
        this.ereignisse.push({ typ: 'fehler', text: rahmen ? 'Nicht getroffen, zweiter Aufschlag' : sch.ausgang === 'netz' ? 'Netz, zweiter Aufschlag' : 'Aus, zweiter Aufschlag' });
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
    if (rahmen) return this.fertig(andere(s), 'Nicht getroffen: Der Ball ging mit dem Rahmen ins Netz');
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
