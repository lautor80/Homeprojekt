/**
 * Sponsoren und Bandenwerbung – Laufzeitregeln ohne Datenbank (Test server/test/tco_sponsoren_regeln.test.ts).
 *
 *  - „Ende“ ist der letzte Tag der Laufzeit; leer = unbefristet.
 *  - Automatische Verlängerung um n Monate: Ein aktiver Vertrag verlängert sich, wenn er nicht bis zum spätesten
 *    Kündigungstermin (Ende minus Kündigungsfrist in Monaten) gekündigt ist. Das im Vertrag gepflegte Ende bleibt dabei
 *    stehen – das aktuelle Ende wird hier gerechnet. Liegt das Ende auf einem Monatsletzten, bleibt es ein Monatsletzter.
 *  - Gekündigte und beendete Verträge verlängern sich nicht: Es gilt das gepflegte Ende.
 *  - Abrechnungsplan (Issue 645):
 *      JAEHRLICH  einmal im Jahr im Abrechnungsmonat der feste Betrag, solange der Vertrag in diesem Monat läuft;
 *      VARIABEL   wie jährlich, aber mit eigenem Betrag je Jahr (ohne Eintrag gilt der Betrag des Vertrags);
 *      EINMALIG   der Gesamtbetrag einmal im ersten Jahr (Jahr des Beginns), fällig ab dem Abrechnungsmonat,
 *                 frühestens im Monat des Beginns.
 *  - Abwicklung: RECHNUNG (Sponsoring mit Gegenleistung – Rechnung aus der App) oder SPENDE (keine Rechnung; die Zahlung
 *    kommt auf ein Spendenkonto, die Zuwendungsbestätigung entsteht in der App Zuwendungsbestätigungen).
 */
export const ARTEN = ['BANDE', 'TRIKOT', 'ANZEIGE', 'SACHLEISTUNG', 'SONSTIGES'] as const;
export const STATUS = ['AKTIV', 'GEKUENDIGT', 'BEENDET'] as const;
export const ABRECHNUNGSARTEN = ['JAEHRLICH', 'VARIABEL', 'EINMALIG'] as const;
export const ABWICKLUNGEN = ['RECHNUNG', 'SPENDE'] as const;
export type Abrechnungsart = (typeof ABRECHNUNGSARTEN)[number];
export type Abwicklung = (typeof ABWICKLUNGEN)[number];
export const ABRECHNUNGSART_TEXT: Record<Abrechnungsart, string> = {
  JAEHRLICH: 'jährlich, fester Betrag', VARIABEL: 'jährlich, Betrag je Jahr', EINMALIG: 'einmalig im ersten Jahr (Gesamtbetrag)',
};
export const ABWICKLUNG_TEXT: Record<Abwicklung, string> = { RECHNUNG: 'Rechnung (Sponsoring)', SPENDE: 'Spende (Zuwendungsbestätigung)' };
export type Art = (typeof ARTEN)[number];
export type Status = (typeof STATUS)[number];
export const ART_TEXT: Record<Art, string> = { BANDE: 'Bandenwerbung', TRIKOT: 'Trikot', ANZEIGE: 'Anzeige', SACHLEISTUNG: 'Sachleistung', SONSTIGES: 'Sonstiges' };
export const STATUS_TEXT: Record<Status, string> = { AKTIV: 'aktiv', GEKUENDIGT: 'gekündigt', BEENDET: 'beendet' };
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Vorlauf der Hinweise in Tagen: „läuft aus“ und „Kündigungsfrist naht“ */
export const TAGE_AUSLAUF = 90;
export const TAGE_FRIST = 60;

/** was die Regeln von einem Vertrag wissen müssen (Datum als JJJJ-MM-TT) */
export interface VertragKern {
  betrag: number;
  beginn: string;
  ende: string | null;
  verlaengerung_monate: number;
  kuendigungsfrist_monate: number;
  abrechnungsmonat: number;
  status: Status;
  /** fehlt = JAEHRLICH (ältere Aufrufer) */
  abrechnungsart?: Abrechnungsart;
  /** nur VARIABEL: Betrag je Jahr; ohne Eintrag gilt `betrag` */
  jahresbetraege?: Record<number, number>;
}
/** Merkliste eines Jahres */
export interface Merk { abgerechnet_am: string | null; bezahlt_am: string | null }

const p2 = (n: number) => String(n).padStart(2, '0');
const tageImMonat = (jahr: number, monat: number) => new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
const teile = (iso: string) => ({ j: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), t: Number(iso.slice(8, 10)) });
export const monatsErster = (jahr: number, monat: number) => `${jahr}-${p2(monat)}-01`;
export const monatsLetzter = (jahr: number, monat: number) => `${jahr}-${p2(monat)}-${p2(tageImMonat(jahr, monat))}`;

/** gültiges Kalenderdatum JJJJ-MM-TT? */
export function istDatum(iso: string | null | undefined): iso is string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const { j, m, t } = teile(iso);
  return m >= 1 && m <= 12 && t >= 1 && t <= tageImMonat(j, m);
}

