import { QrDialog as Qr } from '@core/components/zaehler/StandErfassung';
import { ERFASSEN_PFAD, QR_URL } from './format';

/** QR-Code zum Ausdrucken: führt am Zähler direkt zur Erfassung mit vorbelegtem Zähler (gemeinsamer Baustein) */
export function QrDialog({ id, nummer, bezeichnung, standort, onClose }: { id: number; nummer: string; bezeichnung: string; standort: string | null; onClose: () => void }) {
  return <Qr qrUrl={QR_URL(id)} pfad={ERFASSEN_PFAD(id)} titel={`${nummer} · ${bezeichnung}`} untertitel={standort} onClose={onClose} />;
}
