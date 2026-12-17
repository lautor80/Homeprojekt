import { useEffect, useState } from 'react';
import { BusyIndicator, MessageStrip, Text, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { dat } from '../util';
import { EA, Fortschrittsbalken, PlanAnsicht, type Plan } from './PlanAnsicht';

/**
 * Mein Einarbeitungsplan (Issue #811): der eigene Plan als neues Mitglied und – für Eltern – der Plan der eigenen Kinder.
 * Erreichbar über den Eintrag auf der Startseite (Meine Aufgaben); kein eigener Menüpunkt, weil nur Neumitglieder einen Plan haben.
 */
export function MeinEinarbeitungsplan() {
  const [plaene, setPlaene] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<{ plaene: Plan[] }>(`${EA}/mein`).then((d) => setPlaene(d.plaene)).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  const haken = async (plan: number, schritt: number, erledigt: boolean) => {
    setBusy(true);
    try { await api.post(`${EA}/mein/${plan}/schritte/${schritt}`, { erledigt }); await laden(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <AppPage title="Mein Einarbeitungsplan" subtitle="Deine ersten Wochen im Verein: Schritt für Schritt, mit Ansprechpartner zu jedem Schritt.">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!plaene ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : plaene.length === 0 ? (
        <Text className="portal-muted">Für dich gibt es keinen Einarbeitungsplan. Den bekommen neue Mitglieder automatisch bei der Aufnahme.</Text>
      ) : plaene.map((p) => (
        <section key={p.id} style={{ marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
            <Title level="H4" style={{ flex: 1 }}>{plaene.length > 1 ? p.name : 'Willkommen im Verein!'}</Title>
            <span className="portal-muted portal-small">gestartet am {dat(p.start)}</span>
            <Fortschrittsbalken f={p.fortschritt} />
          </div>
          {p.fortschritt.erledigt === p.fortschritt.gesamt && <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.5rem' }}>Alles erledigt – schön, dass du dabei bist!</MessageStrip>}
          <PlanAnsicht plan={p} busy={busy} onHaken={(s, e) => haken(p.id, s, e)} />
        </section>
      ))}
    </AppPage>
  );
}
