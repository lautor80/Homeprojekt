import {
  StandErfassenDialog as Dialog, type ErfassAdressen, type ErfassZaehler, type Gespeichert,
} from '@core/components/zaehler/StandErfassung';
import { FOTO_URL, Z } from './format';
import type { ZaehlerZeile, Zaehlerstand } from './typen';

/**
 * Zählerstand erfassen oder ändern (App „Zählerstände“): der gemeinsame Baustein aller Zähler-Apps
 * (web/src/components/zaehler/StandErfassung.tsx) mit den Adressen und Zählern des TC Oberthal.
 */
export type { Gespeichert };

export const ADRESSEN: ErfassAdressen = {
  pruefen: (id) => `${Z}/${id}/staende/pruefen`,
  anlegen: (id) => `${Z}/${id}/staende`,
  aendern: (sid) => `${Z}/staende/${sid}`,
  foto: FOTO_URL,
  erkennen: `${Z}/foto-lesen`,
};

/** Zähler der Übersicht → Form der Erfassung (Titel „Z0001 · Strom Clubhaus“, Rundgang nach Standort und Nummer) */
export const erfassZaehler = (z: ZaehlerZeile): ErfassZaehler => ({
  id: z.id, titel: `${z.nummer} · ${z.bezeichnung}`, ort: z.standort, geraetNr: z.zaehlernummer, einheit: z.einheit,
  verbrauchseinheit: z.verbrauchseinheit, aktiv: z.aktiv, letzte: z.kennzahlen.letzteAblesung,
});

/** Dialog „Zählerstand erfassen“ bzw. „Zählerstand ändern“ */
export function StandErfassenDialog({ zaehler, zaehlerId, bearbeiten, onClose, onGespeichert }: {
  zaehler: ZaehlerZeile[]; zaehlerId?: number; bearbeiten?: Zaehlerstand; onClose: () => void; onGespeichert: (g: Gespeichert) => void;
}) {
  return <Dialog zaehler={zaehler.map(erfassZaehler)} adressen={ADRESSEN} zaehlerId={zaehlerId} bearbeiten={bearbeiten} onClose={onClose} onGespeichert={onGespeichert} />;
}
