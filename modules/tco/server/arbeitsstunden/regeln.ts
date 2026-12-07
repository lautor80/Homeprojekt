/**
 * Pflicht-Arbeitsstunden – Rechenregeln ohne Datenbank (reine Funktionen, Test: server/test/tco_arbeitsstunden_regeln.test.ts).
 *
 *  - Alter: das Alter, das im Abrechnungsjahr erreicht wird (Jahr − Geburtsjahr). Pflichtig ist, wer damit in den
 *    Altersgrenzen liegt (beide Grenzen eingeschlossen). Ohne Geburtsdatum gilt die Pflicht – die Zeile ist markiert.
 *  - Anteiliges Soll bei Eintritt/Austritt im Jahr: monatsgenau, Eintritts- und Austrittsmonat zählen mit;
 *    Soll = Jahres-Soll × Monate / 12, auf halbe Stunden gerundet.
 *  - Befreiung: Soll 0 für das ganze Jahr. Geleistete Stunden bleiben sichtbar.
 *  - Ist: bestätigte eigene Stunden, dazu – wenn eingeschaltet – bestätigte Projektstunden (getrennt ausgewiesen).
 *  - Fehlstunden = max(0, Soll − Ist); Betrag = Fehlstunden × Betrag je Stunde. Die Übersicht ist eine Auswertung.
 *  - Einzug (einzugPlanen): Der Betrag wird erst zur Forderung, wenn er für das Jahr „gestellt“ wird – je Person und Jahr
 *    höchstens einmal. Wer noch unentschiedene Meldungen hat, wird nicht gestellt (erst bestätigen oder ablehnen).
 */

export interface Einstellung {
  /** Soll-Stunden je Mitglied für ein volles Jahr; 0 = keine Pflicht */
  soll: number;
  /** Betrag je nicht geleisteter Stunde */
  betrag: number;
  alter_von: number;
  alter_bis: number;
  /** bestätigte Projektstunden anrechnen */
  projektzeiten: boolean;
}
export const VORGABE: Einstellung = { soll: 0, betrag: 0, alter_von: 18, alter_bis: 65, projektzeiten: true };

export type Pflicht = 'PFLICHT' | 'BEFREIT' | 'ALTER' | 'KEINE' | 'KEIN_MITGLIED';
export const PFLICHT_TEXT: Record<Pflicht, string> = {
  PFLICHT: 'pflichtig', BEFREIT: 'befreit', ALTER: 'außerhalb der Altersgrenzen', KEINE: 'keine Pflicht in diesem Jahr', KEIN_MITGLIED: 'im Jahr kein Mitglied',
};

export interface Person { geburtsdatum: string | null; eintritt: string | null; austritt: string | null; befreit: boolean }
export interface Ist { eigen: number; projekt: number; gemeldet: number }
export interface Stand {
  pflicht: Pflicht;
  /** Alter, das im Jahr erreicht wird; null = Geburtsdatum fehlt */
  alter: number | null;
  /** Monate der Mitgliedschaft im Jahr (0–12) */
  monate: number;
  soll: number;
  /** bestätigte eigene Stunden */
  eigen: number;
  /** angerechnete Projektstunden (0, wenn die Anrechnung abgeschaltet ist) */
  projekt: number;
  ist: number;
  /** gemeldet, noch nicht entschieden – zählt nicht */
  gemeldet: number;
  fehl: number;
  betrag: number;
}

/** auf zwei Stellen runden, ohne Gleitkomma-Reste (0,1 + 0,2) */
export const cent = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;
/** auf halbe Stunden runden (kaufmännisch) */
export const halbeStunden = (v: number) => Math.round(Number((v * 2).toPrecision(12))) / 2;

/** Alter, das im Jahr erreicht wird */
export function alterImJahr(geburtsdatum: string | null | undefined, jahr: number): number | null {
  const g = /^(\d{4})-\d{2}-\d{2}/.exec(geburtsdatum ?? '');
  return g ? jahr - Number(g[1]) : null;
}

/** Monate der Mitgliedschaft im Jahr – Eintritts- und Austrittsmonat zählen mit; ohne Eintritt 0 */
export function monateImJahr(eintritt: string | null | undefined, austritt: string | null | undefined, jahr: number): number {
  const e = /^(\d{4})-(\d{2})/.exec(eintritt ?? '');
  if (!e) return 0;
  const a = /^(\d{4})-(\d{2})/.exec(austritt ?? '');
  const von = Number(e[1]) < jahr ? 1 : Number(e[1]) > jahr ? 13 : Number(e[2]);
  const bis = !a || Number(a[1]) > jahr ? 12 : Number(a[1]) < jahr ? 0 : Number(a[2]);
  return Math.max(0, bis - von + 1);
}

