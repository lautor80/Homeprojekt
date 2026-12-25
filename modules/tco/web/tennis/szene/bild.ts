import type { Punkt } from '../logik/ablauf';
import type { Kontakt } from '../logik/taktik';
import type { FigurZustand, Schwung } from './figur';

/** Tennissimulator – übersetzt einen laufenden Punkt in die Haltung beider Figuren (Ort, Lauf, Schlagbewegung, Jubel) */
const schwung = (k: Kontakt, aufschlag: boolean): Schwung => (aufschlag ? 'aufschlag' : k.volley ? (k.ball.y > 2.15 ? 'schmetter' : k.schlag === 'VH' ? 'volleyVH' : 'volleyRH') : k.schlag);
export function figurenBild(p: Punkt, jubel: [number, number]): [FigurZustand, FigurZustand] {
  return [0, 1].map((i) => {
    const o = p.ort(i as 0 | 1), v = p.lauf(i as 0 | 1), l = p.lage, le = p.letzter[i];
    let sw: Schwung | null = null, bis = 0, hoehe = 1;
    if (l && l.schlaeger === i && l.kontakt.t - p.t < 1) { sw = schwung(l.kontakt, !!l.aufschlag); bis = l.kontakt.t - p.t; hoehe = l.kontakt.ball.y; }
    else if (le && p.t - le.t < 0.75) { sw = schwung(le.kontakt, le.aufschlag); bis = le.t - p.t; hoehe = le.kontakt.ball.y; }
    return { x: o.x, z: o.z, vx: v.x, vz: v.z, schwung: sw, bis, hoehe, jubel: jubel[i] };
  }) as [FigurZustand, FigurZustand];
}
