/** Schadensmeldungen: Foto-Adresse und Status-Farben; das Verkleinern der Fotos liegt im Kern (@core/foto). */
export { fotoVerkleinern, type Foto } from '@core/foto';

export const FOTO_URL = (id: number) => `/api/m/tco/schaden/foto/${id}`;

export const STATUS_STATE: Record<string, 'Critical' | 'Information' | 'Positive' | 'Negative' | 'None'> = {
  NEU: 'Critical', GESICHTET: 'Information', ZUGEWIESEN: 'Information', IN_ARBEIT: 'Information', WARTET: 'Critical',
  ERLEDIGT: 'Positive', ABGELEHNT: 'None', DUPLIKAT: 'None',
};
export const AUSWIRKUNG_STATE: Record<string, 'Negative' | 'Critical' | 'Information' | 'None'> = {
  SICHERHEIT: 'Negative', UNBESPIELBAR: 'Critical', EINGESCHRAENKT: 'Information', OPTISCH: 'None',
};
export const zeitpunkt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