/** Pflicht und Soll einer Person im Jahr */
export function sollErmitteln(e: Einstellung, p: Person, jahr: number): Pick<Stand, 'pflicht' | 'alter' | 'monate' | 'soll'> {
  const alter = alterImJahr(p.geburtsdatum, jahr);
  const monate = monateImJahr(p.eintritt, p.austritt, jahr);
  const ohne = (pflicht: Pflicht) => ({ pflicht, alter, monate, soll: 0 });
  if (monate === 0) return ohne('KEIN_MITGLIED');
  if (!(e.soll > 0)) return ohne('KEINE');
  if (alter !== null && (alter < e.alter_von || alter > e.alter_bis)) return ohne('ALTER');
  if (p.befreit) return ohne('BEFREIT');
  return { pflicht: 'PFLICHT', alter, monate, soll: halbeStunden((e.soll * monate) / 12) };
}

/** Stand einer Person: Soll, Ist (eigen + angerechnete Projektstunden), Fehlstunden und Betrag */
export function standErmitteln(e: Einstellung, p: Person, jahr: number, i: Ist): Stand {
  const s = sollErmitteln(e, p, jahr);
  const eigen = cent(i.eigen), projekt = e.projektzeiten ? cent(i.projekt) : 0;
  const ist = cent(eigen + projekt);
  const fehl = cent(Math.max(0, s.soll - ist));
  return { ...s, eigen, projekt, ist, gemeldet: cent(i.gemeldet), fehl, betrag: cent(fehl * e.betrag) };
}

export interface Summen { personen: number; pflichtig: number; befreit: number; erfuellt: number; soll: number; eigen: number; projekt: number; ist: number; gemeldet: number; fehl: number; betrag: number }

/** Summen der Jahresübersicht; „erfüllt“ = pflichtig ohne Fehlstunden */
export function summenBilden(zeilen: Stand[]): Summen {
  const s: Summen = { personen: zeilen.length, pflichtig: 0, befreit: 0, erfuellt: 0, soll: 0, eigen: 0, projekt: 0, ist: 0, gemeldet: 0, fehl: 0, betrag: 0 };
  for (const z of zeilen) {
    if (z.pflicht === 'PFLICHT') { s.pflichtig++; if (z.fehl === 0) s.erfuellt++; }
    if (z.pflicht === 'BEFREIT') s.befreit++;
    for (const k of ['soll', 'eigen', 'projekt', 'ist', 'gemeldet', 'fehl', 'betrag'] as const) s[k] = cent(s[k] + z[k]);
  }
  return s;
}

/** Prüfung einer Stundenzeile; null = in Ordnung */
export function eingabeFehler(datum: string, stunden: number, heute: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || Number.isNaN(Date.parse(`${datum}T12:00:00Z`))) return 'Bitte ein Datum angeben.';
  if (datum > heute) return 'Stunden lassen sich erst erfassen, wenn sie geleistet sind – das Datum liegt in der Zukunft.';
  if (!(stunden > 0) || stunden > 24) return 'Bitte Stunden zwischen 0 und 24 je Tag angeben.';
  if (cent(stunden * 4) % 1 !== 0) return 'Bitte die Stunden in Viertelstunden angeben (z. B. 1,5 oder 2,25).';
  return null;
}

/** Prüfung der Einstellungen eines Jahres; null = in Ordnung */
export function einstellungFehler(e: Einstellung): string | null {
  if (!(e.soll >= 0) || e.soll > 1000) return 'Bitte die Soll-Stunden je Jahr angeben (0 = keine Pflicht).';
  if (!(e.betrag >= 0) || e.betrag > 10000) return 'Bitte den Betrag je nicht geleisteter Stunde angeben (0 = kein Betrag).';
  if (!Number.isInteger(e.alter_von) || !Number.isInteger(e.alter_bis) || e.alter_von < 0 || e.alter_bis > 120) return 'Bitte die Altersgrenzen in ganzen Jahren angeben (0 bis 120).';
  if (e.alter_von > e.alter_bis) return 'Die untere Altersgrenze liegt über der oberen.';
  return null;
}

// ---------------------------------------------------------------- Einzug der Fehlbeträge

