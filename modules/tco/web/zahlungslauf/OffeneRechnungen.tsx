import { useEffect, useState, type ReactNode } from 'react';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, FlexBox, Input, Label, Link, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { PdfAnzeige } from '@core/components/PdfAnzeige';
import { download, usePdf } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { TCO, dat, eur } from '../util';
import './ueberweisung.css';

const Z = `${TCO}/zahlungslauf`;
type Weg = 'LASTSCHRIFT' | 'UEBERWEISUNG' | 'NICHTS';
type Stand = 'ENTSCHEIDEN' | 'ERWARTET' | 'AUSGEBLIEBEN' | 'UEBERWEISEN' | 'BEREIT' | 'IM_LAUF' | 'BEZAHLT' | 'NICHTS';
interface Zeile {
  art: 'DOK' | 'VEREIN' | 'ERE'; id: number; absender: string; titel: string; datum: string | null; betrag: number | null; stand: Stand; weg: Weg | null;
  vorschlag: { weg: Weg | null; grund: string } | null; termin: string | null; geschaetzt: boolean; lauf: number | null; grund: string | null; erechnung: number | null; gebucht?: boolean;
}
interface Liste { rechnungen: Zeile[]; ausgeblendet: { eigene: number; gutschriften: number; andere: number } | null; hinweis: string | null }
interface Detail { zahlungen: { datum: string; betrag: number; text: string }[]; abbuchung: string | null; herkunft: 'BELEG' | 'MUSTER' | 'ZIEL' | null; grund: string | null; bekannt: Weg | null }
type State = 'None' | 'Information' | 'Critical' | 'Positive' | 'Negative';

