import { useState } from 'react';
import { Button, Dialog, Input, Label, MessageStrip, ObjectStatus, StepInput } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { PaperlessSuche } from './PaperlessSuche';
import { DS, type Bereich, type BereichDaten } from './api';

type Eingabe = Omit<Bereich, 'id' | 'meins'> & { id: number | null };
const NEU: Eingabe = { id: null, bezeichnung: '', dokumenttyp: null, speicherpfad: null, recht: '', sort: 0 };

/**
 * Dokumentensuche (Dokumente → Dokumentensuche): Livesuche im Volltext von Paperless, Dokumente im Portal ansehen.
 * Darunter die Suchbereiche: welche Dokumenttypen/Speicherpfade mit welchem Portalrecht gefunden werden (pflegen nur mit
 * dem Recht „Suchbereiche pflegen“).
 */
export function Dokumentensuche() {
  const { data, error, reload } = useLoad(() => api.get<BereichDaten>(`${DS}/bereiche`));
  const [bearb, setBearb] = useState<Eingabe | null>(null);
  const [loeschen, setLoeschen] = useState<Bereich | null>(null);

  const zeile = (b: Bereich) => [b.dokumenttyp && `Typ „${b.dokumenttyp}“`, b.speicherpfad && `Speicherpfad „${b.speicherpfad}“`].filter(Boolean).join(' und ');
  const unbekannt = (b: Bereich) => data?.pflege && !data.fehler
    && ((b.dokumenttyp && !data.typen.includes(b.dokumenttyp)) || (b.speicherpfad && !data.pfade.includes(b.speicherpfad)));

  return (
    <AppPage title="Dokumentensuche" subtitle="Volltextsuche in Paperless – nur in den Bereichen, die du sehen darfst">
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      <Section title="Suche">
        <PaperlessSuche autoFocus />
      </Section>
      {data && (
        <Section title="Suchbereiche" count={data.bereiche.length} einklappbar anfangsOffen={data.pflege}
                 actions={data.pflege ? <Button icon="add" onClick={() => setBearb({ ...NEU })}>Bereich</Button> : undefined}>
          <span className="portal-muted portal-small">
            {data.alle ? 'Du siehst alle Paperless-Dokumente (Recht „Alle Paperless-Dokumente“). ' : ''}
            Ein Dokument wird gefunden, wenn es zu einem Bereich passt und du dessen Portalrecht hast. Dokumente außerhalb aller Bereiche findet nur, wer alle Dokumente sehen darf.
          </span>
          {data.fehler && <MessageStrip design="Critical" hideCloseButton>Paperless nicht erreichbar: {data.fehler}</MessageStrip>}
          <ul className="portal-pls__liste">
            {data.bereiche.map((b) => (
              <li key={b.id} className="portal-pls__treffer">
                <div className="portal-pls__kopf">
                  <strong>{b.bezeichnung}</strong>
                  {(b.meins || data.alle) ? <ObjectStatus state="Positive">für dich sichtbar</ObjectStatus> : <ObjectStatus state="None">nicht für dich</ObjectStatus>}
                  {unbekannt(b) && <ObjectStatus state="Critical" showDefaultIcon>in Paperless nicht gefunden</ObjectStatus>}
                  {data.pflege && <>
                    <Button design="Transparent" icon="edit" tooltip="Bereich ändern" onClick={() => setBearb({ ...b })} />
                    <Button design="Transparent" icon="delete" tooltip="Bereich löschen" onClick={() => setLoeschen(b)} />
                  </>}
                </div>
                <span className="portal-muted portal-small">{zeile(b)} · Recht {data.rechte.find((r) => r.id === b.recht)?.text ?? b.recht}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {bearb && data && <BereichDialog start={bearb} daten={data} onClose={(neu) => { setBearb(null); if (neu) reload(); }} />}
      <ConfirmDialog open={!!loeschen} title="Suchbereich löschen" danger confirmText="Löschen"
                     text={`Suchbereich „${loeschen?.bezeichnung}“ löschen? Wer die Dokumente nur über diesen Bereich gefunden hat, findet sie danach nicht mehr.`}
                     onCancel={() => setLoeschen(null)}
                     onConfirm={async () => { const b = loeschen!; setLoeschen(null); toast((await api.del<{ text: string }>(`${DS}/bereiche/${b.id}`)).text); reload(); }} />
    </AppPage>
  );
}

function BereichDialog({ start, daten, onClose }: { start: Eingabe; daten: BereichDaten; onClose: (neu: boolean) => void }) {
  const [e, setE] = useState(start);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const liste = (namen: string[], wert: string | null) => [...new Set([...namen, ...(wert ? [wert] : [])])].map((n) => ({ key: n, text: n }));

  async function speichern() {
    setBusy(true); setFehler(null);
    try {
      const { id, ...body } = e;
      const r = id ? await api.put<{ text: string }>(`${DS}/bereiche/${id}`, body) : await api.post<{ text: string }>(`${DS}/bereiche`, body);
      toast(r.text); onClose(true);
    } catch (x) { setFehler((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText={e.id ? `Suchbereich ändern – ${start.bezeichnung}` : 'Suchbereich anlegen'} style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(false)}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy} onClick={speichern}>Speichern</Button>
              <Button design="Transparent" onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <div className="portal-pls">
        <Label required>Bezeichnung</Label>
        <Input value={e.bezeichnung} onInput={(x) => setE({ ...e, bezeichnung: x.target.value })} placeholder="z. B. Verträge" style={{ width: '100%' }} />
        <Label>Dokumenttyp in Paperless</Label>
        <AuswahlBox eintraege={liste(daten.typen, e.dokumenttyp)} wert={e.dokumenttyp ?? ''} onWaehle={(k) => setE({ ...e, dokumenttyp: k || null })} placeholder="beliebig" style={{ width: '100%' }} />
        <Label>Speicherpfad in Paperless</Label>
        <AuswahlBox eintraege={liste(daten.pfade, e.speicherpfad)} wert={e.speicherpfad ?? ''} onWaehle={(k) => setE({ ...e, speicherpfad: k || null })} placeholder="beliebig" style={{ width: '100%' }} />
        <span className="portal-muted portal-small">Mindestens eins von beiden. Mit beidem muss ein Dokument zu Typ und Speicherpfad passen.</span>
        <Label required>Portalrecht, das diesen Bereich freigibt</Label>
        <AuswahlBox eintraege={daten.rechte.map((r) => ({ key: r.id, text: r.text, zusatz: r.id }))} wert={e.recht} leerErlaubt={false} max={200}
                    onWaehle={(k) => setE({ ...e, recht: k ?? '' })} placeholder="z. B. Vorstandssitzungen ansehen" style={{ width: '100%' }} />
        <Label>Reihenfolge</Label>
        <StepInput value={e.sort} onChange={(x) => setE({ ...e, sort: Number(x.target.value) || 0 })} />
      </div>
    </Dialog>
  );
}
