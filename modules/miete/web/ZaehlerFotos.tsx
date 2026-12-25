import { api } from '@core/api';
import { FotoSammlung, type SammelAdressen } from '@core/components/zaehler/FotoSammlung';
import type { SammelZaehler } from '@core/components/zaehler/sammelRegeln';
import { useCan } from '@core/session';
import { M } from './util';

interface Ziel { id: number; haus_id: number; haus: string; bezeichnung: string; nummer: string | null; masseinheit: string; aktiv: boolean; wohnung: string | null; staende: SammelZaehler['staende'] }

/** Zählerfotos aller Häuser ablegen, zuordnen und gesammelt sichern – auf der Übersicht und der Seite „Zähler“ */
export function ZaehlerFotos({ onGesichert }: { onGesichert: () => void }) {
  const can = useCan();
  if (!can('miete.zaehler:edit') && !can('miete.ablesung:edit')) return null;
  const pfad = (z: SammelZaehler, rest: string) => `${M}/zaehler/${z.id}/${rest}?haus=${hausVon.get(z.id)}`;
  const adressen: SammelAdressen = {
    erkennen: `${M}/zaehler/foto-lesen`,
    pruefen: (z) => pfad(z, 'ablesungen/pruefen'),
    anlegen: (z) => pfad(z, 'ablesungen'),
    nummer: can('miete.zaehler:edit') ? (z) => pfad(z, 'nummer') : undefined,
  };
  return <FotoSammlung app="miete" adressen={adressen} onGesichert={onGesichert} laden={laden} />;
}

/** Haus je Zähler: Das Haus in der Adresse geht dem gewählten Haus vor (modules/miete/server/haus.ts) */
const hausVon = new Map<number, number>();
async function laden(): Promise<SammelZaehler[]> {
  const zs = await api.get<Ziel[]>(`${M}/zaehler/foto-ziele`);
  const mehrere = new Set(zs.map((z) => z.haus_id)).size > 1;
  return zs.map((z) => {
    hausVon.set(z.id, z.haus_id);
    return { id: z.id, titel: z.bezeichnung, ort: z.wohnung, geraetNr: z.nummer, einheit: z.masseinheit, aktiv: z.aktiv, gruppe: mehrere ? z.haus : null, staende: z.staende };
  });
}
