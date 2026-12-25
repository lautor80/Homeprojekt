/**
 * Tennissimulator – Geräusche. Schlag und Aufsprung sind kurze Aufnahmen vom Portal selbst (`web/public/tennis/ton/`,
 * Quelle und Lizenz in `LIZENZ.txt` dort); Netz, Punkt und Auswahl erzeugt der Browser. Fehlt eine Aufnahme oder lässt sie
 * sich nicht lesen, erzeugt der Browser auch Schlag und Aufsprung – das wird einmal gemeldet.
 *
 * Geladen und gelesen wird erst, wenn der Ton an ist: beim Betreten des Platzes (`vorladen`), sonst beim ersten Geräusch.
 * Die Tonausgabe selbst entsteht erst beim ersten Geräusch, weil der Browser Ton erst nach einer Eingabe erlaubt.
 * Ausgabe und Aufnahmen teilen sich alle Plätze.
 */
import { fehlerMelden } from '@core/fehler';
import type { BelagId } from './logik/platz';
import { TON_DATEIEN, TON_ORT, aufsprungKlang, schlagKlang, type Klang, type SchlagWie, type TonGruppe } from './tonRegeln';

let ausgabe: AudioContext | null = null;
let dateien: Promise<{ gruppe: TonGruppe; name: string; daten: ArrayBuffer | null; grund: string }[]> | null = null;
let lesen: Promise<void> | null = null;
const proben = new Map<TonGruppe, AudioBuffer[]>();

/** Dateien holen (noch ohne Tonausgabe). Jede Datei für sich: eine fehlende nimmt den anderen nichts weg. */
function holen() {
  dateien ??= Promise.all((Object.keys(TON_DATEIEN) as TonGruppe[]).flatMap((gruppe) => TON_DATEIEN[gruppe].map(async (name) => {
    try {
      const r = await fetch(TON_ORT + name);
      if (!r.ok) return { gruppe, name, daten: null, grund: `HTTP ${r.status}` };
      return { gruppe, name, daten: await r.arrayBuffer(), grund: '' };
    } catch (e) { return { gruppe, name, daten: null, grund: e instanceof Error ? e.message : String(e) }; }
  })));
  return dateien;
}

/** Aufnahmen einmal lesen; was fehlt oder sich nicht lesen lässt, wird einmal gemeldet */
function einlesen(c: BaseAudioContext) {
  lesen ??= holen().then(async (liste) => {
    const fehlt: string[] = [];
    for (const d of liste) {
      if (!d.daten) { fehlt.push(`${d.name} (${d.grund})`); continue; }
      try {
        // Form mit Rückruf: die kennt auch älteres Safari. Neuere Browser geben zusätzlich ein Versprechen zurück.
        const p = await new Promise<AudioBuffer>((ok, nein) => { (c.decodeAudioData(d.daten!, ok, nein) as Promise<AudioBuffer> | undefined)?.catch(nein); });
        proben.set(d.gruppe, [...(proben.get(d.gruppe) ?? []), p]);
      } catch { fehlt.push(`${d.name} (nicht lesbar)`); }
    }
    if (fehlt.length) throw new Error(`${fehlt.join(', ')} – dafür erzeugt der Browser das Geräusch`);
  }).catch(fehlerMelden('Aufnahmen für Schlag und Aufsprung'));
}

export class Ton {
  an = true;
  /** Belag für den Aufsprung */
  belag: BelagId = 'sand';
  private zuletzt: Partial<Record<TonGruppe, number>> = {};

  private start(): AudioContext | null {
    if (!this.an) return null;
    try {
      ausgabe ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      if (ausgabe.state === 'suspended') void ausgabe.resume();
      einlesen(ausgabe);
      return ausgabe;
    } catch { return null; }
  }
  /** Beim Betreten des Platzes: Dateien schon holen, damit der erste Schlag die Aufnahme hat */
  vorladen() {
    if (!this.an) return;
    // Lesen geht ohne Tonausgabe (die erlaubt der Browser erst nach einer Eingabe); wo das fehlt, liest `start`
    try { einlesen(new (window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext)(1, 1, 44100)); } catch { void holen(); }
  }

  /** Aufnahme abspielen; `false`, solange es keine gibt. Aufnahmen wechseln sich ab, Tempo ±5 %, Lautstärke ±10 %. */
  private probe(gruppe: TonGruppe, k: Klang): boolean {
    const c = this.start(), liste = proben.get(gruppe);
    if (!c || !liste?.length) return false;
    let nr = Math.floor(Math.random() * liste.length);
    if (liste.length > 1 && nr === this.zuletzt[gruppe]) nr = (nr + 1) % liste.length;
    this.zuletzt[gruppe] = nr;
    const q = c.createBufferSource(); q.buffer = liste[nr]; q.playbackRate.value = k.rate * (0.95 + Math.random() * 0.1);
    const g = c.createGain(); g.gain.value = k.laut * (0.9 + Math.random() * 0.2);
    if (k.tiefpass) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = k.tiefpass;
      q.connect(f).connect(g);
    } else q.connect(g);
    g.connect(c.destination); q.start();
    return true;
  }
  private rauschen(dauer: number, frequenz: number, laut: number, q = 1.2) {
    const c = this.start(); if (!c) return;
    const n = Math.floor(c.sampleRate * dauer), puffer = c.createBuffer(1, n, c.sampleRate), d = puffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.2);
    const q1 = c.createBufferSource(); q1.buffer = puffer;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = frequenz; f.Q.value = q;
    const g = c.createGain(); g.gain.value = laut;
    q1.connect(f).connect(g).connect(c.destination); q1.start();
  }
  private klang(frequenz: number, dauer: number, laut: number, nach = 0) {
    const c = this.start(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + nach;
    o.type = 'sine'; o.frequency.setValueAtTime(frequenz, t); o.frequency.exponentialRampToValueAtTime(frequenz * 0.5, t + dauer);
    g.gain.setValueAtTime(laut, t); g.gain.exponentialRampToValueAtTime(0.001, t + dauer);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dauer);
  }
  /** `hart`: Abfluggeschwindigkeit in m/s; `wie`: Schlagart, Aufschlag, Volley, Rahmentreffer */
  schlag(hart: number, wie?: SchlagWie) {
    if (this.probe('schlag', schlagKlang(hart, wie))) return;
    const k = Math.min(1, hart / 38); this.rauschen(0.09, 900 + k * 900, 0.5 + k * 0.5); this.klang(190 + k * 60, 0.09, 0.35 + k * 0.3);
  }
  aufsprung() {
    if (this.probe(this.belag, aufsprungKlang(this.belag))) return;
    this.rauschen(0.07, 420, 0.4); this.klang(120, 0.06, 0.22);
  }
  netz() { this.rauschen(0.22, 240, 0.5, 0.6); }
  punkt(gewonnen: boolean) { if (gewonnen) { this.klang(660, 0.14, 0.12); this.klang(880, 0.2, 0.12, 0.12); } else this.klang(300, 0.25, 0.1); }
  wahl() { this.klang(1100, 0.04, 0.05); }
}