/**
 * Datum um Monate verschieben (auch rückwärts). Den Tag gibt es im Zielmonat nicht (31.01. + 1 Monat) → Monatsletzter;
 * ein Monatsletzter bleibt Monatsletzter (28.02. + 1 Monat = 31.03.) – so bleibt ein Vertragsende am Monatsende.
 */
export function plusMonate(iso: string, monate: number): string {
  const { j, m, t } = teile(iso);
  const n = j * 12 + (m - 1) + monate;
  const zj = Math.floor(n / 12), zm = (n % 12 + 12) % 12 + 1;
  const letzter = tageImMonat(zj, zm);
  return `${zj}-${p2(zm)}-${p2(t === tageImMonat(j, m) ? letzter : Math.min(t, letzter))}`;
}

/** Tage von a bis b (b − a), negativ = b liegt vor a */
export function tageBis(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** spätester Kündigungstermin zu einem Ende: Ende minus Kündigungsfrist (Frist 0 = bis zum letzten Tag) */
export const kuendigungBis = (ende: string, fristMonate: number): string => plusMonate(ende, -Math.max(0, fristMonate));

/** verlängert sich der Vertrag von selbst? (aktiv, befristet, Verlängerung gepflegt) */
export const verlaengertSich = (v: VertragKern): boolean => v.status === 'AKTIV' && !!v.ende && v.verlaengerung_monate > 0;

export interface Laufzeit {
  /** aktuelles Ende einschließlich der bereits eingetretenen Verlängerungen; null = unbefristet */
  ende: string | null;
  /** wie oft sich der Vertrag gegenüber dem gepflegten Ende schon verlängert hat */
  verlaengerungen: number;
  /** spätester Kündigungstermin zum aktuellen Ende – nur bei automatischer Verlängerung, sonst null */
  kuendigenBis: string | null;
  /** Tage bis zum aktuellen Ende (negativ = vorbei), null = unbefristet */
  tageBisEnde: number | null;
  /** Tage bis zum spätesten Kündigungstermin, null = keiner */
  tageBisKuendigung: number | null;
  /** der Vertrag endet wirklich am aktuellen Ende (keine Verlängerung oder gekündigt) */
  endet: boolean;
  /** Ende überschritten, Status aber noch „aktiv“ bzw. „gekündigt“ – verlängern oder auf „beendet“ setzen */
  abgelaufen: boolean;
}

/** Laufzeit eines Vertrags zum Stichtag */
export function laufzeit(v: VertragKern, stichtag: string): Laufzeit {
  if (!v.ende) return { ende: null, verlaengerungen: 0, kuendigenBis: null, tageBisEnde: null, tageBisKuendigung: null, endet: false, abgelaufen: false };
  let ende = v.ende, k = 0;
  const auto = verlaengertSich(v);
  if (auto) {
    // Kündigungstermin verstrichen → die Verlängerung ist eingetreten; immer vom gepflegten Ende aus rechnen (kein Verrutschen am Monatsende)
    while (stichtag > kuendigungBis(ende, v.kuendigungsfrist_monate) && k < 1200) { k++; ende = plusMonate(v.ende, k * v.verlaengerung_monate); }
  }
  const kuendigenBis = auto ? kuendigungBis(ende, v.kuendigungsfrist_monate) : null;
  return {
    ende, verlaengerungen: k, kuendigenBis,
    tageBisEnde: tageBis(stichtag, ende),
    tageBisKuendigung: kuendigenBis ? tageBis(stichtag, kuendigenBis) : null,
    endet: !auto,
    abgelaufen: !auto && v.status !== 'BEENDET' && ende < stichtag,
  };
}

/** läuft der Vertrag am Stichtag? (begonnen, nicht beendet, Ende nicht überschritten) */
export function laeuft(v: VertragKern, stichtag: string): boolean {
  if (v.status === 'BEENDET' || v.beginn > stichtag) return false;
  const e = laufzeit(v, stichtag).ende;
  return !e || e >= stichtag;
}

/** Der Vertrag endet ohne Verlängerung in den nächsten n Tagen (Stichtag eingeschlossen) – Zeit, über die Verlängerung zu sprechen. */
export function laeuftAus(v: VertragKern, stichtag: string, tage = TAGE_AUSLAUF): boolean {
  if (v.status === 'BEENDET') return false;
  const l = laufzeit(v, stichtag);
  return l.endet && l.tageBisEnde != null && l.tageBisEnde >= 0 && l.tageBisEnde <= tage;
}

/** Der späteste Kündigungstermin liegt in den nächsten n Tagen – danach verlängert sich der Vertrag von selbst. */
export function kuendigungNaht(v: VertragKern, stichtag: string, tage = TAGE_FRIST): boolean {
  if (!verlaengertSich(v) || v.beginn > stichtag) return false;
  const t = laufzeit(v, stichtag).tageBisKuendigung;
  return t != null && t >= 0 && t <= tage;
}

/**
 * Ende, mit dem geplant wird: Ein aktiver Vertrag mit automatischer Verlängerung läuft weiter, bis er gekündigt ist –
 * für die Jahressummen zählt er deshalb wie ein unbefristeter.
 */
export const planEnde = (v: VertragKern): string | null => (verlaengertSich(v) ? null : v.ende);

/** vertragsgemäßer Betrag eines Abrechnungsjahres vor der Prüfung der Laufzeit: Betrag je Jahr (VARIABEL) oder Betrag des Vertrags */
export function betragImJahr(v: VertragKern, jahr: number): number {
  if (v.abrechnungsart === 'VARIABEL') {
    const b = v.jahresbetraege?.[jahr];
    if (b != null && Number.isFinite(b)) return b;
  }
  return v.betrag;
}

/** erster Tag, ab dem die Abrechnung des Jahres fällig ist */
export function faelligAb(v: VertragKern, jahr: number): string {
  const ab = monatsErster(jahr, v.abrechnungsmonat);
  if (v.abrechnungsart !== 'EINMALIG') return ab;
  const beginn = monatsErster(Number(v.beginn.slice(0, 4)), Number(v.beginn.slice(5, 7)));
  return beginn > ab ? beginn : ab;
}

/**
 * Wird der Vertrag in diesem Jahr abgerechnet? Er braucht einen Betrag; jährlich: Er muss im Abrechnungsmonat laufen
 * (auch nur einen Tag); einmalig: nur im Jahr des Beginns.
 */
export function abrechnungImJahr(v: VertragKern, jahr: number): boolean {
  if (!(betragImJahr(v, jahr) > 0)) return false;
  if (v.abrechnungsart === 'EINMALIG') return jahr === Number(v.beginn.slice(0, 4));
  const e = planEnde(v);
  return v.beginn <= monatsLetzter(jahr, v.abrechnungsmonat) && (!e || e >= monatsErster(jahr, v.abrechnungsmonat));
}

/** vertragsgemäße Einnahme des Jahres (Soll) */
export const jahresbetrag = (v: VertragKern, jahr: number): number => (abrechnungImJahr(v, jahr) ? betragImJahr(v, jahr) : 0);

export type AbrechnungStand = 'KEINE' | 'OFFEN' | 'FAELLIG' | 'ABGERECHNET' | 'BEZAHLT';
export const ABRECHNUNG_TEXT: Record<AbrechnungStand, string> = { KEINE: '', OFFEN: 'noch nicht fällig', FAELLIG: 'fällig', ABGERECHNET: 'abgerechnet', BEZAHLT: 'bezahlt' };

/**
 * Stand der Abrechnung eines Jahres: Was von Hand vermerkt ist, geht vor (bezahlt vor abgerechnet). Ohne Vermerk ist die
 * Abrechnung fällig, sobald der Abrechnungsmonat begonnen hat – und bleibt es, bis sie vermerkt ist (auch in den Folgemonaten).
 */
export function abrechnungStand(v: VertragKern, jahr: number, stichtag: string, merk?: Merk | null): AbrechnungStand {
  if (merk?.bezahlt_am) return 'BEZAHLT';
  if (merk?.abgerechnet_am) return 'ABGERECHNET';
  if (!abrechnungImJahr(v, jahr)) return 'KEINE';
  return stichtag >= faelligAb(v, jahr) ? 'FAELLIG' : 'OFFEN';
}

/** Filter „Abrechnung in diesem Monat fällig“: Abrechnungsmonat ist der Monat des Stichtags und für dieses Jahr ist noch nichts vermerkt */
export function abrechnungDiesenMonat(v: VertragKern, stichtag: string, merk?: Merk | null): boolean {
  return stichtag.slice(0, 7) === faelligAb(v, Number(stichtag.slice(0, 4))).slice(0, 7) && abrechnungStand(v, Number(stichtag.slice(0, 4)), stichtag, merk) === 'FAELLIG';
}

/** Eingaben eines Vertrags prüfen – Text des Fehlers oder null */
export function vertragFehler(v: VertragKern): string | null {
  if (!istDatum(v.beginn)) return 'Bitte den Beginn angeben.';
  if (v.ende != null && !istDatum(v.ende)) return 'Das Ende ist kein gültiges Datum.';
  if (v.ende && v.ende < v.beginn) return 'Das Ende liegt vor dem Beginn.';
  if (v.status !== 'AKTIV' && !v.ende) return `Ein Vertrag mit Status „${STATUS_TEXT[v.status]}“ braucht ein Ende.`;
  if (v.verlaengerung_monate > 0 && !v.ende) return 'Automatische Verlängerung gibt es nur bei einem befristeten Vertrag – bitte ein Ende angeben oder die Verlängerung auf 0 setzen.';
  if (v.abrechnungsart === 'EINMALIG') {
    if (!v.ende) return 'Einmalige Abrechnung (Gesamtbetrag) gibt es nur bei einem befristeten Vertrag – bitte ein Ende angeben.';
    if (v.verlaengerung_monate > 0) return 'Bei einmaliger Abrechnung bitte keine automatische Verlängerung – für die Zeit danach einen neuen Vertrag anlegen.';
  }
  return null;
}
