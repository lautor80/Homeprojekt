/** Tennissimulator – Geräusche aus dem Browser erzeugt (kein Laden von Dateien): Schlag, Aufsprung, Netz, Punkt */
export class Ton {
  private ctx: AudioContext | null = null;
  an = true;
  private start(): AudioContext | null {
    if (!this.an) return null;
    try {
      this.ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch { return null; }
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
  /** `hart`: Abfluggeschwindigkeit in m/s */
  schlag(hart: number) { const k = Math.min(1, hart / 38); this.rauschen(0.09, 900 + k * 900, 0.5 + k * 0.5); this.klang(190 + k * 60, 0.09, 0.35 + k * 0.3); }
  aufsprung() { this.rauschen(0.07, 420, 0.4); this.klang(120, 0.06, 0.22); }
  netz() { this.rauschen(0.22, 240, 0.5, 0.6); }
  punkt(gewonnen: boolean) { if (gewonnen) { this.klang(660, 0.14, 0.12); this.klang(880, 0.2, 0.12, 0.12); } else this.klang(300, 0.25, 0.1); }
  wahl() { this.klang(1100, 0.04, 0.05); }
}
