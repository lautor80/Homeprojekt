import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, CheckBox, Dialog, FlexBox, Input, Label, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { fehlerMelden } from '@core/fehler';
import { DIALOG_BREITE } from '@core/geraet';
import { H, RG_STATUS, dat, eur } from './util';

/** Rechnung im Dialog „Rechnungen zusammenfassen“ (Server: halle/zusammenfassen.ts kandidaten) */
interface Kandidat {
  rgnr: string; name: string; status: string; betrag: number; positionen: number; gedruckt: string | null; versendet: string | null;
  familie: boolean; hauptzahler: boolean; abgabe: string | null; aufnahme: string | null;
}
interface Daten { rgnr: string; vorschlag: string; hauptzahler: { name: string } | null; rechnungen: Kandidat[] }

const zeile = (k: Kandidat) => `${k.rgnr} · ${k.name} · ${RG_STATUS[k.status] ?? k.status} · ${eur(k.betrag)}`;

/**
 * Rechnungen zusammenfassen: Zielrechnung („Rechnung an“) wählen, dann die Rechnungen, die dazukommen. Vorgabe: Ziel ist die
 * Rechnung des Hauptzahlers, sonst die Ausgangsrechnung; mitgenommen wird die Ausgangsrechnung, wenn sie nicht selbst das Ziel ist.
 */
