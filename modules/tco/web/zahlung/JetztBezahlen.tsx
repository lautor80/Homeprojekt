import { useEffect, useState } from 'react';
import { Button, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { TCO, eur } from '../util';
import { fehlerMelden } from '@core/fehler';

/**
 * „Jetzt bezahlen“ (Online-Zahlung über SumUp bzw. PayPal): je eingeschaltetem Anbieter ein Knopf. Der Server legt die Zahlung
 * an und liefert die Bezahlseite des Anbieters; danach kommt der Käufer über die Ergebnisseite /zahlung-ergebnis zurück.
 * Ohne eingeschalteten Anbieter für das Ziel erscheint nichts.
 */
export const OZ = `${TCO}/zahlung`;
export type Ziel = 'RECHNUNG' | 'VERANSTALTUNG' | 'GUTSCHEIN' | 'BUCHUNG';
export type Anbieter = 'SUMUP' | 'PAYPAL';
export interface Angebot { bereit?: Anbieter[]; RECHNUNG: Anbieter[]; VERANSTALTUNG: Anbieter[]; GUTSCHEIN: Anbieter[]; BUCHUNG: Anbieter[]; hinweis: string | null; gutschein_min: number; gutschein_max: number; gutschein_ueberweisung: boolean }
export interface GutscheinWunsch { art: 'WERT' | 'STUNDEN'; wert?: number | null; fuer?: string | null; von?: string | null; widmung?: string | null; fuer_mich?: boolean }
const TEXT: Record<Anbieter, string> = { SUMUP: 'Karte (SumUp)', PAYPAL: 'PayPal' };
const ICON: Record<Anbieter, string> = { SUMUP: 'credit-card', PAYPAL: 'payment-approval' };

let cache: Promise<Angebot> | null = null;
/** Angebot einmal je Seitenaufruf laden (ändert sich nur mit den Einstellungen) */
export function angebotLaden(): Promise<Angebot> {
  cache ??= api.get<Angebot>(`${OZ}/angebot`).catch((e) => { cache = null; throw e; });
  return cache;
}
export function useAngebot(): Angebot | null {
  const [a, setA] = useState<Angebot | null>(null);
  useEffect(() => { let aktiv = true; angebotLaden().then((x) => { if (aktiv) setA(x); }).catch(fehlerMelden('Zahlungsangebote')); return () => { aktiv = false; }; }, []);
  return a;
}

/** Zahlung starten und zur Bezahlseite des Anbieters wechseln */
export async function bezahlen(ziel: Ziel, anbieter: Anbieter, bezug: string | null, gutschein?: GutscheinWunsch): Promise<void> {
  const r = await api.post<{ url: string }>(`${OZ}/start`, { ziel, bezug, anbieter, gutschein: gutschein ?? null });
  window.location.assign(r.url);
}

export function JetztBezahlen({ ziel, bezug, betrag, gutschein, onError, kompakt, disabled, immer }: {
  ziel: Ziel; bezug: string | null; betrag?: number | null; gutschein?: GutscheinWunsch; onError: (t: string) => void; kompakt?: boolean; disabled?: boolean;
  /** auch wenn das Ziel ausgeschaltet ist, mit jedem bereiten Anbieter (angemahnte Rechnung mit Folge „Vorkasse“) */
  immer?: boolean;
}) {
  const a = useAngebot();
  const [busy, setBusy] = useState(false);
  const liste = (immer ? a?.bereit : null) ?? a?.[ziel] ?? [];
  if (!liste.length) return null;
  const los = async (x: Anbieter) => {
    setBusy(true);
    try { await bezahlen(ziel, x, bezug, gutschein); } catch (e) { onError((e as Error).message); setBusy(false); }
  };
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.25rem', alignItems: 'center' }}>
      {!kompakt && <Text>{betrag != null ? `${eur(betrag)} jetzt online bezahlen:` : 'Jetzt online bezahlen:'}</Text>}
      {liste.map((x) => (
        <Button key={x} design={x === liste[0] ? 'Emphasized' : 'Default'} icon={ICON[x]} disabled={busy || disabled} onClick={() => los(x)}>
          {kompakt ? `${TEXT[x]}${betrag != null ? ` · ${eur(betrag)}` : ''}` : TEXT[x]}
        </Button>
      ))}
    </span>
  );
}
