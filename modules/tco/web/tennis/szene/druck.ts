import { fehlerMelden } from '@core/fehler';
import type { Artikel, Druck } from '../tour/kollektion';

/**
 * Tennissimulator – Drucke der Vereinskollektion, mit dem Zeichenstift nachgezeichnet (keine Bilder aus dem Shop).
 * Eine Zeichenfläche zeigt das Oberteil von vorn oder hinten: Grundfarbe, Reißverschluss, Kapuzenband und Tasche, darauf
 * das Motiv. Das Vereinslogo kommt als Bild vom Portal selbst (`/tennis/vereinslogo.png`, weiß auf durchsichtig) und wird
 * eingefärbt; solange es lädt, fehlt nur das Logo. Die Figur legt die Fläche über die Brust (figurLader.ts), die Umkleide
 * zeigt sie als kleines Bild.
 */
const LOGO_ORT = '/tennis/vereinslogo.png';
/** Ausschnitt des Logos mit dem runden Emblem (Bild 800 × 487) */
const EMBLEM = { x: 258, y: 122, b: 264, h: 238 };
const SCHRIFT = '"72", "72full", Arial, Helvetica, sans-serif';

let logo: HTMLImageElement | null = null, laden: Promise<void> | null = null;
/** lädt das Vereinslogo einmal; danach zeichnen alle Flächen mit Logo */
export function logoLaden(): Promise<void> {
  if (!laden) {
    laden = new Promise<void>((fertig) => {
      const b = new Image();
      b.onload = () => { logo = b; fertig(); };
      b.onerror = () => { fehlerMelden('Vereinslogo der Kollektion')(new Error('Das Vereinslogo konnte nicht geladen werden.')); fertig(); };
      b.src = LOGO_ORT;
    });
  }
  return laden;
}
export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
/** dunklerer oder hellerer Ton derselben Farbe – für Nähte, Tasche und Reißverschluss */
function schatten(c: number, staerke = 0.22): string {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, hell = (r * 0.3 + g * 0.6 + b * 0.1) / 255;
  const z = hell < 0.25 ? 255 : 0, m = (v: number) => Math.round(v + (z - v) * staerke);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

let hilfe: HTMLCanvasElement | null = null;
/** Logo (oder nur das Emblem) eingefärbt in ein Rechteck zeichnen; ohne geladenes Logo ein schlichter Ring */
function logoMalen(c: CanvasRenderingContext2D, farbe: string, x: number, y: number, b: number, nurEmblem: boolean) {
  const q = nurEmblem ? EMBLEM : { x: 0, y: 0, b: 800, h: 487 }, h = (b * q.h) / q.b;
  if (!logo) {
    c.save(); c.strokeStyle = farbe; c.lineWidth = Math.max(2, b * 0.06); c.beginPath(); c.arc(x + b / 2, y + h / 2, Math.min(b, h) * 0.42, 0, Math.PI * 2); c.stroke(); c.restore();
    return;
  }
  if (!hilfe) hilfe = document.createElement('canvas');
  const B = Math.max(2, Math.ceil(b)), H = Math.max(2, Math.ceil(h));
  hilfe.width = B; hilfe.height = H;
  const k = hilfe.getContext('2d')!;
  k.clearRect(0, 0, B, H); k.imageSmoothingQuality = 'high';
  k.drawImage(logo, q.x, q.y, q.b, q.h, 0, 0, B, H);
  k.globalCompositeOperation = 'source-in'; k.fillStyle = farbe; k.fillRect(0, 0, B, H); k.globalCompositeOperation = 'source-over';
  c.drawImage(hilfe, x, y, b, h);
}
const schrift = (c: CanvasRenderingContext2D, px: number, art = '900') => { c.font = `${art} ${px}px ${SCHRIFT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; };
/** Text auf eine feste Breite gezogen (gestaucht oder gestreckt) */
function textBreit(c: CanvasRenderingContext2D, t: string, x: number, y: number, breite: number, hoch = 1) {
  const b = c.measureText(t).width || 1;
  c.save(); c.translate(x, y); c.scale(breite / b, hoch); c.fillText(t, 0, 0); c.restore();
}
/** Text Buchstabe für Buchstabe entlang eines Bogens um (mx, my) */
function textBogen(c: CanvasRenderingContext2D, t: string, mx: number, my: number, r: number, von: number, bis: number) {
  const n = t.length;
  for (let i = 0; i < n; i++) {
    const w = von + ((bis - von) * (i + 0.5)) / n;
    c.save(); c.translate(mx + Math.sin(w) * r, my - Math.cos(w) * r); c.rotate(w); c.fillText(t[i], 0, 0); c.restore();
  }
}

/** Motiv in ein Quadrat der Kantenlänge `G` ab (x0, 0) zeichnen – die Fläche zeigt den Rumpf von der Schulter bis zum Saum */
function motivMalen(c: CanvasRenderingContext2D, d: Druck, x0: number, G: number) {
  const f = hex(d.farbe), f2 = hex(d.farbe2 ?? d.farbe), X = (u: number) => x0 + u * G, L = (u: number) => u * G;
  c.save(); c.fillStyle = f; c.strokeStyle = f;
  switch (d.motiv) {
    case 'logo': logoMalen(c, f, X(0.25), L(0.19), L(0.5), false); break;
    case 'emblem': logoMalen(c, f, X(0.29), L(0.2), L(0.42), true); break;
    // Emblem auf der Brust: links vom Träger aus, also rechts im Bild
    case 'emblemKlein': logoMalen(c, f, X(0.575), L(0.205), L(0.125), true); break;
    case 'oval':
      c.beginPath(); c.ellipse(X(0.5), L(0.3), L(0.125), L(0.05), 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = f2; schrift(c, L(0.042)); textBreit(c, 'OBERTHAL', X(0.5), L(0.302), L(0.17));
      break;
    case 'jahr':
      schrift(c, L(0.2)); textBreit(c, '1971', X(0.5), L(0.31), L(0.4));
      c.fillStyle = f2; c.fillRect(X(0.28), L(0.3), L(0.44), L(0.02));
      c.fillStyle = f; schrift(c, L(0.03), '700'); textBreit(c, 'TENNISCLUB OBERTHAL', X(0.5), L(0.43), L(0.36));
      break;
    case 'tennisclub':
      schrift(c, L(0.15)); textBreit(c, 'TENNIS', X(0.5), L(0.27), L(0.42), 1.25); textBreit(c, 'CLUB', X(0.5), L(0.45), L(0.36), 1.25);
      break;
    case 'platz': {
      const x = X(0.3), y = L(0.16), b = L(0.4), h = L(0.5), kopf = h * 0.24;
      c.fillStyle = f2; c.fillRect(x, y, b, kopf); c.fillStyle = f; c.fillRect(x, y + kopf, b, h - kopf);
      c.fillStyle = '#ffffff'; schrift(c, L(0.03), '700'); textBreit(c, 'TENNISCLUB', x + b / 2, y + kopf * 0.36, b * 0.5); textBreit(c, 'OBERTHAL', x + b / 2, y + kopf * 0.7, b * 0.38);
      // Linien eines Sandplatzes, schräg von oben
      c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1.5, L(0.007)); c.beginPath();
      const p = (u: number, v: number): [number, number] => [x + u * b, y + kopf + v * (h - kopf)];
      for (const [a, e] of [[p(0, 0.34), p(1, 0.2)], [p(0.42, 0.29), p(0.6, 1)], [p(0.42, 0.29), p(0.36, 0)], [p(0.12, 0.33), p(0.3, 1)]] as [[number, number], [number, number]][]) { c.moveTo(a[0], a[1]); c.lineTo(e[0], e[1]); }
      c.stroke();
      c.fillStyle = '#e8ef5a'; c.beginPath(); c.arc(...p(0.74, 0.62), L(0.014), 0, Math.PI * 2); c.fill();
      break;
    }
    case 'welle': {
      schrift(c, L(0.062));
      const zeilen = ['TENNISCLUB', 'OBERTHAL', 'TENNISCLUB', 'OBERTHAL', 'TENNISCLUB', 'OBERTHAL'];
      zeilen.forEach((t, z) => {
        const b = L(0.4), y = L(0.165 + z * 0.072);
        for (let i = 0; i < t.length; i++) {
          const u = (i + 0.5) / t.length, w = Math.sin(u * Math.PI * 2 + z * 1.1);
          c.save(); c.translate(X(0.5) - b / 2 + u * b, y + w * L(0.012)); c.rotate(Math.cos(u * Math.PI * 2 + z * 1.1) * 0.16); c.scale(0.9, 1.15); c.fillText(t[i], 0, 0); c.restore();
        }
      });
      break;
    }
    case 'since':
      schrift(c, L(0.1), 'italic 900'); textBreit(c, 'SINCE 1971', X(0.5), L(0.25), L(0.44));
      c.fillStyle = f2; schrift(c, L(0.085), 'italic 400'); c.save(); c.translate(X(0.52), L(0.345)); c.rotate(-0.07); c.fillText('TC Oberthal', 0, 0); c.restore();
      break;
    case 'kreis':
      logoMalen(c, f, X(0.41), L(0.285), L(0.18), true);
      schrift(c, L(0.05), '700');
      textBogen(c, 'TENNISCLUB · OBERTHAL · ', X(0.5), L(0.365), L(0.155), -1.31, Math.PI * 2 - 1.31);
      break;
    case 'streifen': {
      logoMalen(c, f2, X(0.455), L(0.13), L(0.09), true);
      let y = L(0.245);
      for (const dick of [0.036, 0.03, 0.024, 0.019, 0.014, 0.01, 0.007]) { c.fillRect(X(0.2), y, L(0.6), L(dick)); y += L(dick + 0.016); }
      break;
    }
    case 'zahl71':
      c.fillRect(X(0.33), L(0.17), L(0.34), L(0.008)); c.fillRect(X(0.33), L(0.465), L(0.34), L(0.008));
      schrift(c, L(0.26)); textBreit(c, '71', X(0.5), L(0.325), L(0.34));
      c.globalCompositeOperation = 'destination-out'; c.fillRect(X(0.3), L(0.318), L(0.4), L(0.012)); c.globalCompositeOperation = 'source-over';
      break;
    case 'sunday':
      schrift(c, L(0.1), '700');
      c.font = `700 ${L(0.1)}px Georgia, "Times New Roman", serif`;
      ['Sunday', 'Tennis', 'Club'].forEach((t, i) => c.fillText(t, X(0.5), L(0.2 + i * 0.095)));
      logoMalen(c, f2, X(0.455), L(0.46), L(0.09), true);
      break;
    case 'liebe':
      schrift(c, L(0.07)); textBreit(c, 'OBERTHAL', X(0.47), L(0.28), L(0.3));
      c.font = `italic 400 ${L(0.085)}px Georgia, "Times New Roman", serif`; c.save(); c.translate(X(0.6), L(0.36)); c.rotate(-0.1); c.fillText('Liebe', 0, 0); c.restore();
      break;
    case 'strick': {
      const zick = (y: number, h: number) => { c.beginPath(); for (let i = 0; i <= 32; i++) { const x = X(0.1 + (0.8 * i) / 32), yy = y + (i % 2 ? h : 0); if (i) c.lineTo(x, yy); else c.moveTo(x, yy); } c.stroke(); };
      const kreuze = (y: number) => { for (let i = 0; i < 13; i++) { const x = X(0.13 + i * 0.0617), r = L(0.014); c.beginPath(); c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x + r, y - r); c.lineTo(x - r, y + r); c.moveTo(x, y - r * 1.3); c.lineTo(x, y + r * 1.3); c.stroke(); } };
      c.lineWidth = Math.max(1.5, L(0.008));
      zick(L(0.2), L(0.02)); kreuze(L(0.255)); zick(L(0.29), L(0.02));
      schrift(c, L(0.036), '700'); c.strokeRect(X(0.3), L(0.335), L(0.4), L(0.075)); textBreit(c, 'TENNISCLUB', X(0.5), L(0.357), L(0.3)); textBreit(c, 'OBERTHAL', X(0.5), L(0.39), L(0.24));
      zick(L(0.435), L(0.02)); kreuze(L(0.49)); zick(L(0.525), L(0.02));
      break;
    }
    case 'meister': {
      const m = X(0.5), y = L(0.2), b = L(0.11);
      c.beginPath(); c.moveTo(m - b, y); c.lineTo(m + b, y); c.quadraticCurveTo(m + b, y + b * 1.5, m, y + b * 1.6); c.quadraticCurveTo(m - b, y + b * 1.5, m - b, y); c.fill();
      c.fillRect(m - b * 0.12, y + b * 1.5, b * 0.24, b * 0.5); c.fillRect(m - b * 0.6, y + b * 1.95, b * 1.2, b * 0.2);
      c.lineWidth = L(0.012); c.beginPath(); c.arc(m - b, y + b * 0.45, b * 0.36, Math.PI * 0.5, Math.PI * 1.5); c.stroke(); c.beginPath(); c.arc(m + b, y + b * 0.45, b * 0.36, -Math.PI * 0.5, Math.PI * 0.5); c.stroke();
      schrift(c, L(0.04), '700'); textBreit(c, 'TURNIERSIEG', m, L(0.48), L(0.3));
      break;
    }
  }
  c.restore();
}

/** Eine Seite des Oberteils: Grundfarbe, Schnittmerkmale, Motiv. `G` Kantenlänge, `x0` linker Rand auf der Zeichenfläche */
export function seiteMalen(c: CanvasRenderingContext2D, a: Artikel, seite: 'vorn' | 'hinten', x0: number, G: number) {
  const X = (u: number) => x0 + u * G, L = (u: number) => u * G;
  c.save(); c.beginPath(); c.rect(x0, 0, G, G); c.clip();
  c.fillStyle = hex(a.hemd); c.fillRect(x0, 0, G, G);
  if (seite === 'vorn') {
    if (a.schnitt === 'jacke') {
      // Reißverschluss mit Blende
      c.fillStyle = schatten(a.hemd, 0.16); c.fillRect(X(0.487), 0, L(0.026), G);
      c.fillStyle = a.akzent === a.hemd ? schatten(a.hemd, 0.4) : hex(a.akzent); c.fillRect(X(0.4965), 0, L(0.007), G);
    }
    if (a.schnitt === 'hoodie') {
      // Kordeln und Bauchtasche
      c.strokeStyle = schatten(a.hemd, 0.55); c.lineWidth = L(0.008); c.lineCap = 'round'; c.beginPath();
      c.moveTo(X(0.468), L(0.1)); c.lineTo(X(0.462), L(0.2)); c.moveTo(X(0.532), L(0.1)); c.lineTo(X(0.538), L(0.2)); c.stroke();
      c.strokeStyle = schatten(a.hemd, 0.2); c.lineWidth = L(0.007); c.beginPath();
      c.moveTo(X(0.3), L(0.9)); c.lineTo(X(0.34), L(0.66)); c.lineTo(X(0.66), L(0.66)); c.lineTo(X(0.7), L(0.9)); c.stroke();
    }
    if (a.name.startsWith('Poloshirt')) { c.fillStyle = hex(a.akzent); c.fillRect(X(0.485), L(0.06), L(0.03), L(0.14)); c.fillStyle = schatten(a.akzent, 0.35); for (const y of [0.1, 0.145, 0.19]) { c.beginPath(); c.arc(X(0.5), L(y), L(0.006), 0, Math.PI * 2); c.fill(); } }
  }
  const d = seite === 'vorn' ? a.vorn : a.hinten;
  // unter der Kapuze sitzt der Rückendruck tiefer
  if (d && seite === 'hinten' && a.schnitt === 'hoodie') c.translate(0, G * 0.1);
  if (d) motivMalen(c, d, x0, G);
  c.restore();
}

/** Kleines Bild eines Artikels für die Auswahl: die Seite mit dem auffälligeren Druck */
export function vorschauMalen(flaeche: HTMLCanvasElement, a: Artikel) {
  const c = flaeche.getContext('2d'); if (!c) return;
  const G = flaeche.width, seite = a.hinten ? 'hinten' : 'vorn';
  // Ausschnitt: die Brust (das obere, mittlere Stück der Seite)
  const gross = document.createElement('canvas'); gross.width = gross.height = G * 2;
  const k = gross.getContext('2d'); if (!k) return;
  seiteMalen(k, a, seite, 0, G * 2);
  c.clearRect(0, 0, G, flaeche.height);
  c.drawImage(gross, G * 0.26, G * 0.2, G * 1.48, G * 1.48 * (flaeche.height / G), 0, 0, G, flaeche.height);
}
