import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { heute } from './datum';
import { nachgeladen } from './nachladen';
import { ersterBesuchHinweis, hatInhalt, istDokument, neuigkeitenBilden, ungelesen, videoSichtbar, videosZurSeite, type AppEintrag, type HilfeDaten, type HilfeVideo, type Neuigkeit } from './hilfe';
import { kapitelZurSeite, sichtbaresHandbuch, type HandbuchInhalt, type KapitelKopf } from './handbuch';
import type { Version, VersionenDaten } from './versionen';

/**
 * Hilfe und Neuigkeiten für die ganze Oberfläche (Regeln in hilfe.ts): Um die Shell steht bereit, was der angemeldete Benutzer
 * sehen darf – der Knopf „Hilfe“ im Seitenkopf (components/AppPage.tsx), die Glocke „Was ist neu“ und die App „Hilfe und Videos“
 * lesen von hier. Die Versionsliste wird erst nach dem Start nachgeladen, damit sie das Startpaket nicht vergrößert.
 */
export interface Hilfe {
  /** Apps im Menü des Benutzers */
  apps: AppEintrag[];
  /** Erklärvideos und Anleitungen, die der Benutzer sehen darf (ohne Vereinsdokumente) */
  videos: HilfeVideo[];
  /** Vereinsdokumente, die der Benutzer sehen darf (eigener Bereich in „Hilfe und Videos“) */
  dokumente: HilfeVideo[];
  neuigkeiten: Neuigkeit[];
  neu: Neuigkeit[];
  /** alle Versionen (für die Pflege der automatischen Neuigkeiten) und gespeicherte Einträge */
  versionen: Version[];
  daten: HilfeDaten | null;
  videosZurSeite: (seite: string) => HilfeVideo[];
  /** Anwenderhandbuch: die Kapitel, die der Benutzer sehen darf (handbuch.ts); null, solange nicht geladen oder ohne Kapitel */
  handbuch: HandbuchInhalt | null;
  /** Kapitel des Handbuchs zur App dieser Seite (Knopf „Hilfe“) */
  kapitelZurSeite: (seite: string) => KapitelKopf | null;
  /** Hinweis beim ersten Öffnen der App dieser Seite (null = keiner) */
  hinweis: (seite: string) => { app: string; videos: HilfeVideo[] } | null;
  appText: (pfad: string) => string;
  gelesen: (schluessel: string[]) => void;
  neuLaden: () => Promise<void>;
}

/** Hintergrund: ohne Versionsliste fehlen nur die automatischen Neuigkeiten – keine Meldung */
async function versionenLaden(): Promise<Version[]> {
  try { return ((await nachgeladen(() => import('./versionen.json'))).default as unknown as VersionenDaten).versionen; } catch { return []; }
}
/** Hintergrund: Gelingt das Merken nicht, erscheint die Neuigkeit beim nächsten Mal wieder – keine Meldung */
async function gelesenMelden(schluessel: string[]) {
  try { await api.post('/api/hilfe/neuigkeiten/gelesen', { schluessel }); } catch { /* s. o. */ }
}

/** Hintergrund: ohne Inhaltsverzeichnis fehlen nur Handbuch und Kapitel am Knopf „Hilfe“ – keine Meldung */
async function buchLaden(): Promise<HandbuchInhalt | null> {
  try { return await api.get<HandbuchInhalt>('/api/hilfe/handbuch'); } catch { return null; }
}

const HilfeContext = createContext<Hilfe | null>(null);
/** null außerhalb der angemeldeten Oberfläche (öffentliche Seiten) */
export const useHilfe = () => useContext(HilfeContext);

/** um die Shell (shell/Shell.tsx, ShellMitHilfe): apps = Apps des Menüs – Rechte und Funktionsschalter (shell/nav.ts) */
export function HilfeProvider({ apps, children }: { apps: AppEintrag[]; children: ReactNode }) {
  const [daten, setDaten] = useState<HilfeDaten | null>(null);
  const [versionen, setVersionen] = useState<Version[]>([]);
  const [buch, setBuch] = useState<HandbuchInhalt | null>(null);
  const neuLaden = useCallback(async () => {
    try { setDaten(await api.get<HilfeDaten>('/api/hilfe')); } catch { /* ohne Hilfe bleibt das Portal bedienbar – Knopf und Glocke fehlen dann */ }
  }, []);
  useEffect(() => {
    void neuLaden();
    // Inhaltsverzeichnis des Anwenderhandbuchs (ohne Texte)
    void buchLaden().then(setBuch);
    // Versionsliste erst nach dem Start holen (eigene Datei, nur für „Was ist neu“)
    const t = window.setTimeout(() => {
      void versionenLaden().then(setVersionen);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [neuLaden]);

  const wert = useMemo<Hilfe>(() => {
    const pfade = apps.map((a) => a.pfad);
    const sichtbar = (daten?.videos ?? []).filter((v) => !v.ausgeblendet && hatInhalt(v) && videoSichtbar(v, pfade));
    const videos = sichtbar.filter((v) => !istDokument(v));
    const dokumente = sichtbar.filter(istDokument);
    const neuigkeiten = daten ? neuigkeitenBilden(versionen, daten.neuigkeiten, pfade, false, daten.persoenlich) : [];
    const handbuch = buch ? sichtbaresHandbuch(buch, pfade) : null;
    return {
      apps, videos, dokumente, neuigkeiten, versionen, daten,
      handbuch: handbuch?.kapitel.length ? handbuch : null,
      kapitelZurSeite: (seite) => (handbuch ? kapitelZurSeite(handbuch.kapitel, pfade, seite) : null),
      neu: daten ? ungelesen(neuigkeiten, daten.gelesen, heute()) : [],
      videosZurSeite: (seite) => videosZurSeite(videos, pfade, seite),
      hinweis: (seite) => (daten ? ersterBesuchHinweis(videos, pfade, seite, daten.gelesen) : null),
      appText: (pfad) => apps.find((a) => a.pfad === pfad)?.text ?? pfad,
      gelesen: (schluessel) => {
        const offen = schluessel.filter((s) => !daten?.gelesen.includes(s));
        if (!offen.length) return;
        setDaten((d) => (d ? { ...d, gelesen: [...d.gelesen, ...offen] } : d));
        void gelesenMelden(offen);
      },
      neuLaden,
    };
  }, [apps, daten, versionen, buch, neuLaden]);
  return <HilfeContext.Provider value={wert}>{children}</HilfeContext.Provider>;
}
