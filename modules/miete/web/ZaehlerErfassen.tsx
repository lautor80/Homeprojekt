import { useNavigate } from 'react-router-dom';
import { Button, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { useLoad } from '@core/components/useLoad';
import { ZaehlerRundgang, type ErfassAdressen, type ErfassZaehler } from '@core/components/zaehler/StandErfassung';
import { useCan } from '@core/session';
import { HausAuswahl, hausParam, mitHaus, useHaus } from './haus';
import { M, type Einheit, type Zaehler } from './util';

/**
 * Zählerstände der Vermietung erfassen – mit dem gemeinsamen Baustein aller Zähler-Apps
 * (web/src/components/zaehler/StandErfassung.tsx, wie TC Oberthal → Zählerstände; 20.12.2026).
 * Vermietung: nur Ablesung und Schätzung (ein Stand je Zähler und Tag; bei einem Tausch neuer Zähler, alter ausblenden).
 */
export const ARTEN = [{ key: 'ABLESUNG' as const, text: 'Ablesung' }, { key: 'SCHAETZUNG' as const, text: 'Schätzung' }];

/** Foto und QR-Code öffnen als Bild ohne Kopfzeile – das Haus geht deshalb als ?haus= mit */
const mitHausParam = (url: string) => (hausParam() ? `${url}?${hausParam()}` : url);
export const ADRESSEN: ErfassAdressen = {
  pruefen: (id) => `${M}/zaehler/${id}/ablesungen/pruefen`,
  anlegen: (id) => `${M}/zaehler/${id}/ablesungen`,
  aendern: (sid) => `${M}/ablesungen/${sid}`,
  erkennen: `${M}/zaehler/foto-lesen`,
  foto: (sid) => mitHausParam(`${M}/ablesungen/${sid}/foto`),
};
export const QR_URL = (id: number) => mitHausParam(`${M}/zaehler/${id}/qr`);
export const ERFASSEN_PFAD = (id: number, haus: number | null | undefined) => `/miete/zaehler/erfassen?${haus ? `haus=${haus}&` : ''}zaehler=${id}`;

/** Wohnung bzw. Rolle des Zählers als Ort (Untertitel, Rundgang) */
export function zaehlerOrt(z: Zaehler, einheiten: Einheit[]): string {
  const e = einheiten.find((x) => x.id === z.einheit_id);
  if (e) return `${e.kuerzel} – ${e.bezeichnung}`;
  // ohne Leserecht auf die Wohnungen (Nur-Erfassen) bleibt es bei „Wohnung“
  return z.einheit_id ? 'Wohnung' : z.haupt_id ? 'Gemeinschaftszähler' : 'Hauptzähler';
}

export const erfassZaehler = (z: Zaehler, einheiten: Einheit[]): ErfassZaehler => {
  const l = z.ablesungen[z.ablesungen.length - 1];
  return {
    id: z.id, titel: z.bezeichnung, ort: zaehlerOrt(z, einheiten), geraetNr: z.nummer, einheit: z.masseinheit,
    aktiv: z.aktiv, letzte: l ? { datum: l.datum, stand: l.stand } : null,
  };
};

/** Rundgang wie die Seite „Zähler“: Hauptzähler, dahinter ihre Unterzähler (Baum, Bezeichnung) */
export function rundgang(alle: Zaehler[]): (a: ErfassZaehler, b: ErfassZaehler) => number {
  const folge: number[] = [];
  const besuch = (z: Zaehler) => { if (folge.includes(z.id)) return; folge.push(z.id); alle.filter((u) => u.haupt_id === z.id).forEach(besuch); };
  alle.filter((z) => !z.haupt_id).forEach(besuch);
  alle.forEach(besuch);
  return (a, b) => folge.indexOf(a.id) - folge.indexOf(b.id);
}

/** Handy-Seite am Zähler: /miete/zaehler/erfassen?haus=<id>&zaehler=<id> (Inhalt des QR-Codes) */
export const ZaehlerErfassenSeite = mitHaus(ZaehlerErfassenInhalt);

function ZaehlerErfassenInhalt() {
  const can = useCan();
  const navigate = useNavigate();
  const { haus, haeuser } = useHaus();
  const zs = useLoad(() => api.get<Zaehler[]>(`${M}/zaehler`), []);
  const einheiten = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`).catch(() => [] as Einheit[]), []);
  const alle = zs.data ?? [];
  return (
    <ZaehlerRundgang zaehler={zs.data && einheiten.data ? alle.map((z) => erfassZaehler(z, einheiten.data ?? [])) : null} laden={zs.reload}
      error={zs.error} adressen={ADRESSEN} arten={ARTEN} reihenfolge={rundgang(alle)}
      kopf={haeuser.length > 1 && haus ? <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Haus: <b>{haus.bezeichnung}</b></MessageStrip> : undefined}
      aktionen={<><HausAuswahl />{can('miete.zaehler:display') && <Button icon="measure" design="Transparent" onClick={() => navigate('/miete/zaehler')}>Alle Zähler</Button>}</>} />
  );
}