export function ZusammenfassenDialog({ rgnr, onClose, onDone }: { rgnr: string | null; onClose: () => void; onDone: (text: string, ziel: string, kunde: string, warnungen: string[]) => void }) {
  const [d, setD] = useState<Daten | null>(null);
  const [ziel, setZiel] = useState('');
  const [quellen, setQuellen] = useState<Set<string>>(new Set());
  const [suche, setSuche] = useState('');
  const [alle, setAlle] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setD(null); setSuche(''); setAlle(false);
    if (!rgnr) return;
    api.get<Daten>(`${H}/rechnungen/${encodeURIComponent(rgnr)}/zusammenfassen`).then((x) => {
      setD(x);
      setZiel(x.vorschlag);
      setQuellen(new Set(x.vorschlag !== rgnr && !x.rechnungen.find((k) => k.rgnr === rgnr)?.abgabe ? [rgnr] : []));
    }).catch((e) => { fehlerMelden('Rechnungen zum Zusammenfassen laden')(e); onClose(); });
  }, [rgnr]); // eslint-disable-line react-hooks/exhaustive-deps

  const zielK = d?.rechnungen.find((k) => k.rgnr === ziel) ?? null;
  // Ziele: Rechnungen, die aufnehmen können – Familie und Ausgangsrechnung zuerst (Reihenfolge vom Server)
  const ziele = (d?.rechnungen ?? []).filter((k) => !k.aufnahme);
  // dazu: alle außer dem Ziel; ohne Suche nur Familie, Ausgangsrechnung und schon gewählte
  const s = suche.trim().toLowerCase();
  const liste = useMemo(() => (d?.rechnungen ?? []).filter((k) => k.rgnr !== ziel)
    .filter((k) => (s ? `${k.rgnr} ${k.name}`.toLowerCase().includes(s) : alle || k.familie || k.rgnr === rgnr || quellen.has(k.rgnr))),
  [d, ziel, s, alle, rgnr, quellen]);
  const gewaehlt = (d?.rechnungen ?? []).filter((k) => quellen.has(k.rgnr) && k.rgnr !== ziel);
  const summe = (zielK?.betrag ?? 0) + gewaehlt.reduce((x, k) => x + k.betrag, 0);
  const gedruckt = gewaehlt.filter((k) => k.gedruckt);

  const umschalten = (nr: string, an: boolean) => setQuellen((q) => { const n = new Set(q); if (an) n.add(nr); else n.delete(nr); return n; });
  const ausfuehren = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ text: string; rgnr: string; kunde: string; warnungen: string[] }>(`${H}/rechnungen/${encodeURIComponent(ziel)}/zusammenfassen`, { quellen: gewaehlt.map((k) => k.rgnr) });
      onDone(r.text, r.rgnr, r.kunde, r.warnungen ?? []);
    } catch (e) { fehlerMelden('Rechnungen zusammenfassen')(e); } finally { setBusy(false); }
  };

  return createPortal(
    <Dialog open={!!rgnr} headerText="Rechnungen zusammenfassen" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!gewaehlt.length || !zielK || busy} onClick={ausfuehren}>Zusammenfassen</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {!d ? <BusyIndicator active style={{ width: '100%' }} /> : (
        <FlexBox direction="Column" style={{ gap: '0.5rem' }}>
          <Label showColon>Zusammenfassen in (Rechnung an)</Label>
          <Select style={{ width: '100%' }} accessibleName="Zielrechnung" onChange={(e) => setZiel((e.detail.selectedOption as HTMLElement).dataset.z!)}>
            {ziele.map((k) => (
              <Option key={k.rgnr} data-z={k.rgnr} selected={k.rgnr === ziel}>
                {zeile(k)}{k.hauptzahler ? ' (Hauptzahler)' : ''}
              </Option>
            ))}
          </Select>
          {!ziele.length && <MessageStrip design="Critical" hideCloseButton>Keine Rechnung kann Positionen aufnehmen – bitte zuerst beim Zahler eine Rechnung anlegen.</MessageStrip>}

          <FlexBox justifyContent="SpaceBetween" alignItems="End" style={{ marginTop: '0.5rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Label showColon>Diese Rechnungen kommen dazu</Label>
            <Input placeholder="Name oder Nummer suchen …" value={suche} onInput={(e) => setSuche(e.target.value ?? '')} style={{ width: '14rem' }} accessibleName="Rechnung suchen" />
          </FlexBox>
          <FlexBox direction="Column">
            {liste.map((k) => (
              <CheckBox key={k.rgnr} disabled={!!k.abgabe} checked={quellen.has(k.rgnr) && !k.abgabe}
                        text={`${zeile(k)} · ${k.positionen} Pos.${k.abgabe ? ` – nicht möglich: ${k.abgabe}` : k.gedruckt ? ` · gedruckt ${dat(k.gedruckt)}` : ''}${k.familie ? ' · Familie' : ''}`}
                        onChange={(e) => umschalten(k.rgnr, e.target.checked)} />
            ))}
            {!liste.length && <Text style={{ color: 'var(--sapContent_LabelColor)' }}>{s ? 'Keine passende Rechnung.' : 'Keine weitere Rechnung in der Familie.'}</Text>}
            {!s && !alle && <Button design="Transparent" icon="search" style={{ alignSelf: 'flex-start' }} onClick={() => setAlle(true)}>Alle offenen Rechnungen zeigen</Button>}
          </FlexBox>

          {zielK && gewaehlt.length > 0 && (
            <MessageStrip design="Information" hideCloseButton>
              Ergebnis: Rechnung {zielK.rgnr} über {eur(summe)} an {zielK.name}. Die Positionen der anderen stehen darauf als „für &lt;Name&gt; – …“.
              {' '}{gewaehlt.map((k) => k.rgnr).join(', ')} {gewaehlt.length === 1 ? 'behält ihre' : 'behalten ihre'} Nummer mit 0 € und Status „Zusammengefasst“ – keine Lücke im Nummernkreis. Zurücknehmen geht, solange {zielK.rgnr} nicht versendet ist.
            </MessageStrip>
          )}
          {(gedruckt.length > 0 || zielK?.gedruckt) && gewaehlt.length > 0 && (
            <MessageStrip design="Critical" hideCloseButton>
              {gedruckt.length > 0 && `${gedruckt.map((k) => k.rgnr).join(', ')} war schon gedruckt: Das Dokument in Paperless bekommt die Notiz „ungültig, zusammengefasst in ${ziel}“. `}
              Bitte {ziel} danach neu drucken.
            </MessageStrip>
          )}
          <Text style={{ fontSize: 'var(--sapFontSmallSize)', color: 'var(--sapContent_LabelColor)' }}>
            Versendete, bezahlte oder in der FI gebuchte Rechnungen bleiben, wie sie sind. Gutscheine der abgebenden Person werden dort zurückgenommen und bleiben ihr Guthaben.
          </Text>
        </FlexBox>
      )}
    </Dialog>,
    document.body,
  );
}
