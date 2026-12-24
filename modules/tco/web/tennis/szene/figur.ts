import * as THREE from 'three';

/**
 * Tennissimulator – Spielfigur aus einfachen Körpern mit errechneter Bewegung (Laufen, Ausholen, Schlag, Aufschlag).
 * Keine Modelldateien: Das Portal lädt nichts von außen, und die Figur bleibt wenige Kilobyte groß.
 */
export interface FigurFarben { hemd: number; hose: number; haut: number; haar: number; schlaeger: number }
export type Schwung = 'VH' | 'RH' | 'aufschlag' | 'volleyVH' | 'volleyRH' | 'schmetter';
export interface FigurZustand {
  x: number; z: number; /** Laufgeschwindigkeit m/s */ vx: number; vz: number;
  /** laufender oder kommender Schlag: Art und Sekunden bis zum Treffen (negativ: danach) */ schwung: Schwung | null; bis: number;
  /** Treffhöhe des Balls */ hoehe: number; jubel: number;
}
const glatt = (a: number, b: number, t: number) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export class Figur {
  readonly wurzel = new THREE.Group();
  private koerper = new THREE.Group();
  private rumpf = new THREE.Group();
  private kopf: THREE.Mesh;
  private arm: [THREE.Group, THREE.Group]; private unterarm: [THREE.Group, THREE.Group];
  private bein: [THREE.Group, THREE.Group]; private knie: [THREE.Group, THREE.Group];
  private schlaeger = new THREE.Group();
  private phase = 0;
  private drehung = 0;

  /** `blick`: +1 schaut nach +z, −1 nach −z; `links`: Linkshänder */
  constructor(f: FigurFarben, private blick: 1 | -1, private links: boolean) {
    const mat = (c: number, rau = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: rau });
    const haut = mat(f.haut, 0.65), hemd = mat(f.hemd), hose = mat(f.hose), schuh = mat(0xf4f4f0, 0.6);
    const teil = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => { const k = new THREE.Mesh(g, m); k.position.y = y; k.castShadow = true; return k; };
    const kapsel = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 6, 14);
    this.wurzel.add(this.koerper);
    this.koerper.position.y = 0.92;
    this.koerper.add(this.rumpf);
    // Becken und Oberkörper
    const becken = teil(kapsel(0.15, 0.12), hose, 0.02); becken.rotation.z = Math.PI / 2; becken.scale.set(1, 0.95, 0.85);
    this.koerper.add(becken);
    const brust = teil(kapsel(0.165, 0.3), hemd, 0.33); brust.scale.set(1.12, 1, 0.74);
    const schulter = teil(kapsel(0.085, 0.3), hemd, 0.52); schulter.rotation.z = Math.PI / 2;
    const hals = teil(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), haut, 0.64);
    this.kopf = teil(new THREE.SphereGeometry(0.115, 20, 16), haut, 0.78); this.kopf.scale.set(0.92, 1.08, 1);
    const haar = teil(new THREE.SphereGeometry(0.121, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), mat(f.haar, 0.9), 0.795); haar.rotation.x = -0.25;
    const schirm = teil(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 16, 1, false, -0.9, 1.8), mat(0xffffff, 0.7), 0.83); schirm.position.z = 0.09;
    const stirn = teil(new THREE.TorusGeometry(0.113, 0.016, 8, 24), mat(0xffffff, 0.7), 0.83); stirn.rotation.x = Math.PI / 2;
    this.rumpf.add(brust, schulter, hals, this.kopf, haar, schirm, stirn);
    // Arme
    const armBau = (s: 1 | -1): [THREE.Group, THREE.Group] => {
      const a = new THREE.Group(); a.position.set(0.235 * s, 0.52, 0);
      const aermel = teil(kapsel(0.062, 0.1), hemd, -0.08), ober = teil(kapsel(0.046, 0.2), haut, -0.16);
      const u = new THREE.Group(); u.position.y = -0.3;
      u.add(teil(kapsel(0.04, 0.2), haut, -0.13), teil(new THREE.SphereGeometry(0.048, 12, 10), haut, -0.27));
      a.add(aermel, ober, u); this.rumpf.add(a);
      return [a, u];
    };
    const [al, ul] = armBau(-1), [ar, ur] = armBau(1);
    this.arm = [al, ar]; this.unterarm = [ul, ur];
    // Beine
    const beinBau = (s: 1 | -1): [THREE.Group, THREE.Group] => {
      const b = new THREE.Group(); b.position.set(0.095 * s, 0, 0);
      const k = new THREE.Group(); k.position.y = -0.44;
      const fuss = teil(kapsel(0.05, 0.15), schuh, -0.43); fuss.rotation.x = Math.PI / 2; fuss.position.z = 0.06;
      k.add(teil(kapsel(0.052, 0.3), haut, -0.2), fuss, teil(new THREE.CylinderGeometry(0.05, 0.047, 0.08, 10), schuh, -0.36));
      b.add(teil(kapsel(0.078, 0.2), hose, -0.12), teil(kapsel(0.064, 0.26), haut, -0.24), k);
      this.koerper.add(b);
      return [b, k];
    };
    const [bl, kl] = beinBau(-1), [br, kr] = beinBau(1);
    this.bein = [bl, br]; this.knie = [kl, kr];
    // Schläger in der Schlaghand
    const rahmen = teil(new THREE.TorusGeometry(0.13, 0.012, 8, 28), mat(f.schlaeger, 0.4)); rahmen.scale.set(0.85, 1.15, 1); rahmen.position.y = -0.47;
    const saiten = new THREE.Mesh(new THREE.CircleGeometry(0.125, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
    saiten.scale.set(0.85, 1.15, 1); saiten.position.y = -0.47;
    const griff = teil(new THREE.CylinderGeometry(0.014, 0.017, 0.3, 8), mat(0x222222, 0.9), -0.18);
    this.schlaeger.add(rahmen, saiten, griff);
    this.schlaeger.position.y = -0.27;
    this.unterarm[links ? 0 : 1].add(this.schlaeger);
    this.wurzel.rotation.y = blick === 1 ? 0 : Math.PI;
  }

  setzen(z: FigurZustand, dt: number) {
    const tempo = Math.hypot(z.vx, z.vz), lauf = Math.min(1, tempo / 5.5);
    this.wurzel.position.set(z.x, 0, z.z);
    this.phase += dt * (4 + tempo * 2.1);
    // Laufrichtung relativ zum Blick: seitwärts wird der Körper leicht eingedreht
    const vor = z.vz * this.blick, seit = z.vx * this.blick;
    const ziel = lauf > 0.15 ? Math.atan2(seit, Math.abs(vor) + 2.5) * 0.9 : 0;
    this.drehung += (ziel - this.drehung) * Math.min(1, dt * 8);
    const s = Math.sin(this.phase), c = Math.cos(this.phase), h = this.links ? -1 : 1;
    // Grundhaltung: leicht in den Knien, federnd
    const tief = 0.07 + 0.05 * (1 - lauf) + 0.02 * Math.sin(this.phase * 0.5);
    this.koerper.position.y = 0.92 - tief + Math.abs(c) * 0.035 * lauf + (z.jubel > 0 ? Math.abs(Math.sin(z.jubel * 9)) * 0.12 : 0);
    this.koerper.rotation.set(0.1 + 0.16 * lauf * Math.sign(vor || 1) * (Math.abs(vor) > Math.abs(seit) ? 1 : 0.3), this.drehung, -seit * 0.02);
    const schritt = 0.2 + 0.75 * lauf;
    for (const i of [0, 1]) {
      const v = i === 0 ? s : -s;
      this.bein[i].rotation.set(-v * schritt - 0.28 + tief, 0, (i ? 1 : -1) * 0.07);
      this.knie[i].rotation.x = 0.5 + Math.max(0, -v) * 1.1 * lauf + tief * 2.2;
    }
    // Arme: Bereitschaft (Schläger vor dem Körper), beim Laufen gegengleich
    let rumpfY = 0, rumpfX = 0;
    const arme: [number, number, number, number][] = [[0, 0, 0, 0], [0, 0, 0, 0]]; // je Arm: x, z, y, Ellbogen
    for (const i of [0, 1]) {
      const v = i === 0 ? -s : s;
      arme[i] = [-0.5 + v * 0.5 * lauf, (i ? -1 : 1) * 0.28, 0, -1.25 + 0.3 * lauf];
    }
    const a = this.links ? 0 : 1, n = 1 - a;
    let sx = 0.35, sz = 0, sy = 0;
    if (z.schwung) {
      const t = -z.bis; // <0 vor dem Treffen
      const aus = glatt(-0.62, -0.22, t) * (1 - glatt(-0.16, 0.0, t)), durch = glatt(-0.16, 0.02, t), nach = glatt(0.0, 0.42, t), ende = glatt(0.42, 0.75, t);
      const w = (1 - ende);
      const hoch = Math.max(-0.4, Math.min(0.9, (z.hoehe - 1) * 0.9));
      if (z.schwung === 'aufschlag' || z.schwung === 'schmetter') {
        const wurf = glatt(-0.95, -0.5, t) * (1 - glatt(-0.1, 0.1, t));
        rumpfX = (-0.3 * aus + 0.45 * nach) * w; rumpfY = (0.9 * aus - 0.5 * nach) * h * w;
        arme[n] = [-0.5 - 2.5 * wurf, arme[n][1], 0, -1.25 + 1.2 * wurf];
        arme[a] = [(-0.5 - 1.2 * aus - 2.75 * durch + 3.4 * nach) * w - 0.5 * ende, -0.5 * aus * h, 0, (-2.3 * aus - 0.15 * durch * (1 - nach) - 0.6 * nach) * w - 1.25 * ende];
        sx = 0.35 + (1.4 * aus - 0.35 * durch) * w;
        this.koerper.position.y += 0.1 * durch * (1 - nach) - 0.1 * aus;
      } else {
        const rh = z.schwung === 'RH' || z.schwung === 'volleyRH', vol = z.schwung.startsWith('volley'), k = vol ? 0.45 : 1, r = rh ? -1 : 1;
        rumpfY = r * h * (1.25 * aus - 0.85 * durch * (1 - ende)) * k * w + r * h * 0.25 * aus;
        rumpfX = 0.12 * durch * (1 - ende) - hoch * 0.1;
        // Ausholen nach hinten-außen, Durchschwung nach vorn-oben, Ausschwung über die Schulter
        const zur = (0.9 * aus) * k, vorS = durch * (1 - nach);
        arme[a] = [
          (0.55 * zur - (1.15 + hoch * 0.7) * vorS - (rh ? 1.5 : 2.1) * nach * (vol ? 0.3 : 1)) * w - 0.5 * ende,
          (-(rh ? -0.5 : 1.25) * zur - (rh ? 1.05 : 0.9) * vorS * r + (rh ? -1.2 : 0.5) * nach * (vol ? 0.3 : 1)) * h * w + (1 - w) * 0.28 * -h,
          0, (-0.5 * zur - 0.2 * vorS - (rh ? 0.5 : 1.5) * nach * (vol ? 0.4 : 1)) * w - 1.25 * ende,
        ];
        if (rh) arme[n] = [-0.9 * (aus + vorS) - 0.5, -0.9 * (aus + vorS) * h * -1 + arme[n][1] * 0.3, 0, -1.3]; // beidhändig geführt
        sx = 0.35 + 1.0 * (aus + vorS) * w + (vol ? 0.5 * (aus + vorS) : 0);
        sz = r * h * -0.5 * vorS;
        this.koerper.position.y -= Math.max(0, -hoch) * 0.25 * (aus + vorS);
      }
    }
    this.rumpf.rotation.set(rumpfX, rumpfY, 0);
    for (const i of [0, 1]) { this.arm[i].rotation.set(arme[i][0], arme[i][2], arme[i][1]); this.unterarm[i].rotation.x = arme[i][3]; }
    this.schlaeger.rotation.set(sx, sy, sz);
  }
}