/** Forderung, die für das Jahr schon gestellt ist (nicht storniert) */
export interface Forderung { id: number; adrnr: string; betrag: number; status: 'OFFEN' | 'BEZAHLT'; laufid: string | null; zahlweg?: string | null }
export type EinzugStatus = 'NEU' | 'MELDUNG_OFFEN' | 'GESTELLT' | 'IM_LAUF' | 'BEZAHLT';
export const EINZUG_TEXT: Record<EinzugStatus, string> = {
  NEU: 'noch nicht gestellt', MELDUNG_OFFEN: 'Meldung noch nicht entschieden', GESTELLT: 'gestellt – wartet auf die Sollstellung',
  IM_LAUF: 'im Lastschriftlauf', BEZAHLT: 'bezahlt',
};
export interface EinzugZeile {
  adrnr: string; name: string; fehl: number;
  /** Betrag nach dem heutigen Stand der Stunden */
  betrag: number;
  status: EinzugStatus;
  forderung_id: number | null;
  /** gestellter Betrag; null = noch nichts gestellt */
  gestellt: number | null;
  laufid: string | null;
  /** der gestellte Betrag weicht vom heutigen Stand ab (Stunden nachträglich bestätigt, gelöscht oder Befreiung geändert) */
  abweichend: boolean;
}

/**
 * Plan für den Einzug eines Jahres: je Person mit Fehlbetrag oder gestellter Forderung eine Zeile.
 * NEU = stellbar; MELDUNG_OFFEN = erst die gemeldeten Stunden entscheiden; die übrigen sind schon gestellt.
 */
export function einzugPlanen(zeilen: { adrnr: string; name: string; fehl: number; betrag: number; gemeldet: number }[], forderungen: Forderung[]): EinzugZeile[] {
  const fo = new Map(forderungen.map((f) => [f.adrnr, f]));
  const out: EinzugZeile[] = [];
  const bekannt = new Set<string>();
  for (const z of zeilen) {
    bekannt.add(z.adrnr);
    const f = fo.get(z.adrnr);
    if (!f) {
      if (!(z.betrag > 0)) continue;
      out.push({ adrnr: z.adrnr, name: z.name, fehl: z.fehl, betrag: z.betrag, status: z.gemeldet > 0 ? 'MELDUNG_OFFEN' : 'NEU', forderung_id: null, gestellt: null, laufid: null, abweichend: false });
      continue;
    }
    out.push({
      adrnr: z.adrnr, name: z.name, fehl: z.fehl, betrag: z.betrag, status: f.status === 'BEZAHLT' ? 'BEZAHLT' : f.laufid ? 'IM_LAUF' : 'GESTELLT',
      forderung_id: f.id, gestellt: cent(f.betrag), laufid: f.laufid, abweichend: cent(f.betrag) !== cent(z.betrag),
    });
  }
  // Forderungen an Personen, die in der Jahresübersicht nicht mehr vorkommen (Eintrittsdatum nachträglich geändert)
  for (const f of forderungen) {
    if (bekannt.has(f.adrnr)) continue;
    out.push({ adrnr: f.adrnr, name: f.adrnr, fehl: 0, betrag: 0, status: f.status === 'BEZAHLT' ? 'BEZAHLT' : f.laufid ? 'IM_LAUF' : 'GESTELLT',
      forderung_id: f.id, gestellt: cent(f.betrag), laufid: f.laufid, abweichend: true });
  }
  return out;
}

export interface EinzugSummen { neu: number; neu_betrag: number; meldung_offen: number; gestellt: number; gestellt_betrag: number; im_lauf: number; bezahlt: number; bezahlt_betrag: number; abweichend: number }
export function einzugSummen(z: EinzugZeile[]): EinzugSummen {
  const s: EinzugSummen = { neu: 0, neu_betrag: 0, meldung_offen: 0, gestellt: 0, gestellt_betrag: 0, im_lauf: 0, bezahlt: 0, bezahlt_betrag: 0, abweichend: 0 };
  for (const x of z) {
    if (x.status === 'NEU') { s.neu++; s.neu_betrag = cent(s.neu_betrag + x.betrag); }
    else if (x.status === 'MELDUNG_OFFEN') s.meldung_offen++;
    else if (x.status === 'BEZAHLT') { s.bezahlt++; s.bezahlt_betrag = cent(s.bezahlt_betrag + (x.gestellt ?? 0)); }
    else { s.gestellt++; s.gestellt_betrag = cent(s.gestellt_betrag + (x.gestellt ?? 0)); if (x.status === 'IM_LAUF') s.im_lauf++; }
    if (x.abweichend) s.abweichend++;
  }
  return s;
}

/** Darf das Jahr gestellt werden? Ein künftiges nie, das laufende nur mit ausdrücklicher Bestätigung. null = in Ordnung */
export function einzugJahrFehler(jahr: number, aktuell: number, laufendBestaetigt: boolean): string | null {
  if (jahr > aktuell) return `Das Jahr ${jahr} hat noch nicht begonnen.`;
  if (jahr === aktuell && !laufendBestaetigt) return `Das Jahr ${jahr} läuft noch – Stunden können noch geleistet werden. Bitte ausdrücklich bestätigen, dass trotzdem gestellt werden soll.`;
  return null;
}
