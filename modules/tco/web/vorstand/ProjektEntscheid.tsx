import { useState } from 'react';
import { Button, Dialog, Link, MessageStrip, Text, TextArea } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox } from '@core/components/FormFields';
import { api } from '@core/api';
import { DIALOG_BREITE } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import type { ProjektBeschluss, ProjektEntscheidung } from '../../server/vorstand/projekt-beschluss';

export type { ProjektBeschluss, ProjektEntscheidung };

/** „Beschluss B 2027/003 vom 12.01.2027 (VS 2027/01)“ – wie der Grund, der im Projekt steht */
export const beschlussKurz = (b: ProjektBeschluss) =>
  `${b.art === 'UMLAUF' ? 'Umlaufbeschluss' : 'Beschluss'}${b.nr ? ` ${b.nr}` : ''} vom ${dat(b.datum)}${b.sitzung ? ` (${b.sitzung.nr})` : ''}`;

/**
 * Beschluss wirkt auf das Projekt (Zusammenspiel, Punkt 3): Hinweis „Entscheidung steht aus“ mit dem Knopf „Projekt entscheiden“.
 * Erscheint am Tagesordnungspunkt, im Thema und im Projekt, solange das Projekt beantragt ist und ein jüngerer Beschluss vorliegt.
 * Das Portal entscheidet nie selbst – der Dialog schlägt nur vor, was zum Beschluss passt.
 */
export function ProjektEntscheidHinweis({ e, projekt, onFertig, style }: {
  e: ProjektEntscheidung | null | undefined; projekt: string; onFertig: () => void; style?: React.CSSProperties;
}) {
  const can = useCan();
  const [offen, setOffen] = useState(false);
  if (!e) return null;
  const darf = can('tco.projekte:approve');
  return (
    <>
      <MessageStrip design="Critical" hideCloseButton style={style}>
        Projekt „{projekt}“ ist noch beantragt, dazu gibt es den {beschlussKurz(e.beschluss)}{e.beschluss.ergebnis === 'ABGELEHNT' ? ' (abgelehnt)' : ''}.{' '}
        {darf
          ? <Button design="Transparent" icon="accept" onClick={() => setOffen(true)}>Projekt entscheiden</Button>
          : 'Entscheiden kann, wer das Recht „Projekte genehmigen“ hat.'}
      </MessageStrip>
      {offen && <ProjektEntscheidDialog e={e} projekt={projekt} onClose={() => setOffen(false)} onFertig={() => { setOffen(false); onFertig(); }} />}
    </>
  );
}

function ProjektEntscheidDialog({ e, projekt, onClose, onFertig }: { e: ProjektEntscheidung; projekt: string; onClose: () => void; onFertig: () => void }) {
  const [grund, setGrund] = useState('');
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const b = e.beschluss;
  async function setzen(status: 'GENEHMIGT' | 'ABGELEHNT' | 'ZURUECKGESTELLT') {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${TCO}/projekte/${e.projekt_id}/status`,
        { status, grund: grund.trim() || null, ...(b.art === 'UMLAUF' ? { umlauf_id: b.id } : { eintrag_id: b.id }) });
      toast(r.text);
      onFertig();
    } catch (x) { setFehler((x as Error).message); setBusy(false); }
  }
  const knopf = (status: 'GENEHMIGT' | 'ABGELEHNT' | 'ZURUECKGESTELLT', text: string, icon: string) => (
    <Button design={e.vorschlag === status ? 'Emphasized' : 'Default'} icon={icon} disabled={busy} onClick={() => setzen(status)}>{text}</Button>
  );
  return (
    <Dialog open headerText={`Projekt entscheiden: ${projekt}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              {knopf('GENEHMIGT', 'Genehmigen', 'accept')}
              {knopf('ABGELEHNT', 'Ablehnen', 'decline')}
              {knopf('ZURUECKGESTELLT', 'Zurückstellen', 'pending')}
              <Button design="Transparent" disabled={busy} onClick={onClose}>Nicht ändern</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Text style={{ display: 'block', fontWeight: 600 }}>{beschlussKurz(b)}{b.ergebnis ? ` – ${b.ergebnis === 'ANGENOMMEN' ? 'angenommen' : 'abgelehnt'}` : ''}
        {b.ja != null ? ` (${b.ja} Ja, ${b.nein ?? 0} Nein, ${b.enthaltung ?? 0} Enthaltung)` : ''}</Text>
      <Text style={{ display: 'block', margin: '0.5rem 0 0.75rem', whiteSpace: 'pre-line' }}>{b.text}</Text>
      <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
        Der Beschluss ändert das Projekt nicht von selbst, denn Beschlüsse sind oft an Bedingungen geknüpft oder betreffen nur einen Teil.
        Mit der Entscheidung steht der Beschluss als Grund im Verlauf des Projekts.
      </Text>
      <FieldBox label="Ergänzung zum Grund (freiwillig, z. B. Bedingung oder Auflage)" wide>
        <TextArea rows={2} growing value={grund} maxlength={800} onInput={(ev) => setGrund(ev.target.value)} style={{ width: '100%' }} /></FieldBox>
    </Dialog>
  );
}

/** Beschlüsse zu einem Projekt (Sitzung und Umlauf), neueste zuerst – für die Projektsicht */
export function ProjektBeschluesse({ beschluesse, onSitzung, onThema }: { beschluesse: ProjektBeschluss[]; onSitzung?: (id: number) => void; onThema?: (id: number) => void }) {
  return (
    <ul className="pj-vorstand">
      {beschluesse.map((b) => (
        <li key={`${b.art}${b.id}`}>
          {b.sitzung && onSitzung ? <Link onClick={() => onSitzung(b.sitzung!.id)}>{beschlussKurz(b)}</Link>
            : !b.sitzung && onThema ? <Link onClick={() => onThema(b.thema_id)}>{beschlussKurz(b)}</Link>
            : <Text>{beschlussKurz(b)}</Text>}
          <Text className="portal-muted">{b.ergebnis ? ` · ${b.ergebnis === 'ANGENOMMEN' ? 'angenommen' : 'abgelehnt'}` : ' · ohne Abstimmungsergebnis'} · {b.text.length > 140 ? `${b.text.slice(0, 140)}…` : b.text}</Text>
        </li>
      ))}
    </ul>
  );
}
