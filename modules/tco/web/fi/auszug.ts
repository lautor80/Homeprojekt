import { useEffect, useRef } from 'react';
import { istFoto } from '@core/scan-fotos';

/**
 * Kontoauszüge: Wo immer in den FI-Belegen Dateien hineingezogen werden, führt ein erkannter Kontoauszug in denselben Dialog
 * (FiAuszuege.tsx). Er hängt einmal an der Seite; die Ablageziele rufen ihn über dieses kleine Ereignis.
 */
export interface AuszugPosten { text: string; anzahl: number | null; betrag: number }
export interface BuchungAuszug { id: number; konto: string; nummer: number | null; jahr: number | null; blatt: number; /** Seite im PDF */ seite: number; doc_id: number | null; datum: string; anlage: number | null; posten: AuszugPosten[] | null }

type Oeffnen = (files: File[] | null) => void;
const oeffner = new Set<Oeffnen>();
const fertig = new Set<() => void>();
const bucher = new Set<(konto: string) => void>();

export const istPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
/** PDF der Bank oder Foto des Auszugs */
export const istAuszugDatei = (f: File) => istPdf(f) || istFoto(f);
/** Dialog öffnen: mit Dateien zum Prüfen, ohne (null) die Übersicht */
export const auszuegeOeffnen: Oeffnen = (files) => oeffner.forEach((o) => o(files));
export const auszuegeGespeichert = () => fertig.forEach((f) => f());

function useHoerer<T>(menge: Set<T>, f: T) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    const h = ((...a: unknown[]) => (ref.current as (...x: unknown[]) => void)(...a)) as T;
    menge.add(h);
    return () => { menge.delete(h); };
  }, [menge]);
}
export const useAuszuegeOeffnen = (f: Oeffnen) => useHoerer(oeffner, f);
/** nach dem Ablegen von Auszügen neu laden */
export const useAuszuegeGespeichert = (f: () => void) => useHoerer(fertig, f);

export const auszugNr = (a: { nummer: number | null; jahr: number | null }) => `${a.nummer ?? '?'}/${a.jahr ?? '?'}`;
/** offene Zeilen der Auszüge eines Kontos in „Bankumsätze buchen“ zeigen */
export const auszugBuchen = (konto: string) => bucher.forEach((f) => f(konto));
export const useAuszugBuchen = (f: (konto: string) => void) => useHoerer(bucher, f);
/** gewünschtes Konto; `n` zählt hoch, damit derselbe Wunsch noch einmal wirkt */
export interface AuszugWunsch { konto: string; n: number }

/** PDF im neuen Tab, gleich auf der richtigen Seite */
export const auszugPdf = (basis: string, dok: number, seite = 1) => `${basis}/belege/${dok}/pdf#page=${seite}`;
