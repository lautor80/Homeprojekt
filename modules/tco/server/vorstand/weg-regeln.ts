/**
 * Weg-Leiste (Zusammenspiel, Punkt 7): der Weg eines Vorhabens in festen Stationen – Thema → Sitzung bzw. Umlauf → Beschluss
 * → Projekt → Aufgaben → Abschluss. Dieselbe Leiste steht oben im Thema und im Projekt; jede Station nennt ihren Stand und
 * springt an die Stelle. Reine Regeln ohne Datenbank (auch von der Oberfläche benutzt).
 */
export type WegStand = 'FERTIG' | 'AKTIV' | 'OFFEN';
export interface WegStation {
  art: 'THEMA' | 'SITZUNG' | 'UMLAUF' | 'BESCHLUSS' | 'PROJEKT' | 'AUFGABEN' | 'ABSCHLUSS';
  titel: string; text: string; stand: WegStand;
  /** Absprung: Thema, Sitzung, Projekt (jeweils id) oder die Aufgaben (ohne id = an Ort und Stelle) */
  ziel?: { art: 'thema' | 'sitzung' | 'projekt'; id: number } | null;
}

export interface WegEingabe {
  thema: { id: number; eingereicht: string; abgeschlossen: string | null } | null;
  /** letzte bzw. geplante Sitzung des Themas; besprochen = Punkt erledigt */
  sitzung: { id: number; nr: string; top_nr?: number | null; besprochen: boolean } | null;
  /** Umlaufbeschluss des Themas */
  umlauf: { status: string; nr: string | null; frist: string } | null;
  beschluss: { nr: string | null; ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null } | null;
  projekt: { id: number; nr: string | null; bezeichnung: string; status: string; status_text: string } | null;
  aufgaben: { gesamt: number; erledigt: number };
}

const tag = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const PROJEKT_FERTIG = ['GENEHMIGT', 'UMSETZUNG', 'ABGESCHLOSSEN'];
/** kurze Statuswörter für die schmale Station (der lange Text steht im Projekt) */
const PROJEKT_KURZ: Record<string, string> = { IDEE: 'Idee', BEANTRAGT: 'beantragt', GENEHMIGT: 'genehmigt', ABGELEHNT: 'abgelehnt', ZURUECKGESTELLT: 'zurückgestellt', UMSETZUNG: 'in Umsetzung', ABGESCHLOSSEN: 'abgeschlossen' };

export function wegBauen(e: WegEingabe): WegStation[] {
  const s: WegStation[] = [];
  s.push(e.thema
    ? { art: 'THEMA', titel: 'Thema', text: `eingereicht ${tag(e.thema.eingereicht)}`, stand: 'FERTIG', ziel: { art: 'thema', id: e.thema.id } }
    : { art: 'THEMA', titel: 'Thema', text: 'noch nicht im Vorstand', stand: 'OFFEN' });
  // Umlauf statt Sitzung, wenn das Thema (noch) in keiner Sitzung war und ein Umlauf läuft oder angenommen ist
  const umlauf = e.umlauf && !e.sitzung?.besprochen && (e.umlauf.status === 'OFFEN' || e.umlauf.status === 'ANGENOMMEN') ? e.umlauf : null;
  // mit Beschluss gilt die Sitzung als besprochen, auch wenn der Punkt noch nicht abgehakt ist
  const sitzung = e.sitzung && { ...e.sitzung, besprochen: e.sitzung.besprochen || !!e.beschluss };
  if (umlauf) {
    s.push({ art: 'UMLAUF', titel: 'Umlauf', text: umlauf.status === 'OFFEN' ? `läuft bis ${tag(umlauf.frist)}` : 'abgestimmt', stand: umlauf.status === 'OFFEN' ? 'AKTIV' : 'FERTIG',
      ziel: e.thema ? { art: 'thema', id: e.thema.id } : null });
  } else {
    s.push(sitzung
      ? { art: 'SITZUNG', titel: 'Sitzung', text: `${sitzung.nr}${sitzung.top_nr ? ` · TOP ${sitzung.top_nr}` : ''}${sitzung.besprochen ? '' : ' · eingeplant'}`,
          stand: sitzung.besprochen ? 'FERTIG' : 'AKTIV', ziel: { art: 'sitzung', id: sitzung.id } }
      : { art: 'SITZUNG', titel: 'Sitzung', text: e.thema ? 'noch nicht eingeplant' : 'offen', stand: 'OFFEN' });
  }
  s.push(e.beschluss
    ? { art: 'BESCHLUSS', titel: 'Beschluss', text: [e.beschluss.nr, e.beschluss.ergebnis === 'ANGENOMMEN' ? 'angenommen' : e.beschluss.ergebnis === 'ABGELEHNT' ? 'abgelehnt' : null].filter(Boolean).join(' · ') || 'gefasst',
        stand: 'FERTIG', ziel: sitzung && !umlauf ? { art: 'sitzung', id: sitzung.id } : e.thema ? { art: 'thema', id: e.thema.id } : null }
    : { art: 'BESCHLUSS', titel: 'Beschluss', text: 'offen', stand: 'OFFEN' });
  if (e.projekt) {
    s.push({ art: 'PROJEKT', titel: 'Projekt', text: `${e.projekt.nr ?? e.projekt.bezeichnung} · ${PROJEKT_KURZ[e.projekt.status] ?? e.projekt.status_text}`,
      stand: PROJEKT_FERTIG.includes(e.projekt.status) ? 'FERTIG' : e.projekt.status === 'BEANTRAGT' ? 'AKTIV' : 'OFFEN', ziel: { art: 'projekt', id: e.projekt.id } });
  }
  const a = e.aufgaben;
  s.push({ art: 'AUFGABEN', titel: 'Aufgaben', text: a.gesamt ? `${a.erledigt} von ${a.gesamt} erledigt` : 'noch keine',
    stand: !a.gesamt ? 'OFFEN' : a.erledigt >= a.gesamt ? 'FERTIG' : 'AKTIV' });
  const zu = e.projekt ? e.projekt.status === 'ABGESCHLOSSEN' : !!e.thema?.abgeschlossen;
  s.push({ art: 'ABSCHLUSS', titel: 'Abschluss', text: zu ? (e.projekt ? 'Projekt abgeschlossen' : `abgeschlossen ${tag(e.thema!.abgeschlossen!)}`) : 'offen', stand: zu ? 'FERTIG' : 'OFFEN' });
  // genau eine Station ist „dran“: die erste, die nicht fertig ist – spätere laufende zeigen ihren Text, aber ohne Hervorhebung
  const erste = s.findIndex((x) => x.stand !== 'FERTIG');
  return s.map((x, i) => (x.stand === 'FERTIG' ? x : { ...x, stand: i === erste && (x.stand === 'AKTIV' || i > 0) ? 'AKTIV' : 'OFFEN' }));
}
