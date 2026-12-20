import { createContext, useCallback, useContext, useEffect, useState, type ComponentType } from 'react';
import { MessageStrip, Option, Select } from '@ui5/webcomponents-react';
import { useSearchParams } from 'react-router-dom';
import { api, apiKoepfe } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { M } from './util';

/**
 * Mehrere Häuser (20.12.2026): Jede App der Vermietung arbeitet mit dem Haus, das oben gewählt ist. Die Wahl gilt je
 * Browser-Tab (sessionStorage) und ist die Vorgabe für neue Tabs (localStorage). Jede Anfrage an /api/m/miete trägt sie im
 * Kopf `x-miete-haus` (Server: modules/miete/server/haus.ts). Mit nur einem Haus bleibt die Auswahl unsichtbar.
 */
export interface HausKurz { id: number; bezeichnung: string; nutzung: 'vermietet' | 'eigen'; sort: number }

const K = 'miete.haus';
const gespeichert = () => {
  try { const v = sessionStorage.getItem(K) ?? localStorage.getItem(K); return v ? Number(v) : null; } catch { return null; }
};
let gewaehlt: number | null = gespeichert();
apiKoepfe(M, (): Record<string, string> => (gewaehlt ? { 'x-miete-haus': String(gewaehlt) } : {}));

function merken(id: number | null) {
  gewaehlt = id;
  try {
    if (id) { sessionStorage.setItem(K, String(id)); localStorage.setItem(K, String(id)); }
  } catch { /* privater Modus */ }
}

/** Parameter für Links, die in einem neuen Tab ohne Kopfzeile öffnen (PDF) */
export const hausParam = () => (gewaehlt ? `haus=${gewaehlt}` : '');

/** Zugriff im gewählten Haus (miete.zugriff): beschränkt überhaupt, ganzes Haus oder nur einzelne Wohnungen */
export interface Zugriff { eingeschraenkt: boolean; ganzesHaus: boolean; einheiten: number[] }
const VOLL: Zugriff = { eingeschraenkt: false, ganzesHaus: true, einheiten: [] };
interface HausWert { haus: HausKurz | null; haeuser: HausKurz[]; zugriff: Zugriff; wechseln: (id: number) => void; neuLaden: (waehlen?: number) => Promise<void> }
const HausKontext = createContext<HausWert>({ haus: null, haeuser: [], zugriff: VOLL, wechseln: () => {}, neuLaden: async () => {} });
export const useHaus = () => useContext(HausKontext);
/** Zugriff des Benutzers im gewählten Haus – auf Wohnungen beschränkt: ganzesHaus = false */
export const useZugriff = () => useContext(HausKontext).zugriff;
/** selbst bewohntes Haus: nur Dokumentation (keine Mieter, keine Abrechnung) */
export const useEigen = () => useHaus().haus?.nutzung === 'eigen';

export const hausText = (h: HausKurz) => `${h.bezeichnung}${h.nutzung === 'eigen' ? ' (selbst bewohnt)' : ''}`;

/** Auswahl des Hauses für die Aktionsleiste jeder App – nur bei mehr als einem Haus */
export function HausAuswahl() {
  const { haus, haeuser, wechseln } = useHaus();
  if (haeuser.length <= 1 || !haus) return null;
  return (
    <Select style={{ width: '19rem' }} accessibleName="Haus" tooltip="Haus wählen"
      onChange={(e) => wechseln(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
      {haeuser.map((h) => <Option key={h.id} data-id={h.id} icon={h.nutzung === 'eigen' ? 'home' : 'building'} selected={h.id === haus.id}>{hausText(h)}</Option>)}
    </Select>
  );
}

/**
 * Seite mit gewähltem Haus: lädt die Häuser, übernimmt `?haus=` aus Links (Arbeitsvorrat) und baut die Seite beim
 * Wechsel neu auf. `nurVermietet`: die App gibt es für ein selbst bewohntes Haus nicht (Mieteinnahmen, Abrechnung).
 */
export function mitHaus(Seite: ComponentType, nurVermietet?: { titel: string; text: string }) {
  return function HausSeite() {
    const [params, setParams] = useSearchParams();
    const [haeuser, setHaeuser] = useState<HausKurz[] | null>(null);
    const [id, setId] = useState<number | null>(null);
    const neuLaden = useCallback(async (waehlen?: number) => {
      let hs: HausKurz[] = [];
      try { hs = await api.get<HausKurz[]>(`${M}/haeuser`); } catch { hs = []; }
      const ausLink = Number(params.get('haus')) || null;
      const h = hs.find((x) => x.id === (waehlen ?? ausLink ?? gewaehlt)) ?? hs[0] ?? null;
      merken(h?.id ?? null);
      setHaeuser(hs);
      setId(h?.id ?? 0);
      if (ausLink) { const p = new URLSearchParams(params); p.delete('haus'); setParams(p, { replace: true }); }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { void neuLaden(); }, [neuLaden]);
    const wechseln = useCallback((x: number) => { merken(x); setId(x); }, []);
    const [zugriff, setZugriff] = useState<{ id: number; z: Zugriff } | null>(null);
    useEffect(() => {
      if (!id) return;
      let weg = false;
      api.get<Zugriff>(`${M}/zugriff/ich`).then((z) => { if (!weg) setZugriff({ id, z }); }).catch(() => { if (!weg) setZugriff({ id, z: VOLL }); });
      return () => { weg = true; };
    }, [id]);
    if (haeuser === null || id === null || (id && zugriff?.id !== id)) return null;
    const haus = haeuser.find((h) => h.id === id) ?? null;
    return (
      <HausKontext.Provider value={{ haus, haeuser, zugriff: zugriff?.z ?? VOLL, wechseln, neuLaden }}>
        {nurVermietet && haus?.nutzung === 'eigen'
          ? <AppPage title={nurVermietet.titel} actions={<HausAuswahl />}>
            <MessageStrip design="Information" hideCloseButton>„{haus.bezeichnung}“ ist selbst bewohnt. {nurVermietet.text}</MessageStrip>
          </AppPage>
          : <Seite key={id} />}
      </HausKontext.Provider>
    );
  };
}
