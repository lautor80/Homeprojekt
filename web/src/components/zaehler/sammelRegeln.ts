import { fotoAuswerten, istEinspeisung, type BildZeile, type FotoWerte } from '../../../../server/src/zaehlerfoto';
import type { Pruefung } from '../../../../server/src/zaehlerstand';

/**
 * Zählerfotos sammeln (25.12.2026) – Regeln ohne Oberfläche: Welcher Zähler, welcher Stand, darf die Zeile gesichert werden?
 * Oberfläche: FotoSammlung.tsx. Getestet in server/test/zaehlerfoto_sammlung.test.ts.
 */
export interface SammelZaehler {
  id: number; titel: string; ort: string | null; geraetNr: string | null; einheit: string; aktiv: boolean;
  /** Einheit des Verbrauchs, wenn sie vom Zählwerk abweicht (Gas: m³ abgelesen, kWh verbraucht) */
  verbrauchseinheit?: string | null;
  /** Haus bzw. Gruppe in der Auswahl; leer, wenn es nur eine gibt */
  gruppe: string | null;
  /** nach Datum aufsteigend */
  staende: { datum: string; stand: number }[];
}

export interface FotoZeile {
  id: number; name: string; data: string;
  /** wartet → liest → gelesen (`text` gesetzt oder `lesefehler`) */
  phase: 'wartet' | 'liest' | 'gelesen';
  text: BildZeile[] | null; lesefehler: string | null;
  /** Vorschlag aus dem Foto schon eingetragen? */
  uebernommen: boolean;
  zaehlerId: number; datum: string; datumAusFoto: boolean;
  /** Eingabefeld; `selbst` = von Hand geändert, dann überschreibt das Foto nichts mehr */
  stand: string; selbst: boolean;
  /** „Stimmt so“ bei Zeilen, die geprüft werden sollen */
  geprueft: boolean;
  nummerMerken: boolean;
  pruefung: Pruefung | null;
  /** Antwort des Servers beim Sichern */
  meldung: string | null;
}

/** Zähler mit dem Stand, der am Tag des Fotos der letzte war – ein älteres Foto passt nicht zum heutigen Stand */
export const zumDatum = (zaehler: SammelZaehler[], datum: string) =>
  zaehler.map((z) => ({ id: z.id, titel: z.titel, geraetNr: z.geraetNr, letzte: z.staende.findLast((s) => s.datum < datum) ?? null }));

/** Nummer und Stand aus dem Foto; ein von Hand gewählter Zähler gibt den Vergleichsstand vor, auch wenn das Foto einen anderen zeigt */
export function lesung(zeile: FotoZeile, zaehler: SammelZaehler[]): FotoWerte | null {
  if (!zeile.text) return null;
  const alle = zumDatum(zaehler, zeile.datum);
  const w = fotoAuswerten(zeile.text, alle, zeile.zaehlerId || null);
  if (!zeile.zaehlerId || !w.zaehlerId || w.zaehlerId === zeile.zaehlerId) return w;
  const s = fotoAuswerten(zeile.text, alle.filter((z) => z.id === zeile.zaehlerId), zeile.zaehlerId);
  return { ...w, stand: s.stand, standSicher: false };
}

/** Anzeige steht auf Einspeisung, der gewählte Zähler zählt aber den Bezug */
const falschesRegister = (w: FotoWerte | null, z: SammelZaehler | undefined) => !!w?.einspeisung && !istEinspeisung(z?.titel);

/** Zähler (falls noch keiner gewählt ist) und Stand aus dem Foto eintragen – nach dem Lesen und wenn Zähler oder Datum wechseln */
export function uebernehmen(zeile: FotoZeile, zaehler: SammelZaehler[]): FotoZeile {
  const zaehlerId = zeile.zaehlerId || (lesung(zeile, zaehler)?.zaehlerId ?? 0);
  const neu = { ...zeile, zaehlerId, uebernommen: true, geprueft: false, pruefung: null, meldung: null };
  if (zeile.selbst) return neu;
  const w = lesung(neu, zaehler);
  const stand = falschesRegister(w, zaehler.find((z) => z.id === zaehlerId)) ? null : w?.stand ?? null;
  return { ...neu, stand: stand === null ? '' : String(stand).replace('.', ',') };
}

