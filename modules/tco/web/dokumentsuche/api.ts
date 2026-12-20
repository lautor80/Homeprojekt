import { TCO } from '../util';

export const DS = `${TCO}/dokumentsuche`;
/** Recht „In Paperless suchen“ (P_DS.display im Server) */
export const P_DS_SUCHEN = 'tco.dokumentsuche:display';
export { MIN_ZEICHEN, WARTEN_MS, type Auszug, type Treffer } from '@core/components/PaperlessSuche';
export interface Bereich { id: number; bezeichnung: string; dokumenttyp: string | null; speicherpfad: string | null; recht: string; sort: number; meins: boolean }
export interface BereichDaten {
  bereiche: Bereich[]; alle: boolean; pflege: boolean; typen: string[]; pfade: string[]; rechte: { id: string; text: string }[]; fehler: string | null;
}

/** Adresse, unter der das Portal ein Paperless-Dokument mit Rechteprüfung zeigt (auch als Link in Anlagen) */
export const dokumentPfad = (id: number) => `${DS}/dokument/${id}`;
export const dokumentUrl = (id: number) => `${window.location.origin}${dokumentPfad(id)}`;
