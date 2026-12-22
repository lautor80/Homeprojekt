import { useState } from 'react';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { useCan } from '@core/session';
import { useAuftraege } from './AuftragWahl';
import { EingangDetail } from './Posteingang';
import { SCHWELLE_STANDARD } from './typen';

/**
 * Eine E-Mail des Posteingangs als Dialog, z. B. vom Auftrag (Dokumente → „Aus dem Posteingang“) aus geöffnet, um sie mit
 * „Auftrag ändern“ an einen anderen Auftrag zu hängen. Es ist die vorhandene Detailansicht des Posteingangs (EingangDetail) –
 * nichts davon ist hier nachgebaut. Eine E-Mail gehört immer zu genau einem Auftrag, geändert wird also je E-Mail.
 */
export function EingangDialog({ id, titel, onClose, onGeaendert }: {
  id: number | null; titel: string; onClose: () => void; onGeaendert: () => void;
}) {
  const can = useCan();
  const edit = can('transport.eingang:edit');
  const offen = id != null;
  const auftraege = useAuftraege(offen && edit && can('transport.auftraege:display'));
  const [fehler, setFehler] = useState<string | null>(null);
  const schliessen = () => { setFehler(null); onClose(); };
  return (
    <Dialog open={offen} headerText={titel} onClose={schliessen} resizable
            footer={<FussLeiste endContent={<Button onClick={schliessen}>Schließen</Button>} />}>
      <div style={{ width: 'min(82rem, 92vw)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {offen && (
          <EingangDetail key={id} id={id} edit={edit} darfAblegen={edit && can('transport.auftraege:display')} sammel={false}
                         schwelle={SCHWELLE_STANDARD} auftraege={auftraege} aendernOffen
                         onGeaendert={() => onGeaendert()} onFehler={setFehler} />
        )}
      </div>
    </Dialog>
  );
}