/** Zähler von Hand gewählt: gilt auch für andere noch nicht zugeordnete Fotos mit derselben Nummer und demselben Register */
export function zaehlerWaehlen(zeilen: FotoZeile[], id: number, zaehlerId: number, zaehler: SammelZaehler[]): FotoZeile[] {
  const von = zeilen.find((z) => z.id === id);
  const w = von && lesung(von, zaehler);
  return zeilen.map((z) => {
    if (z.id === id) return uebernehmen({ ...z, zaehlerId }, zaehler);
    if (!zaehlerId || !w?.nummer || z.zaehlerId || !z.uebernommen) return z;
    const g = lesung(z, zaehler);
    return g?.nummer === w.nummer && g.einspeisung === w.einspeisung ? uebernehmen({ ...z, zaehlerId }, zaehler) : z;
  });
}

export interface Urteil {
  /** offen = Angabe fehlt, fehler = so nicht speicherbar, pruefen = erst nach „Stimmt so“, bereit = kann gesichert werden */
  art: 'liest' | 'offen' | 'fehler' | 'pruefen' | 'bereit';
  hinweise: string[];
  /** gelesene Nummer, die der gewählte Zähler noch nicht hat */
  neueNummer: string | null;
}

/** `wert` = Eingabefeld als Zahl (null = leer oder ungültig) */
export function beurteilen(zeile: FotoZeile, wert: number | null, zaehler: SammelZaehler[], zeilen: FotoZeile[]): Urteil {
  if (zeile.phase !== 'gelesen' || !zeile.uebernommen) return { art: 'liest', hinweise: [], neueNummer: null };
  const z = zaehler.find((x) => x.id === zeile.zaehlerId);
  const w = lesung(zeile, zaehler);
  const neueNummer = z && !z.geraetNr && w?.nummer && !w.zaehlerId ? w.nummer : null;
  const urteil = (art: Urteil['art'], ...hinweise: string[]): Urteil => ({ art, hinweise, neueNummer });
  const offen: string[] = [];
  if (zeile.lesefehler) offen.push(zeile.lesefehler);
  if (!z) offen.push(w?.nummer ? `Zählernummer ${w.nummer} gelesen, sie passt zu keinem Zähler eindeutig. Bitte wähle den Zähler aus.` : 'Keine Zählernummer erkannt. Bitte wähle den Zähler aus.');
  if (wert === null) {
    offen.push(zeile.stand.trim() ? 'Bitte gib den Stand mit Ziffern und höchstens einem Komma ein.'
      : falschesRegister(w, z) ? 'Die Anzeige zeigt die Einspeisung (Kennzahl 2.8.0), nicht den Bezug. Bitte fotografiere sie, wenn links 1.8.0 steht.'
        : 'Den Stand konnte das Portal nicht lesen. Bitte tippe ihn ein.');
  }
  if (!z || wert === null) return urteil('offen', ...offen);
  if (!zeile.datum) return urteil('offen', 'Bitte gib das Datum an.');
  if (zeilen.some((q) => q.id < zeile.id && q.zaehlerId === zeile.zaehlerId && q.datum === zeile.datum)) return urteil('fehler', 'Für diesen Zähler und Tag steht schon ein Foto in der Liste. Ändere das Datum oder entferne eins davon.');
  if (zeile.pruefung?.fehler) return urteil('fehler', zeile.pruefung.fehler);
  if (zeile.meldung) return urteil('fehler', zeile.meldung);
  const pruefen: string[] = [];
  if (w?.zaehlerId && w.zaehlerId !== z.id) pruefen.push(`Auf dem Foto steht die Zählernummer ${w.nummer}. Sie gehört zu „${zaehler.find((x) => x.id === w.zaehlerId)?.titel}“.`);
  else if (w?.nummer && !w.zaehlerId && z.geraetNr) pruefen.push(`Auf dem Foto steht die Zählernummer ${w.nummer}, hinterlegt ist ${z.geraetNr}.`);
  if (w && !zeile.selbst && !w.standSicher) pruefen.push('Der Stand ist unsicher gelesen. Bitte vergleiche jede Ziffer.');
  if (zeile.pruefung?.warnung) pruefen.push(zeile.pruefung.warnung);
  if (pruefen.length && !zeile.geprueft) return urteil('pruefen', ...pruefen);
  return urteil(zeile.pruefung ? 'bereit' : 'liest', ...pruefen);
}