const WEG: Record<Weg, string> = { LASTSCHRIFT: 'Lastschrift', UEBERWEISUNG: 'Überweisung', NICHTS: 'Nichts zu zahlen' };
const STAND: Record<Stand, { text: string; state: State }> = {
  ENTSCHEIDEN: { text: 'Bitte wählen', state: 'Critical' }, ERWARTET: { text: 'Lastschrift', state: 'Information' }, AUSGEBLIEBEN: { text: 'Abbuchung fehlt', state: 'Negative' },
  UEBERWEISEN: { text: 'Überweisung', state: 'Critical' }, BEREIT: { text: 'Überweisung bereit', state: 'Information' }, IM_LAUF: { text: 'Im Zahlungslauf', state: 'Information' },
  BEZAHLT: { text: 'Bezahlt', state: 'Positive' }, NICHTS: { text: 'Nichts zu zahlen', state: 'None' },
};
const ERLEDIGT: Stand[] = ['BEZAHLT', 'NICHTS'];
const fehlerText = (e: unknown) => (e as Error).message;
const mz = (n: number, eins: string, mehr: string) => `${n} ${n === 1 ? eins : mehr}`;
const betragText = (n: number | null) => (n === null ? '' : n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** „Ausgeblendet: 4 eigene Rechnungen, 1 Gutschrift“ – damit nichts still verschwindet */
function ausgeblendetText(a: Liste['ausgeblendet']): string | null {
  if (!a) return null;
  const t = [a.eigene && mz(a.eigene, 'eigene Rechnung des Vereins', 'eigene Rechnungen des Vereins'), a.gutschriften && mz(a.gutschriften, 'Gutschrift', 'Gutschriften'), a.andere && mz(a.andere, 'anderer Beleg', 'andere Belege')].filter(Boolean);
  return t.length ? `Ausgeblendet: ${t.join(', ')}.` : null;
}

/**
 * Reiter „Offene Rechnungen“: Eingangsrechnungen aus Paperless, die noch keiner Buchung zugeordnet sind, mit Zahlungsart und Termin.
 * Lastschrift wird zum Merkposten, Überweisung öffnet die vorbelegte Maske. In einen Zahlungslauf kommt nur, was hier ausgewählt wurde.
 */
export function OffeneRechnungen({ start, onGeaendert, onLauf, onUeberweisen }: {
  /** diese Rechnung gleich öffnen (Sprung von der Startseite) */
  start?: number; onGeaendert: () => void; onLauf: (id: number) => void; onUeberweisen?: (id: number) => void;
}) {
  const darf = useCan()('tco.zahlungslauf:edit');
  const [daten, setDaten] = useState<Liste | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [erledigte, setErledigte] = useState(false);
  const [offen, setOffen] = useState<Zeile | null>(null);
  const [frage, setFrage] = useState<{ r: Zeile; status: 'BEZAHLT' | 'IGNORIERT' } | null>(null);
  const laden = () => api.get<Liste>(`${Z}/offene-rechnungen`).then((d) => { setDaten(d); return d; });
  useEffect(() => {
    laden().then((d) => {
      const r = start ? d.rechnungen.find((x) => x.id === start && x.art === 'DOK') : undefined;
      if (r && darf) setOffen(r);
    }).catch((e) => { setDaten({ rechnungen: [], ausgeblendet: null, hinweis: null }); setError(fehlerText(e)); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const neu = () => { laden().catch((e) => setError(fehlerText(e))); onGeaendert(); };

  async function setzen(r: Zeile, status: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null) {
    try {
      const weg = status === 'IGNORIERT' ? 'NICHTS' : status;
      const a = r.art === 'DOK' ? await api.post<{ text: string }>(`${Z}/offene-rechnungen/${r.id}`, { weg, grund })
        : await api.post<{ text: string }>(`${Z}/${r.art === 'ERE' ? 'erechnungen' : 'rechnungen'}/${r.id}/status`, { status, grund });
      toast(a.text);
      neu();
    } catch (e) { setError(fehlerText(e)); }
  }

  const alle = daten?.rechnungen ?? [];
  const sichtbar = alle.filter((r) => erledigte || !ERLEDIGT.includes(r.stand));
  const summe = (...s: Stand[]) => {
    const l = alle.filter((r) => s.includes(r.stand));
    return { summe: l.reduce((n, r) => n + (r.betrag ?? 0), 0), anzahl: l.length, ohne: l.filter((r) => r.betrag === null).length };
  };
  const summen: [string, ReturnType<typeof summe>][] = [['Noch zu entscheiden', summe('ENTSCHEIDEN')], ['Wird abgebucht', summe('ERWARTET', 'AUSGEBLIEBEN')], ['Zu überweisen', summe('UEBERWEISEN', 'BEREIT', 'IM_LAUF')]];

  const wann = (r: Zeile) => {
    if (ERLEDIGT.includes(r.stand)) return r.grund ?? '';
    if (!r.termin) return '–';
    const abbuchung = r.stand === 'ERWARTET' || r.stand === 'AUSGEBLIEBEN' || (r.stand === 'ENTSCHEIDEN' && r.vorschlag?.weg === 'LASTSCHRIFT');
    return `${abbuchung || r.geschaetzt ? 'etwa' : 'fällig'} ${dat(r.termin)}`;
  };
  const aktion = (r: Zeile): ReactNode => {
    if (r.lauf) return <Button design="Transparent" icon="journey-depart" onClick={() => onLauf(r.lauf!)}>{`Lauf ${r.lauf}`}</Button>;
    if (!darf) return null;
    if (r.gebucht) return <Button design="Transparent" onClick={() => setOffen(r)}>Ändern</Button>;
    if (ERLEDIGT.includes(r.stand)) return <Button design="Transparent" onClick={() => { void setzen(r, 'OFFEN', null); }}>Wieder öffnen</Button>;
    if (r.art === 'DOK') {
      const ueb = onUeberweisen && (r.stand === 'UEBERWEISEN' || (r.stand === 'ENTSCHEIDEN' && r.vorschlag?.weg === 'UEBERWEISUNG'));
      return (
        <FlexBox style={{ gap: '0.25rem' }}>
          {ueb && <Button design="Emphasized" onClick={() => onUeberweisen(r.id)}>Überweisen</Button>}
          <Button design={ueb ? 'Transparent' : r.stand === 'ENTSCHEIDEN' ? 'Emphasized' : 'Default'} onClick={() => setOffen(r)}>{ueb ? 'Ändern' : r.stand === 'ENTSCHEIDEN' ? 'Entscheiden' : 'Ansehen'}</Button>
        </FlexBox>
      );
    }
    return (
      <FlexBox style={{ gap: '0.25rem' }}>
        {r.art === 'VEREIN' && onUeberweisen && <Button design={r.stand === 'UEBERWEISEN' ? 'Emphasized' : 'Default'} onClick={() => onUeberweisen(r.id)}>{r.stand === 'UEBERWEISEN' ? 'Überweisen' : 'Ändern'}</Button>}
        <Button design="Transparent" onClick={() => setFrage({ r, status: 'BEZAHLT' })}>Bezahlt</Button>
        <Button design="Transparent" onClick={() => setFrage({ r, status: 'IGNORIERT' })}>Nicht überweisen</Button>
      </FlexBox>
    );
  };
  const cols: AnalyticalTableColumnDefinition[] = [
    {
      Header: 'Rechnung', accessor: 'absender', minWidth: 220,
      Cell: ({ row }: Cell) => { const r = row.original as Zeile; return <div className="zl-or__zelle"><span>{r.absender || r.titel}</span>{r.absender && <small>{`${r.titel}${r.art === 'VEREIN' && r.id < 0 ? ', ohne Beleg' : ''}`}</small>}</div>; },
    },
    {
      Header: 'Zahlungsweg', accessor: 'stand', width: 190,
      Cell: ({ row }: Cell) => {
        const r = row.original as Zeile;
        const v = r.stand === 'ENTSCHEIDEN' ? r.vorschlag?.weg : null;
        return <ObjectStatus state={STAND[r.stand].state} inverted title={r.vorschlag?.grund ?? r.grund ?? undefined}>{v ? `${WEG[v]}?` : STAND[r.stand].text}</ObjectStatus>;
      },
    },
    { Header: 'Wann', accessor: 'termin', width: 170, Cell: ({ row }: Cell) => wann(row.original as Zeile) },
    { Header: 'Betrag', accessor: 'betrag', width: 130, hAlign: 'End', Cell: ({ value }: Cell) => (value === null ? <ObjectStatus state="Critical">Betrag fehlt</ObjectStatus> : eur(value)) },
    {
      Header: '', id: 'aktion', width: 300, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const r = row.original as Zeile;
        return (
          <FlexBox alignItems="Center" style={{ gap: '0.25rem' }}>
            {aktion(r)}
            {r.erechnung !== null && <Button design="Transparent" icon="download" tooltip="XML der E-Rechnung herunterladen" accessibleName="XML der E-Rechnung herunterladen"
                                             onClick={() => { download(`${Z}/erechnungen/${r.erechnung}/xml`, `E-Rechnung-${r.erechnung}.xml`).catch((e) => setError(fehlerText(e))); }} />}
          </FlexBox>
        );
      },
    },
  ];

  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {daten?.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{daten.hinweis}</MessageStrip>}
      <div className="zl-or__summen">
        {summen.map(([t, s]) => (
          <div key={t}><small>{t}</small><b>{eur(s.summe)}</b><small>{`${mz(s.anzahl, 'Rechnung', 'Rechnungen')}${s.ohne ? `, ${s.ohne} ohne Betrag` : ''}`}</small></div>
        ))}
      </div>
      <ResponsiveTable minRows={1} columns={cols} data={sichtbar} loading={!daten} sortable rowHeight={56} visibleRows={Math.min(Math.max(sichtbar.length, 1), 15)}
                       noDataText="Keine offenen Rechnungen. Neue Rechnungen aus Paperless erscheinen hier von selbst." />
      <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.25rem 1rem', marginTop: '0.5rem' }}>
        <CheckBox checked={erledigte} text="Erledigte anzeigen" onChange={(e) => setErledigte(e.target.checked)} />
        <Text className="portal-muted portal-small">{['Rechnungen aus Paperless, die noch keiner Buchung zugeordnet sind.', ausgeblendetText(daten?.ausgeblendet ?? null)].filter(Boolean).join(' ')}</Text>
      </FlexBox>
      {offen && (
        <Entscheiden r={offen} onClose={() => setOffen(null)} onFertig={(text) => { setOffen(null); toast(text, 6000); neu(); }}
                     onUeberweisen={onUeberweisen && ((id) => { setOffen(null); onUeberweisen(id); })} />
      )}
      <ConfirmDialog open={!!frage} askReason confirmText={frage?.status === 'BEZAHLT' ? 'Bezahlt' : 'Nicht überweisen'}
                     title={frage?.status === 'BEZAHLT' ? 'Als bezahlt kennzeichnen' : 'Nicht überweisen'}
                     text={frage ? `${frage.r.absender || frage.r.titel}${frage.r.betrag !== null ? ` über ${eur(frage.r.betrag)}` : ''}. ${frage.status === 'BEZAHLT' ? 'Wie wurde sie bezahlt?' : 'Warum wird sie nicht überwiesen (z. B. Lastschrift, storniert)?'}` : ''}
                     onCancel={() => setFrage(null)}
                     onConfirm={(grund) => { const f = frage!; setFrage(null); void setzen(f.r, f.status, grund); }} />
    </>
  );
}

const HERKUNFT = { BELEG: 'Das Datum steht im Beleg.', MUSTER: 'Geschätzt nach der Abbuchung im Vorjahr.', ZIEL: 'Geschätzt: 14 Tage nach dem Rechnungsdatum.' };

/** Dialog: Wie wird diese Rechnung bezahlt? Daneben der Beleg zum Vergleichen */
function Entscheiden({ r, onClose, onFertig, onUeberweisen }: { r: Zeile; onClose: () => void; onFertig: (text: string) => void; onUeberweisen?: (id: number) => void }) {
  const [weg, setWeg] = useState<Weg | null>(r.stand === 'ENTSCHEIDEN' ? r.vorschlag?.weg ?? null : r.stand === 'NICHTS' ? 'NICHTS' : r.weg);
  const [betrag, setBetrag] = useState(betragText(r.betrag));
  const [termin, setTermin] = useState(r.weg === 'LASTSCHRIFT' ? r.termin ?? '' : '');
  const [grund, setGrund] = useState('');
  const [merken, setMerken] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [ki, setKi] = useState(false);
  const [kiText, setKiText] = useState<string | null>(null);
  const [liest, setLiest] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [versucht, setVersucht] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const klein = useKlein(BREITE.tablet);
  const { blobUrl, error: pdfFehler } = usePdf(`${Z}/rechnungen/${r.id}/pdf`);
  const name = r.absender || 'diesen Absender';

  useEffect(() => {
    api.get<Detail>(`${Z}/offene-rechnungen/${r.id}`).then((d) => { setDetail(d); setTermin((t) => t || d.abbuchung || ''); }).catch((e) => setError(fehlerText(e)));
    api.get<{ ki: boolean }>(`${Z}/ueberweisung/vorgaben`).then((v) => setKi(v.ki)).catch((e) => setError(fehlerText(e)));
  }, [r.id]);

  const zahl = zahlLesen(betrag);
  const fehlt = { betrag: !zahl || zahl <= 0, termin: !/^\d{4}-\d{2}-\d{2}$/.test(termin) };
  const zustand = (x: boolean) => (versucht && x ? 'Negative' : 'None');

  async function senden(w: Weg | 'BEZAHLT' | 'OFFEN') {
    setVersucht(true); setError(null);
    if (w === 'LASTSCHRIFT' && (fehlt.betrag || fehlt.termin)) { setError('Bitte den erwarteten Betrag und den Tag der Abbuchung angeben.'); return; }
    setBusy(w);
    try {
      const a = await api.post<{ text: string }>(`${Z}/offene-rechnungen/${r.id}`, {
        weg: w, merken, grund: grund.trim() || null, betrag: w === 'LASTSCHRIFT' ? Math.round(zahl! * 100) / 100 : null, termin: w === 'LASTSCHRIFT' ? termin : null,
      });
      if (w === 'UEBERWEISUNG' && onUeberweisen) onUeberweisen(r.id); else onFertig(a.text);
    } catch (e) { setError(fehlerText(e)); } finally { setBusy(null); }
  }
  async function mitKi() {
    setLiest(true); setError(null);
    try {
      const a = await api.post<{ weg?: Weg | null; faellig?: string | null; daten: { betrag: number | null } }>(`${Z}/rechnungen/${r.id}/ki`);
      if (a.weg) setWeg(a.weg);
      if (a.faellig) setTermin(a.faellig);
      if (a.daten.betrag !== null) setBetrag(betragText(a.daten.betrag));
      setKiText(a.weg ? `Die KI liest: ${WEG[a.weg]}. Bitte mit dem Beleg vergleichen.` : 'Auch die KI hat keine Zahlungsart gefunden. Bitte selbst wählen.');
    } catch (e) { setError(fehlerText(e)); } finally { setLiest(false); }
  }

  const gleich = detail && detail.zahlungen.length > 1 && detail.zahlungen.every((z) => z.betrag === detail.zahlungen[0].betrag);
  const historie = detail?.zahlungen.length
    ? gleich ? `${r.absender}: ${detail.zahlungen.map((z) => dat(z.datum)).join(', ')} jeweils ${eur(detail.zahlungen[0].betrag)}` : `${r.absender}: ${detail.zahlungen.map((z) => `${dat(z.datum)} ${eur(z.betrag)}`).join(', ')}` : null;
  const haupt = weg === 'LASTSCHRIFT' ? (r.weg === 'LASTSCHRIFT' ? 'Merkposten speichern' : 'Merkposten anlegen') : weg === 'UEBERWEISUNG' ? 'Weiter zur Überweisung' : weg === 'NICHTS' ? 'Nichts zu zahlen' : 'Speichern';
  const hinweis = kiText ?? (r.stand === 'ENTSCHEIDEN' ? r.vorschlag?.grund ?? 'Der Beleg nennt keine eindeutige Zahlungsart. Bitte selbst wählen.' : null);
  return (
    <Dialog open headerText={r.absender || r.titel} resizable style={{ width: DIALOG_BREITE.XXL }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!weg || !!busy || liest} loading={!!weg && busy === weg} onClick={() => { void senden(weg!); }}>{haupt}</Button>
              <Button disabled={!!busy || liest} loading={busy === 'BEZAHLT'} onClick={() => { void senden('BEZAHLT'); }}>Schon bezahlt</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="zl-ueb__teilung">
        <div className="zl-ueb__beleg">
          {pdfFehler && <MessageStrip design="Negative" hideCloseButton>{pdfFehler}</MessageStrip>}
          {blobUrl && <PdfAnzeige title="Beleg" src={blobUrl} style={{ width: '100%', height: klein ? '70vh' : '60vh', border: '1px solid var(--sapList_BorderColor)', boxSizing: 'border-box' }} />}
          {!blobUrl && !pdfFehler && <BusyIndicator active />}
        </div>
        <div className="zl-ueb__form">
          {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
          <Text>{`${r.titel}${r.datum ? ` vom ${dat(r.datum)}` : ''}${r.betrag !== null ? `, ${eur(r.betrag)}` : ''}`}</Text>
          {r.stand === 'AUSGEBLIEBEN' && <MessageStrip design="Critical" hideCloseButton>{`Die Abbuchung wurde um den ${dat(r.termin)} erwartet und ist noch keiner Buchung zugeordnet. Bitte die Bankumsätze prüfen oder den Tag ändern.`}</MessageStrip>}
          {r.gebucht && <MessageStrip design="Information" hideCloseButton>Der Beleg hängt schon an einer Buchung. Deine Entscheidung ändert die Buchung nicht.</MessageStrip>}
          {hinweis && <MessageStrip design={r.vorschlag?.weg || kiText ? 'Information' : 'Critical'} hideCloseButton>{hinweis}</MessageStrip>}
          <div className="zl-ueb__feld">
            <Label>Wie wird bezahlt?</Label>
            <SegmentedButton accessibleName="Wie wird bezahlt?" className="zl-or__wege" onSelectionChange={(e) => setWeg((e.detail.selectedItems[0] as HTMLElement).dataset.m as Weg)}>
              {(Object.keys(WEG) as Weg[]).map((w) => <SegmentedButtonItem key={w} data-m={w} selected={weg === w}>{WEG[w]}</SegmentedButtonItem>)}
            </SegmentedButton>
          </div>
          {weg === 'LASTSCHRIFT' && <>
            <div className="zl-ueb__paar">
              <div className="zl-ueb__feld">
                <Label>Erwarteter Betrag in Euro</Label>
                <Input accessibleName="Erwarteter Betrag in Euro" value={betrag} placeholder="0,00" valueState={zustand(fehlt.betrag)} onInput={(e) => setBetrag(e.target.value)} />
              </div>
              <div className="zl-ueb__feld">
                <Label>Abbuchung etwa am</Label>
                <DatePicker accessibleName="Abbuchung etwa am" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={termin} valueState={zustand(fehlt.termin)} onChange={(e) => setTermin(e.detail.value)} />
              </div>
            </div>
            {detail?.herkunft && termin === detail.abbuchung && <Text className="portal-muted portal-small">{HERKUNFT[detail.herkunft]}</Text>}
            <Text className="portal-muted portal-small">Der Merkposten bucht nichts. Kommt die Abbuchung im Bankimport, ist der Beleg schon vorgeschlagen.</Text>
          </>}
          {weg === 'UEBERWEISUNG' && <Text className="portal-muted portal-small">Im nächsten Schritt prüfst du Empfänger, IBAN und Betrag. Bezahlt wird erst nach deiner Freigabe bei der Bank.</Text>}
          {weg === 'NICHTS' && (
            <div className="zl-ueb__feld"><Label>Grund (freiwillig)</Label><Input accessibleName="Grund" value={grund} placeholder="z. B. schon einbehalten, storniert" maxlength={500} onInput={(e) => setGrund(e.target.value)} /></div>
          )}
          {historie && <MessageStrip design="Information" hideCloseButton>{`Frühere Zahlungen an ${historie}.`}</MessageStrip>}
          {weg && r.absender && detail && detail.bekannt !== weg && <CheckBox checked={merken} text={`Für ${name} immer „${WEG[weg]}“ vorschlagen`} wrappingType="Normal" onChange={(e) => setMerken(e.target.checked)} />}
          {weg && detail?.bekannt === weg && <Text className="portal-muted portal-small">{`Für ${name} ist „${WEG[weg]}“ gemerkt.`}</Text>}
          {ki && (
            <div className="zl-ueb__ki">
              <Button icon="ai" loading={liest} disabled={liest || !!busy} onClick={() => { void mitKi(); }}>Mit KI lesen</Button>
              <Text className="portal-muted portal-small">Nur wenn der Beleg schlecht erkannt wurde. Er geht dafür an die KI, jeder Aufruf kostet etwas.</Text>
            </div>
          )}
          {(r.weg === 'LASTSCHRIFT' || r.stand === 'UEBERWEISEN' || (r.gebucht && r.stand === 'NICHTS')) && <Link onClick={() => { void senden('OFFEN'); }}>Entscheidung zurücknehmen</Link>}
        </div>
      </div>
    </Dialog>
  );
}
