import { MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { useLoad } from '@core/components/useLoad';
import { M } from './util';

interface FestZeitraum { jahr: number; vertrag_id: number; von: string; bis: string }

/** Warnung in Dialogen: Der Zeitraum ist schon abgerechnet, eine Änderung kommt in der festgeschriebenen Abrechnung nicht an */
export function FestHinweis({ von, bis, vertragId }: { von: string; bis: string; vertragId?: number | null }) {
  const d = useLoad(() => api.get<FestZeitraum[]>(`${M}/abrechnung/festgeschrieben`).catch(() => []), []);
  const ende = bis || von;
  const jahre = [...new Set((d.data ?? []).filter((f) => von && f.von <= ende && f.bis >= von && (!vertragId || f.vertrag_id === vertragId)).map((f) => f.jahr))];
  if (!jahre.length) return null;
  return (
    <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
      Die Nebenkostenabrechnung {jahre.join(' und ')} ist schon festgeschrieben. Eine Änderung wirkt dort erst, wenn du sie wieder öffnest und neu festschreibst.
    </MessageStrip>
  );
}
