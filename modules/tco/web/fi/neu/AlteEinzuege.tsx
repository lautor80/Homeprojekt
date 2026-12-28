import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckBox, Dialog, Label, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { dat, eur } from '../../util';
import { F } from '../typen';

interface Einzug {
  schluessel: string; datum: string; bank: string; bankName: string; belnr: string; anzahl: number; summe: number;
  konten: { konto: string; name: string; anzahl: number; summe: number }[]; beispiel: string[];
}

/**
 * Alte Lastschrifteinzüge belegen (docs/tco/alteinzuege.md): Einzüge aus der Zeit vor der Sollstellung stehen je Mitglied einzeln in FI.
 * Je Einzug erzeugt das Portal ein Protokoll aus diesen Buchungen, legt es in Paperless ab und hängt es an alle Buchungen des Einzugs.
 */
export function AlteEinzuegeDialog({ open, onClose, onDone, onWarnung }: { open: boolean; onClose: () => void; onDone: () => void; onWarnung: (t: string) => void }) {
  const heuer = new Date().getFullYear();
  const [jahr, setJahr] = useState(heuer);
  const [einzuege, setEinzuege] = useState<Einzug[] | null>(null);
  const [haken, setHaken] = useState<Set<string>>(new Set());
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let weg = false;
    setEinzuege(null); setFehler(null);
    api.get<{ einzuege: Einzug[] }>(`${F}/alteinzuege${qs({ jahr })}`)
      .then((r) => { if (!weg) { setEinzuege(r.einzuege); setHaken(new Set(r.einzuege.map((e) => e.schluessel))); } })
      .catch((e) => { if (!weg) setFehler((e as Error).message); });
    return () => { weg = true; };
  }, [open, jahr]);

  const gewaehlt = useMemo(() => (einzuege ?? []).filter((e) => haken.has(e.schluessel)), [einzuege, haken]);
  const umhaken = (s: string) => setHaken((h) => { const n = new Set(h); if (!n.delete(s)) n.add(s); return n; });

  async function belegen() {
    if (!gewaehlt.length || busy) return;
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string; warnungen: string[]; erledigt: { schluessel: string }[] }>(`${F}/alteinzuege/belegen`, { jahr, schluessel: gewaehlt.map((e) => e.schluessel) });
      toast(r.text);
      if (r.warnungen.length) onWarnung(r.warnungen.join('\n'));
      const weg = new Set(r.erledigt.map((e) => e.schluessel));
      const rest = (einzuege ?? []).filter((e) => !weg.has(e.schluessel));
      setEinzuege(rest);
      if (r.erledigt.length) onDone();
      if (!rest.length) onClose();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  return createPortal(
    <Dialog open={open} headerText="Alte Einzüge belegen" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!gewaehlt.length} loading={busy} onClick={belegen}>{`Protokolle erzeugen und zuordnen (${gewaehlt.length})`}</Button>
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <div className="fi-n__block" style={{ padding: 0 }}>
        <Text>Lastschrifteinzüge aus der Zeit vor der Sollstellung stehen je Mitglied als eigene Buchung in den FI-Belegen. Je Einzug entsteht ein Protokoll aus diesen Buchungen. Es wird in Paperless abgelegt und hängt danach an allen Buchungen des Einzugs.</Text>
        <div className="fi-n__knoepfe">
          <Label for="fi-n-altjahr">Jahr</Label>
          <Select id="fi-n-altjahr" style={{ width: '8rem' }} disabled={busy} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.key))}>
            {[0, 1, 2, 3].map((d) => <Option key={d} data-key={String(heuer - d)} selected={jahr === heuer - d}>{String(heuer - d)}</Option>)}
          </Select>
          {einzuege && einzuege.length > 0 && <span className="fi-n__leise">{einzuege.length} {einzuege.length === 1 ? 'Einzug' : 'Einzüge'} ohne Beleg, {einzuege.reduce((n, e) => n + e.anzahl, 0)} Buchungen</span>}
        </div>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!einzuege && !fehler && <Text>Einzüge werden gesucht …</Text>}
        {einzuege && !einzuege.length && <MessageStrip design="Positive" hideCloseButton>In {jahr} gibt es keinen Einzug ohne Beleg.</MessageStrip>}
        {einzuege && einzuege.length > 0 && (
          <div role="group" aria-label="Einzüge ohne Beleg" style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', maxHeight: '50vh', overflowY: 'auto' }}>
            {einzuege.map((e) => (
              <div key={e.schluessel} className="fi-n__hakenzeile">
                <CheckBox checked={haken.has(e.schluessel)} disabled={busy} accessibleName={`Einzug vom ${dat(e.datum)} auswählen`} onChange={() => umhaken(e.schluessel)} />
                <div style={{ flex: '1 1 0', minWidth: 0, paddingTop: '0.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                    <b>{dat(e.datum)} · {e.anzahl} Buchungen</b><b className="fi-n__betrag">{eur(e.summe)}</b>
                  </div>
                  <small className="fi-n__leise" style={{ overflowWrap: 'anywhere' }}>
                    {e.bank} {e.bankName} · ext. Nr. {e.belnr} · {e.konten.map((k) => `${k.konto} ${k.name} (${k.anzahl})`).join(', ')}
                    {e.beispiel.length > 0 && <><br />z. B. {e.beispiel.join(' · ')}</>}
                  </small>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>, document.body);
}
