import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { MessageStrip, Option, Select } from '@ui5/webcomponents-react';
import { useSearchParams } from 'react-router-dom';
import { api, apiKoepfe } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { navDatenNeu } from '@core/shell/navDaten';
import type { HausKurz } from './bereiche';
import { M } from './util';

export type { HausKurz } from './bereiche';

/**
 * Gewähltes Haus: In der Hausseite (/miete/h/<Haus>/…, HausSeite.tsx) steht es in der Adresse. Die einzelnen Seiten daneben
 * (Mieter, Handy-Erfassung am Zähler, „Alle Häuser“) wählen es selbst; die Wahl gilt je Browser-Tab (sessionStorage) und ist die
 * Vorgabe für neue Tabs (localStorage). Jede Anfrage an /api/m/miete trägt das Haus im Kopf `x-miete-haus` (Server: haus.ts).
 */
const K = 'miete.haus';
const gespeichert = () => {
  try { const v = sessionStorage.getItem(K) ?? localStorage.getItem(K); return v ? Number(v) : null; } catch { return null; }
};
let gewaehlt: number | null = gespeichert();
apiKoepfe(M, (): Record<string, string> => (gewaehlt ? { 'x-miete-haus': String(gewaehlt) } : {}));
export const zuletztGewaehlt = () => gewaehlt;

function merken(id: number | null) {
  gewaehlt = id;
  // auch ein unverändertes Haus festhalten: ein neuer Tab hat es nur aus der gemeinsamen Vorgabe und verlöre es beim Neuladen
  try {
    if (id) { sessionStorage.setItem(K, String(id)); localStorage.setItem(K, String(id)); }
  } catch { /* privater Modus */ }
}

/** Parameter für Links, die in einem neuen Tab ohne Kopfzeile öffnen (PDF) */
export const hausParam = () => (gewaehlt ? `haus=${gewaehlt}` : '');

export type Zugriff = HausKurz['zugriff'];
const VOLL: Zugriff = { eingeschraenkt: false, ganzesHaus: true, einheiten: [] };
interface HausWert {
  haus: HausKurz | null; haeuser: HausKurz[]; wechseln: (id: number) => void; neuLaden: (waehlen?: number) => Promise<void>;
  /** in der Hausseite: offener Teil des Reiters; null = eigenständige Seite */
  teil: string | null;
}
const HausKontext = createContext<HausWert | null>(null);
const LEER: HausWert = { haus: null, haeuser: [], wechseln: () => {}, neuLaden: async () => {}, teil: null };
export const useHaus = () => useContext(HausKontext) ?? LEER;
/** Zugriff des Benutzers im gewählten Haus – auf Wohnungen beschränkt: ganzesHaus = false */
export const useZugriff = () => useHaus().haus?.zugriff ?? VOLL;
/** selbst bewohntes Haus: nur Dokumentation (keine Mieter, keine Abrechnung) */
export const useEigen = () => useHaus().haus?.nutzung === 'eigen';
/** Teil der Hausseite, in dem die Seite gerade steht (dort wählen Reiter und Umschalter der Hausseite); null = eigenständig */
export const useTeil = () => useHaus().teil;

export const hausText = (h: Pick<HausKurz, 'bezeichnung' | 'nutzung'>) => `${h.bezeichnung}${h.nutzung === 'eigen' ? ' (selbst bewohnt)' : ''}`;

/** Auswahl des Hauses für eigenständige Seiten – nur bei mehr als einem Haus; in der Hausseite steht das Haus schon im Kopf */
export function HausAuswahl() {
  const { haus, haeuser, wechseln, teil } = useHaus();
  if (haeuser.length <= 1 || !haus || teil) return null;
  return (
    <Select style={{ width: '19rem' }} accessibleName="Haus" tooltip="Haus wählen"
      onChange={(e) => wechseln(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
      {haeuser.map((h) => <Option key={h.id} data-id={h.id} icon={h.nutzung === 'eigen' ? 'home' : 'building'} selected={h.id === haus.id}>{hausText(h)}</Option>)}
    </Select>
  );
}

export const haeuserLaden = () => api.get<HausKurz[]>(`${M}/haeuser`);
/** Häuser laden; nach einer Änderung ziehen auch Menü und Startseite nach */
export function useHaeuser() {
  const [haeuser, setHaeuser] = useState<HausKurz[] | null>(null);
  const laden = useCallback(async () => {
    let hs: HausKurz[] = [];
    try { hs = await haeuserLaden(); } catch { /* keine Häuser lesbar */ }
    setHaeuser(hs);
    return hs;
  }, []);
  useEffect(() => { void laden(); }, [laden]);
  const neuLaden = useCallback(async () => { navDatenNeu('miete'); return laden(); }, [laden]);
  return { haeuser, neuLaden };
}

/** Haus für alles darunter – setzt es auch für die Anfragen (vor dem Laden der Seiten darunter) */
export function HausRahmen({ haus, haeuser, wechseln, neuLaden, teil = null, children }: Omit<HausWert, 'teil'> & { teil?: string | null; children: ReactNode }) {
  merken(haus?.id ?? null);
  const wert = useMemo(() => ({ haus, haeuser, wechseln, neuLaden, teil }), [haus, haeuser, wechseln, neuLaden, teil]);
  return <HausKontext.Provider value={wert}>{children}</HausKontext.Provider>;
}

/**
 * Seite mit gewähltem Haus. In der Hausseite gilt deren Haus; eigenständig lädt sie die Häuser, übernimmt `?haus=` aus Links
 * (Arbeitsvorrat) und baut die Seite beim Wechsel neu auf. `nurVermietet`: die App gibt es für ein selbst bewohntes Haus nicht.
 */
export function mitHaus(Seite: ComponentType, nurVermietet?: { titel: string; text: string }) {
  function Eigenstaendig() {
    const [params, setParams] = useSearchParams();
    const { haeuser, neuLaden } = useHaeuser();
    const ausLink = Number(params.get('haus')) || null;
    const [wahl, setWahl] = useState(ausLink ?? gewaehlt);
    useEffect(() => { if (ausLink) { setWahl(ausLink); const p = new URLSearchParams(params); p.delete('haus'); setParams(p, { replace: true }); } }, [ausLink]); // eslint-disable-line react-hooks/exhaustive-deps
    const nachladen = useCallback(async (waehlen?: number) => { await neuLaden(); if (waehlen) setWahl(waehlen); }, [neuLaden]);
    if (!haeuser) return null;
    const haus = haeuser.find((h) => h.id === (ausLink ?? wahl)) ?? haeuser[0] ?? null;
    return (
      <HausRahmen haus={haus} haeuser={haeuser} wechseln={setWahl} neuLaden={nachladen}>
        {nurVermietet && haus?.nutzung === 'eigen'
          ? <AppPage title={nurVermietet.titel} actions={<HausAuswahl />}>
            <MessageStrip design="Information" hideCloseButton>„{haus.bezeichnung}“ ist selbst bewohnt. {nurVermietet.text}</MessageStrip>
          </AppPage>
          : <Seite key={haus?.id ?? 0} />}
      </HausRahmen>
    );
  }
  return function MitHaus() {
    return useContext(HausKontext) ? <Seite /> : <Eigenstaendig />;
  };
}
