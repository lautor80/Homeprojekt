/**
 * Vorstandssitzungen – Zeitplan der Tagesordnung (ohne Datenbank, auch in der Oberfläche genutzt).
 *
 *  - Jeder Tagesordnungspunkt kann eine geplante Dauer in Minuten haben (leer = nicht geplant, zählt als 0).
 *  - Voraussichtlicher Beginn je Punkt = Beginn der Sitzung + Dauer der Punkte davor (nur mit Beginn und mindestens einer Dauer).
 *  - Verfügbar = Ende − Beginn der Sitzung (über Mitternacht: + 24 Std.); ohne Ende keine Angabe.
 *  - Stand: ok bis 90 % der verfügbaren Zeit, knapp darüber bis 100 %, zu viel darüber.
 */
export const DAUER_MAX = 600;

export interface Zeitplan {
  /** voraussichtlicher Beginn je Punkt (HH:MM) oder null */
  start: (string | null)[];
  /** Summe der geplanten Minuten */
  geplant: number;
  /** Minuten zwischen Beginn und Ende der Sitzung (null ohne Beginn oder Ende) */
  verfuegbar: number | null;
  /** voraussichtliches Ende nach Plan (HH:MM) oder null */
  ende: string | null;
  /** Punkte ohne geplante Dauer */
  ohne: number;
  stand: 'OK' | 'KNAPP' | 'ZU_VIEL' | null;
}

const minuten = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const uhr = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export function zeitplan(beginn: string | null | undefined, ende: string | null | undefined, dauern: (number | null | undefined)[]): Zeitplan {
  const b = minuten(beginn), e = minuten(ende);
  const geplant = dauern.reduce<number>((s, d) => s + (d && d > 0 ? d : 0), 0);
  const ohne = dauern.filter((d) => !d || d <= 0).length;
  const verfuegbar = b != null && e != null ? (e > b ? e - b : e + 24 * 60 - b) : null;
  let t = b;
  const start = dauern.map((d) => {
    if (t == null || !geplant) return null;
    const s = uhr(t);
    t += d && d > 0 ? d : 0;
    return s;
  });
  const stand = verfuegbar == null || !geplant ? null : geplant > verfuegbar ? 'ZU_VIEL' : geplant > verfuegbar * 0.9 ? 'KNAPP' : 'OK';
  return { start, geplant, verfuegbar, ende: b != null && geplant ? uhr(b + geplant) : null, ohne, stand };
}

/** „1 Std. 35 Min.“ bzw. „45 Min.“ */
export function dauerText(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} Std.${m ? ` ${m} Min.` : ''}` : `${m} Min.`;
}
