import { useEffect, useState } from 'react';
import { Link, Option, Select, Text } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@core/api';
import { useCan } from '@core/session';
import { VS, type ProjektKurz } from './typen';

/** Text für Auswahl und Anzeige: „P-2026-01 Flutlicht“ (wie projektText im Server) */
export const projektText = (p: { nr: string | null; bezeichnung: string }) => (p.nr ? `${p.nr} ${p.bezeichnung}` : p.bezeichnung);

/** Absprung in die App Projekte (nur mit Recht auf die App) */
export function ProjektLink({ projekt }: { projekt: ProjektKurz }) {
  const navigate = useNavigate();
  const can = useCan();
  if (!can('tco.projekte:display')) return <Text>{projektText(projekt)}</Text>;
  return <Link onClick={() => navigate(`/tco/projekte?id=${projekt.id}`)} tooltip="In der App Projekte öffnen">{projektText(projekt)}</Link>;
}

/**
 * Projekt wählen (Issue 692) – an Thema, Tagesordnungspunkt und Aufgabe dasselbe Feld. Liste: offene Projekte aus der App
 * Projekte, ein schon gewähltes bleibt auch abgeschlossen sichtbar. Ohne Schreibrecht nur Anzeige mit Absprung.
 */
export function ProjektFeld({ value, projekt, onChange, readonly, leerText = '– kein Projekt –' }: {
  value: number | null; projekt?: ProjektKurz | null; onChange: (id: number | null, projekt: ProjektKurz | null) => void; readonly?: boolean; leerText?: string;
}) {
  const [liste, setListe] = useState<ProjektKurz[] | null>(null);
  useEffect(() => {
    if (readonly) return;
    api.get<{ projekte: ProjektKurz[] }>(`${VS}/projekte${value ? `?auch=${value}` : ''}`).then((r) => setListe(r.projekte)).catch(() => setListe([]));
    // value nur beim Öffnen: die Liste muss nicht bei jeder Wahl neu kommen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readonly]);
  if (readonly) return projekt ? <ProjektLink projekt={projekt} /> : <Text className="portal-muted">–</Text>;
  const l = liste ?? (projekt ? [projekt] : []);
  return (
    <Select accessibleName="Projekt" style={{ width: '100%' }} disabled={!liste}
            onChange={(e) => { const id = Number((e.detail.selectedOption as HTMLElement).dataset.p) || null; onChange(id, l.find((p) => p.id === id) ?? null); }}>
      <Option data-p="" selected={!value}>{leerText}</Option>
      {l.map((p) => <Option key={p.id} data-p={p.id} selected={value === p.id} additionalText={p.status === 'ABGESCHLOSSEN' ? 'abgeschlossen' : undefined}>{projektText(p)}</Option>)}
    </Select>
  );
}
