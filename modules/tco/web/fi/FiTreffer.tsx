import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, DatePicker, Dialog, FlexBox, Label, MessageStrip, ObjectStatus, StepInput, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { dat, eur } from '../util';
import { F, heute } from './typen';

/**
 * Trefferqualität der Kontierungsvorschläge im Bankimport (Issue #815): je Vorschlagsquelle, wie oft der Vorschlag
 * übernommen bzw. geändert wurde. Quellen mit hoher Korrekturquote sind markiert und im Import gekennzeichnet.
 */
interface Stat { quelle: string; text: string; n: number; uebernommen: number; geaendert: number; quote: number; auffaellig: boolean }
interface Treffer { cfg: { schwelle: number; mindest: number }; ohne: number; quellen: Stat[] }
interface Detail { internenr: string; datum: string; ergebnis: 'UEBERNOMMEN' | 'GEAENDERT'; vorschlag_konten: string[]; gebucht_konten: string[]; text: string | null; betrag: number | null }

const vorJahr = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };

export function TrefferDialog({ open, edit, onClose }: { open: boolean; edit: boolean; onClose: () => void }) {
  const [von, setVon] = useState(vorJahr());
  const [bis, setBis] = useState(heute());
  const [d, setD] = useState<Treffer | null>(null);
  const [cfg, setCfg] = useState({ schwelle: 30, mindest: 5 });
  const [quelle, setQuelle] = useState<Stat | null>(null);
  const [details, setDetails] = useState<Detail[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const laden = () => api.get<Treffer>(`${F}/treffer${qs({ von, bis })}`).then((r) => { setD(r); setCfg(r.cfg); }).catch((e) => setFehler(e.message));
  useEffect(() => { if (open) { setFehler(null); setQuelle(null); laden(); } }, [open, von, bis]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setDetails(null);
    if (quelle) api.get<{ zeilen: Detail[] }>(`${F}/treffer/details${qs({ von, bis, quelle: quelle.quelle })}`).then((r) => setDetails(r.zeilen)).catch((e) => setFehler(e.message));
  }, [quelle]); // eslint-disable-line react-hooks/exhaustive-deps

  async function speichern() {
    try { toast((await api.put<{ text: string }>(`${F}/treffer/cfg`, cfg)).text); await laden(); } catch (e) { setFehler((e as Error).message); }
  }

  return createPortal(
    <Dialog open={open} headerText={quelle ? `Trefferqualität: ${quelle.text}` : 'Trefferqualität der Kontierungsvorschläge'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste startContent={quelle ? <Button icon="nav-back" onClick={() => setQuelle(null)}>Zurück</Button> : undefined}
                                endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!quelle && <>
        <MessageStrip hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Je Quelle des Vorschlags im Bankimport: wie oft er unverändert gebucht und wie oft geändert wurde. Geändert heißt: anderes
          Gegenkonto oder andere Rechnung – geänderte Beträge (z. B. SumUp-Gebühren) zählen nicht. Markierte Quellen erscheinen im
          Import mit dem Hinweis „wird oft geändert“.
        </MessageStrip>
        <FlexBox alignItems="End" wrap="Wrap" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          <FlexBox direction="Column"><Label>Von</Label><DatePicker value={von} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" onChange={(e) => e.detail.value && setVon(e.detail.value)} /></FlexBox>
          <FlexBox direction="Column"><Label>Bis</Label><DatePicker value={bis} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" onChange={(e) => e.detail.value && setBis(e.detail.value)} /></FlexBox>
        </FlexBox>
        {d && (d.quellen.length === 0
          ? <Text>Im Zeitraum wurden keine Umsätze mit Vorschlag aus der Bankdatei gebucht.</Text>
          : <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) repeat(4, auto)', gap: '0.35rem 1rem', alignItems: 'center' }}>
              <Label>Quelle</Label><Label>Vorschläge</Label><Label>Übernommen</Label><Label>Geändert</Label><Label>Quote</Label>
              {d.quellen.map((q) => (
                <div key={q.quelle} style={{ display: 'contents' }}>
                  <Button design="Transparent" style={{ justifySelf: 'start' }} onClick={() => setQuelle(q)}>{q.text}</Button>
                  <Text>{q.n}</Text><Text>{q.uebernommen}</Text><Text>{q.geaendert}</Text>
                  <ObjectStatus state={q.auffaellig ? 'Critical' : q.quote === 0 ? 'Positive' : 'None'} showDefaultIcon={q.auffaellig}>
                    {q.quote} % geändert{q.auffaellig ? ' – wird oft geändert' : ''}
                  </ObjectStatus>
                </div>
              ))}
            </div>)}
        {d && d.ohne > 0 && <Text style={{ display: 'block', marginTop: '0.5rem' }}>Ohne Vorschlag gebucht: {d.ohne}</Text>}
        {edit && (
          <FlexBox alignItems="End" wrap="Wrap" style={{ gap: '0.75rem', marginTop: '1rem' }}>
            <FlexBox direction="Column"><Label>Auffällig ab Änderungen (%)</Label>
              <StepInput value={cfg.schwelle} min={1} max={100} onChange={(e) => setCfg({ ...cfg, schwelle: Number(e.target.value) })} /></FlexBox>
            <FlexBox direction="Column"><Label>bei mindestens Vorschlägen</Label>
              <StepInput value={cfg.mindest} min={1} max={1000} onChange={(e) => setCfg({ ...cfg, mindest: Number(e.target.value) })} /></FlexBox>
            <Button onClick={speichern}>Speichern</Button>
          </FlexBox>
        )}
      </>}
      {quelle && (
        <>
          <Title level="H6" style={{ marginBottom: '0.5rem' }}>{quelle.n} Vorschläge · {quelle.geaendert} geändert ({quelle.quote} %)</Title>
          {!details ? <Text>Lädt …</Text> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto auto auto', gap: '0.35rem 1rem', alignItems: 'center' }}>
              <Label>Datum</Label><Label>Buchung</Label><Label>Betrag</Label><Label>Vorschlag → gebucht</Label><Label>Ergebnis</Label>
              {details.map((z) => (
                <div key={z.internenr} style={{ display: 'contents' }}>
                  <Text>{dat(z.datum)}</Text>
                  <Text>{z.text ?? z.internenr}</Text>
                  <Text>{z.betrag !== null ? eur(z.betrag) : ''}</Text>
                  <Text>{z.vorschlag_konten.join(', ')} → {z.gebucht_konten.join(', ')}</Text>
                  <ObjectStatus state={z.ergebnis === 'GEAENDERT' ? 'Critical' : 'Positive'}>{z.ergebnis === 'GEAENDERT' ? 'geändert' : 'übernommen'}</ObjectStatus>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Dialog>,
    document.body,
  );
}
