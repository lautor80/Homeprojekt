import { TCO } from '../util';

export const DS = `${TCO}/dokumentsuche`;
/** Recht „In Paperless suchen“ (P_DS.display im Server) */
export const P_DS_SUCHEN = 'tco.dokumentsuche:display';
/** wie MIN_ZEICHEN und die Wartezeit in dokumentsuche/logik.ts bzw. der Oberfläche */
export const MIN_ZEICHEN = 3;
export const WARTEN_MS = 400;

export interface Auszug { text: string; treffer: boolean }
export interface Treffer {
  id: number; titel: string; korrespondent: string; typ: string; pfad: string; datum: string | null; auszug: Auszug[]; bereich: string;
}
export interface Bereich { id: number; bezeichnung: string; dokumenttyp: string | null; speicherpfad: string | null; recht: string; sort: number; meins: boolean }
export interface BereichDaten {
  bereiche: Bereich[]; alle: boolean; pflege: boolean; typen: string[]; pfade: string[]; rechte: { id: string; text: string }[]; fehler: string | null;
}

/** Adresse, unter der das Portal ein Paperless-Dokument mit Rechteprüfung zeigt (auch als Link in Anlagen) */
export const dokumentPfad = (id: number) => `${DS}/dokument/${id}`;
export const dokumentUrl = (id: number) => `${window.location.origin}${dokumentPfad(id)}`;
