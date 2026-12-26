import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dialog, MessageStrip, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { useCan } from '@core/session';
import { useAuftraege } from './AuftragWahl';
import { EingangDetail } from './Posteingang';
import { useLebt } from './lebt';
import { passtZuAnsicht } from './listenstand';
import type { AuftragVorschlag } from './auftragsvorschlag';

/**
 * Auftragsliste → Marke „Posteingang“ an einem Auftrag: öffnet die vorhandene Detailansicht des Posteingangs (dieselbe wie in der
 * Prüfliste) als Dialog – Ablage bestätigen, Auftrag ändern, Aufteilen, Vorschau, Auftrag daraus anlegen, Reklamation, Ignorieren,
 * Neu bewerten bleiben dort, nichts davon ist hier nachgebaut. Hat der Auftrag mehrere E-Mails, wählt man oben die E-Mail; ist eine
 * erledigt, kommt die nächste, nach der letzten schließt der Dialog.
 * Wer den Dialog während einer laufenden Ablage schließt und den nächsten Auftrag öffnet, bleibt dort: Die Ablage meldet sich nur noch
 * über `onGeaendert` (Listen auffrischen) bzw. `onFehler` (Meldung in der Auftragsliste).
 */
export function VorschlagDialog({ auftragsnr, vorschlaege, schwelle, onClose, onGeaendert, onFehler }: {
  auftragsnr: string | null; vorschlaege: AuftragVorschlag[]; schwelle: number;
  onClose: () => void; onGeaendert: () => void; /** Fehler einer Ablage, nachdem der Dialog geschlossen wurde */ onFehler: (t: string) => void;
}) {
  const can = useCan();
  const navigate = useNavigate();
  const edit = can('transport.eingang:edit');
  const offen = !!auftragsnr;
  // Aufträge für „Auftrag ändern“ erst beim Öffnen laden (zwischengespeichert, auch für den Posteingang)
  const auftraege = useAuftraege(offen && edit && can('transport.auftraege:display'));
  const [erledigt, setErledigt] = useState<Set<number>>(new Set());
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [stand, setStand] = useState(0);

  const lebt = useLebt();
  const sichtbar = vorschlaege.filter((v) => !erledigt.has(v.id));
  const id = gewaehlt != null && sichtbar.some((v) => v.id === gewaehlt) ? gewaehlt : sichtbar[0]?.id ?? null;
  // aktueller Stand für Ablagen, die erst nach weiteren Schritten im Dialog fertig werden
  const jetzt = useRef({ id, vorschlaege, erledigt });
  jetzt.current = { id, vorschlaege, erledigt };

  const schliessen = () => { setErledigt(new Set()); setGewaehlt(null); setFehler(null); onClose(); };

  /** nach einer Aktion in der E-Mail: nicht mehr „zu prüfen“ → aus dem Dialog nehmen; Liste der Vorschläge neu laden */
  const geaendert = (vid?: number, status?: string | null) => {
    onGeaendert();
    if (!lebt.current) return;
    if (vid == null || passtZuAnsicht(status, 'pruefen')) {
      // nur die gezeigte E-Mail neu laden – inzwischen kann eine andere in Bearbeitung sein
      if (vid == null || vid === jetzt.current.id) setStand((s) => s + 1);
      return;
    }
    const neu = new Set(jetzt.current.erledigt).add(vid);
    jetzt.current.erledigt = neu;
    setErledigt(neu);
    if (!jetzt.current.vorschlaege.some((v) => !neu.has(v.id))) schliessen();
  };

  return (
    <Dialog open={offen} headerText={`Posteingang · Auftrag ${auftragsnr ?? ''}`} onClose={schliessen} resizable
            footer={<FussLeiste endContent={<>
              <Button design="Transparent" icon="inbox" onClick={() => navigate('/transport/posteingang')}>Im Posteingang öffnen</Button>
              <Button onClick={schliessen}>Schließen</Button>
            </>} />}>
      <div style={{ width: 'min(82rem, 92vw)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {sichtbar.length > 1 && (
          <SegmentedButton accessibleName="E-Mail wählen" onSelectionChange={(e) => setGewaehlt(Number((e.detail.selectedItems[0] as HTMLElement).dataset.id))}>
            {sichtbar.map((v) => (
              <SegmentedButtonItem key={v.id} data-id={v.id} selected={v.id === id} tooltip={`${v.von_name || v.von} · ${v.datum ?? ''}`}>
                {v.betreff || '(ohne Betreff)'}
              </SegmentedButtonItem>
            ))}
          </SegmentedButton>
        )}
        {offen && id != null && (
          <EingangDetail key={`${id}-${stand}`} id={id} edit={edit} darfAblegen={edit && can('transport.auftraege:display')} sammel={false}
                         schwelle={schwelle} auftraege={auftraege} onGeaendert={geaendert} onFehler={(t) => (lebt.current ? setFehler(t) : onFehler(t))} />
        )}
        {/* z. B. nach „Neu bewerten“ mit anderem Ergebnis: für diesen Auftrag ist nichts mehr sicher zugeordnet */}
        {offen && id == null && <MessageStrip design="Information" hideCloseButton>Für diesen Auftrag gibt es keinen offenen Vorschlag aus dem Posteingang mehr.</MessageStrip>}
      </div>
    </Dialog>
  );
}
