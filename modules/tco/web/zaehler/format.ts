import { TCO } from '../util';
import { MEDIEN, STAND_ARTEN, type Medium, type StandArt, type Zaehler } from './typen';
import { heute } from '@core/datum';

/** Hilfen der App „Zählerstände“: Adressen, Zahlenformat, Symbole und Status */
export const Z = `${TCO}/zaehler`;
export const FOTO_URL = (sid: number) => `${Z}/staende/${sid}/foto`;
export const QR_URL = (id: number) => `${Z}/${id}/qr`;
/** Adresse zum Erfassen am Zähler (Inhalt des QR-Codes) */
export const ERFASSEN_PFAD = (id?: number) => `/tco/zaehler/erfassen${id ? `?zaehler=${id}` : ''}`;

export const MEDIUM_ICON: Record<Medium, string> = {
  STROM: 'lightbulb', GAS: 'heating-cooling', WASSER: 'weather-proofing', WAERME: 'temperature',
  PV: 'energy-saving-lightbulb', OEL: 'lab', SONSTIGES: 'measure',
};
export const mediumText = (m: Medium) => MEDIEN.find((x) => x.key === m)?.text ?? m;
export const artText = (a: StandArt) => STAND_ARTEN.find((x) => x.key === a)?.text ?? a;
export const ART_KURZ: Record<StandArt, string> = { ABLESUNG: 'Ablesung', SCHAETZUNG: 'Schätzung', AUSBAU: 'Ausbau', EINBAU: 'Einbau' };

/** Einheit des Verbrauchs (nach Faktor) */
export const vEinheit = (z: Pick<Zaehler, 'einheit' | 'verbrauchseinheit'>) => z.verbrauchseinheit || z.einheit;

/** Zählerstand: alle Nachkommastellen zeigen, die erfasst wurden (höchstens 3) */
export const standText = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
export const prozent = (v: number | null | undefined) =>
  (v === null || v === undefined ? '–' : `${v > 0 ? '+' : ''}${v.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`);

/** Eingabe eines Zählerstands (deutsches Komma, einzelner Punkt = Dezimalzeichen) – gemeinsame Regel im Kernbaustein */
export { standLesen as zahlLesen } from '@core/components/zaehler/StandErfassung';
/** Zahl als Eingabetext (deutsches Komma, ohne Tausenderpunkte) */
export const zahlEingabe = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

export { heute };
export { dieserMonat, faelligkeit, mitEinheit, MONATE, monatPlus, periodeText, zahl, type Ampel } from '@core/components/zaehler/format';
