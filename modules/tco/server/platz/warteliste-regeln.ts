/**
 * Warteliste (frei.ts): Wie lange eine frei gewordene Zeit dem Ersten angeboten wird. Reine Rechenregeln ohne Datenbank.
 *
 * Die Frist läuft nur tagsüber (7–22 Uhr) – wer schläft, verliert sein Angebot nicht. Sie endet spätestens `alle_stunden` vor
 * Buchungsschluss; bleibt dafür zu wenig Zeit, gibt es kein Einzelangebot: Alle Wartenden erfahren es gleichzeitig, damit die Zeit
 * nicht leer bleibt.
 */
export const NACHT_AB = 22 * 60;
export const NACHT_BIS = 7 * 60;
/** ab so vielen Stunden vor Buchungsschluss gilt die kurze Frist */
export const KURZ_AB_STUNDEN = 24;
/** kürzer wird nichts einzeln angeboten */
export const FRIST_MINDEST = 15;

export interface WartelisteRegeln {
  /** Minuten je Angebot; 0 = kein Einzelangebot, immer alle gleichzeitig benachrichtigen */
  frist: number;
  /** Minuten je Angebot in den letzten 24 Stunden vor Buchungsschluss */
  kurz: number;
  /** in den letzten Stunden vor Buchungsschluss alle gleichzeitig benachrichtigen */
  alle_stunden: number;
}
interface Zeit { datum: string; min: number }

const TAG = 1440;
const absolut = (z: Zeit) => Date.parse(`${z.datum}T00:00:00Z`) / 60_000 + z.min;
const zeit = (a: number): Zeit => ({ datum: new Date(Math.floor(a / TAG) * TAG * 60_000).toISOString().slice(0, 10), min: a % TAG });

/** Minuten zwischen a und b, die nicht in der Nacht liegen */
function tagMinuten(a: number, b: number): number {
  let n = 0;
  for (let t = Math.floor(a / TAG) * TAG; t < b; t += TAG) n += Math.max(0, Math.min(b, t + NACHT_AB) - Math.max(a, t + NACHT_BIS));
  return n;
}
/** Zeitpunkt, zu dem ab a genau n Minuten außerhalb der Nacht vergangen sind */
function nachTagMinuten(a: number, n: number): number {
  for (let t = Math.floor(a / TAG) * TAG; ; t += TAG) {
    const start = Math.max(a, t + NACHT_BIS);
    const frei = Math.max(0, t + NACHT_AB - start);
    if (n <= frei) return start + n;
    n -= frei;
  }
}

/** Ende des Angebots (Uhrzeit des Vereins) – null: nicht einzeln anbieten, sondern alle Wartenden benachrichtigen */
export function angebotsFrist(jetzt: Zeit, beginn: Zeit, vorlaufStunden: number, r: WartelisteRegeln): Zeit | null {
  if (r.frist <= 0) return null;
  const a = absolut(jetzt);
  const schluss = absolut(beginn) - vorlaufStunden * 60;
  const verfuegbar = tagMinuten(a, schluss - r.alle_stunden * 60);
  if (verfuegbar < FRIST_MINDEST) return null;
  const n = schluss - a < KURZ_AB_STUNDEN * 60 ? Math.min(r.kurz, r.frist) : r.frist;
  return zeit(nachTagMinuten(a, Math.min(n, verfuegbar)));
}
