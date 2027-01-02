import { useState } from 'react';
import { Button, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FormGrid } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { StandErfassenDialog } from '@core/components/zaehler/StandErfassung';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { HausAuswahl, hausParam, mitHaus } from './haus';
import { TrendDiagramm, type Trend } from '@core/components/zaehler/TrendDiagramm';
import { AuswahlFeld, dat, eur, M, Tabelle } from './util';
import { ADRESSEN, ARTEN } from './ZaehlerErfassen';

interface MZaehler { id: number; bezeichnung: string; nummer: string | null; masseinheit: string; haus: boolean; letzte: { datum: string; stand: number } | null; loeschen: number | null; offen: boolean }
interface Verbrauch { zaehler_id: number; bezeichnung: string; masseinheit: string; trend: Trend | null; vergleich: { bis: string; jahr: number; vorjahr: number | null } | null }
interface Meine {
  heute: string; vorschau: boolean; jahr: number;
  vertraege: { id: number; name: string; einheit: string; beginn: string; ende: string | null }[];
  vertrag: { id: number; name: string; beginn: string; ende: string | null; wohnung: string; anschrift: string };
  zaehler: MZaehler[];
  ablesen: { anzahl: number; stichtag: string; bis: string } | null;
  verbrauch: Verbrauch[];
  nebenkosten: { jahr: number; von: string; bis: string; vorbei: boolean; vorausgezahlt: number; unbestaetigt: number; vereinbart: number; prognose: number | null; freigegeben: boolean }[];
  abrechnungen: { id: number; jahr: number; ergebnis: number; versendet_am: string }[];
}
type Antwort = (Meine & { leer: null }) | { leer: string; vorschau: boolean };

const rund = (v: number) => Math.round(v).toLocaleString('de-DE');
const Text = ({ children }: { children: React.ReactNode }) => <p className="portal-muted" style={{ margin: '0.5rem 0 0' }}>{children}</p>;
const Wert = ({ titel, children }: { titel: string; children: React.ReactNode }) => (
  <div><div className="portal-muted" style={{ fontSize: '0.8rem' }}>{titel}</div><div style={{ fontSize: '1.25rem' }}>{children}</div></div>
);
const WERTE = { display: 'flex', flexWrap: 'wrap', gap: '0.75rem 2rem' } as const;

/**
 * „Meine Wohnung“ (25.12.2026, Torsten): alles, was ein Mieter zu seiner Wohnung wissen und tun kann, auf einer Seite. Der Vermieter
 * öffnet dieselbe Seite als Vorschau aus dem Mietverhältnis (`?vertrag=`).
 */
export const MeineWohnung = mitHaus(MeineWohnungSeite);

function MeineWohnungSeite() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const can = useCan();
  const vertrag = params.get('vertrag'), jahr = params.get('jahr');
  const d = useLoad(() => api.get<Antwort>(`${M}/meine?${new URLSearchParams({ ...(vertrag && { vertrag }), ...(jahr && { jahr }) })}`), [vertrag, jahr]);
  const [ablesen, setAblesen] = useState<MZaehler | null>(null);
  const [weg, setWeg] = useState<MZaehler | null>(null);
  const x = d.data;
  const zurueck = <Button icon="nav-back" design="Transparent" onClick={() => navigate('/miete/haus?tab=mieter')}>Mieter</Button>;
  if (d.error || !x || x.leer !== null) {
    return <AppPage title="Meine Wohnung" actions={<>{x?.vorschau && zurueck}<HausAuswahl /></>}>
      {(d.error || x?.leer) && <MessageStrip design={d.error ? 'Negative' : 'Information'} hideCloseButton>{d.error ?? x?.leer}</MessageStrip>}
      {!d.error && !x && <p className="portal-muted" role="status">Wird geladen …</p>}
    </AppPage>;
  }
  const darfAblesen = !x.vorschau && (can('miete.ablesung:edit') || can('miete.zaehler:edit'));
  const setze = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); if (k === 'vertrag') p.delete('jahr'); setParams(p, { replace: true }); };
  const erster = x.zaehler.find((z) => z.offen);
  return (
    <AppPage title="Meine Wohnung" subtitle={`${x.vertrag.wohnung}, ${x.vertrag.anschrift} · ${x.vertrag.name}`} actions={<>{x.vorschau && zurueck}{!x.vorschau && <HausAuswahl />}</>}>
      {x.vorschau && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '1rem' }}>Vorschau: So sieht {x.vertrag.name} die eigene Wohnung im Portal.</MessageStrip>}
      {x.vertraege.length > 1 && !x.vorschau && <FormGrid><AuswahlFeld label="Mietverhältnis" value={x.vertrag.id} onChange={(id) => setze('vertrag', id ? String(id) : null)}
        optionen={x.vertraege.map((v) => ({ key: v.id, text: `${v.einheit}, ${dat(v.beginn)} – ${v.ende ? dat(v.ende) : 'heute'}` }))} /></FormGrid>}

      {x.ablesen && <Section title="Zählerstände zum Jahreswechsel" status={<ObjectStatus state="Critical">{x.ablesen.anzahl === 1 ? '1 Zähler offen' : `${x.ablesen.anzahl} Zähler offen`}</ObjectStatus>}>
        <p style={{ margin: '0 0 0.75rem' }}>{!darfAblesen && !x.vorschau ? `Zum ${dat(x.ablesen.stichtag)} fehlt noch ein Stand. Dein Vermieter liest ab.`
          : x.heute > x.ablesen.bis ? `Zum ${dat(x.ablesen.stichtag)} fehlt noch ein Stand. Lies jetzt ab, das Portal rechnet auf den Jahreswechsel zurück.`
            : `Lies bis zum ${dat(x.ablesen.bis)} ab, am besten am ${dat(x.ablesen.stichtag)}. Dann stimmt deine Abrechnung genau.`}</p>
        {darfAblesen && erster && <Button design="Emphasized" icon="measure" onClick={() => setAblesen(erster)}>{erster.bezeichnung} ablesen</Button>}
      </Section>}

      <VerbrauchTeil x={x} jahrWaehlen={(j) => setze('jahr', String(j))} />

      <Section title="Meine Zähler" flush>
        <Tabelle schluessel={(z) => z.id} zeilen={x.zaehler} leer="Zu deiner Wohnung gibt es keine Zähler" spalten={[
          { titel: 'Zähler', wert: (z) => <>{z.bezeichnung}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{z.haus ? 'gemeinsamer Zähler des Hauses' : z.nummer ? `Nr. ${z.nummer}` : ''}</div></> },
          { titel: 'Stand', rechts: true, wert: (z) => (z.letzte ? <>{z.letzte.stand.toLocaleString('de-DE', { maximumFractionDigits: 3 })} {z.masseinheit}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{dat(z.letzte.datum)}</div></> : <span className="portal-muted">noch keiner</span>) },
          ...(darfAblesen ? [{ titel: '', rechts: true, wert: (z: MZaehler) => !z.haus && <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
            {z.loeschen !== null && <Button icon="delete" design="Transparent" tooltip="Letzten Stand löschen" accessibleName={`Letzten Stand von ${z.bezeichnung} löschen`} onClick={() => setWeg(z)} />}
            <Button accessibleName={`${z.bezeichnung} ablesen`} onClick={() => setAblesen(z)}>Ablesen</Button></span> }] : []),
        ]} />
      </Section>

      {x.nebenkosten.map((n) => <Nebenkosten key={n.jahr} n={n} vorschau={x.vorschau} />)}

      <Section title="Meine Abrechnungen" flush>
        <Tabelle schluessel={(a) => a.id} zeilen={x.abrechnungen} leer="Hier erscheint deine Nebenkostenabrechnung, sobald sie verschickt ist" spalten={[
          { titel: 'Jahr', wert: (a) => <>{a.jahr}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>verschickt am {dat(a.versendet_am)}</div></> },
          { titel: 'Ergebnis', wert: (a) => (a.ergebnis > 0.005 ? <ObjectStatus state="Critical">Nachzahlung {eur(a.ergebnis)}</ObjectStatus> : a.ergebnis < -0.005 ? <ObjectStatus state="Positive">Guthaben {eur(-a.ergebnis)}</ObjectStatus> : 'ausgeglichen') },
          { titel: '', rechts: true, wert: (a) => <Button icon="pdf-attachment" accessibleName={`Abrechnung ${a.jahr} öffnen`} onClick={() => window.open(`${M}/abrechnungen/${a.id}/pdf?${hausParam()}`, '_blank')}>PDF</Button> },
        ]} />
      </Section>

      {weg?.letzte && <ConfirmDialog open danger title="Letzten Stand löschen" confirmText="Löschen" onCancel={() => setWeg(null)}
        text={`${weg.bezeichnung}: ${weg.letzte.stand.toLocaleString('de-DE', { maximumFractionDigits: 3 })} ${weg.masseinheit} vom ${dat(weg.letzte.datum)} löschen? Danach erfasst du den richtigen Stand neu.`}
        onConfirm={() => { setWeg(null); void api.del(`${M}/ablesungen/${weg.loeschen}`, { reason: 'Vom Mieter selbst korrigiert' }).then(() => { toast('Stand gelöscht'); d.reload(); }, (e: Error) => toast(e.message, 6000)); }} />}
      {ablesen && <StandErfassenDialog zaehler={x.zaehler.filter((z) => !z.haus).map((z) => ({ id: z.id, titel: z.bezeichnung, ort: x.vertrag.wohnung, geraetNr: z.nummer, einheit: z.masseinheit, aktiv: true, letzte: z.letzte }))}
        zaehlerId={ablesen.id} adressen={ADRESSEN} arten={ARTEN} onClose={() => setAblesen(null)} onGespeichert={() => { setAblesen(null); d.reload(); }} />}
    </AppPage>
  );
}

function VerbrauchTeil({ x, jahrWaehlen }: { x: Meine; jahrWaehlen: (j: number) => void }) {
  const [id, setId] = useState<number | null>(null);
  const v = x.verbrauch.find((y) => y.zaehler_id === id) ?? x.verbrauch.find((y) => y.trend) ?? x.verbrauch[0];
  if (!v) return null;
  const g = v.vergleich, diff = g?.vorjahr ? Math.round((g.jahr / g.vorjahr - 1) * 100) : null;
  const von = +x.vertrag.beginn.slice(0, 4), bis = Math.min(+x.heute.slice(0, 4), x.vertrag.ende ? +x.vertrag.ende.slice(0, 4) : 9999);
  return (
    <Section title={`Mein Verbrauch ${x.jahr}`} actions={<>
      <Button icon="slim-arrow-left" design="Transparent" tooltip="Jahr davor" accessibleName="Jahr davor" disabled={x.jahr <= von} onClick={() => jahrWaehlen(x.jahr - 1)} />
      <Button icon="slim-arrow-right" design="Transparent" tooltip="Jahr danach" accessibleName="Jahr danach" disabled={x.jahr >= bis} onClick={() => jahrWaehlen(x.jahr + 1)} />
    </>}>
      {x.verbrauch.length > 1 && <SegmentedButton accessibleName="Zähler" style={{ marginBottom: '0.75rem' }} onSelectionChange={(e) => setId(Number((e.detail.selectedItems[0] as HTMLElement).dataset.id))}>
        {x.verbrauch.map((y) => <SegmentedButtonItem key={y.zaehler_id} data-id={y.zaehler_id} selected={y.zaehler_id === v.zaehler_id}>{y.bezeichnung}</SegmentedButtonItem>)}
      </SegmentedButton>}
      {g && <div style={WERTE}>
        <Wert titel={`${x.jahr} bis ${dat(g.bis)}`}>{rund(g.jahr)} {v.masseinheit}</Wert>
        {diff !== null && <Wert titel={`gegenüber derselben Zeit ${x.jahr - 1}`}>{diff > 0 ? '+' : diff < 0 ? '−' : '±'}{Math.abs(diff)} %</Wert>}
      </div>}
      {v.trend ? <TrendDiagramm trend={v.trend} einheit={v.masseinheit} einfach /> : !g && <Text>Für {x.jahr} gibt es noch zu wenige Zählerstände. Ab zwei Ablesungen siehst du hier deinen Verbrauch.</Text>}
      <Text>Zwischen zwei Ablesungen schätzt das Portal die Monate. Je öfter du abliest, desto genauer wird das Bild, zum Beispiel einmal im Monat.</Text>
    </Section>
  );
}

/** Schätzung auf 10 € gerundet, unter 5 € genau */
const etwa = (v: number) => (Math.abs(v) < 5 ? eur(v) : `${(Math.round(v / 10) * 10).toLocaleString('de-DE')} €`);

function Nebenkosten({ n, vorschau }: { n: Meine['nebenkosten'][number]; vorschau: boolean }) {
  const offen = n.prognose === null ? 0 : Math.round((n.prognose - (n.vorbei ? n.vorausgezahlt : n.vereinbart)) / 10) * 10;
  return (
    <Section title={`Nebenkosten ${n.jahr}`}>
      <div style={WERTE}>
        <Wert titel={n.vorbei ? 'Vorausgezahlt' : 'Bisher vorausgezahlt'}>{eur(n.vorausgezahlt)}</Wert>
        <Wert titel={`Vereinbart bis ${dat(n.bis)}`}>{eur(n.vereinbart)}</Wert>
        {n.prognose !== null && <Wert titel="Kosten voraussichtlich">etwa {etwa(n.prognose)}</Wert>}
        {n.prognose !== null && <Wert titel="Ergebnis voraussichtlich">{offen === 0 ? 'ausgeglichen' : `${offen > 0 ? 'Nachzahlung' : 'Guthaben'} etwa ${etwa(Math.abs(offen))}`}</Wert>}
      </div>
      {n.unbestaetigt > 0.005 && <Text>Davon hat dein Vermieter {eur(n.unbestaetigt)} noch nicht bestätigt.</Text>}
      <Text>{n.vorbei && 'Der Zeitraum ist zu Ende, die Abrechnung ist noch nicht verschickt. '}{n.prognose !== null ? 'Geschätzt aus den bekannten Kosten und deiner letzten Abrechnung. Verbindlich ist nur die Abrechnung.'
        : n.vorbei ? 'Die tatsächlichen Kosten stehen dann darin.' : 'Die tatsächlichen Kosten stehen in deiner Abrechnung nach dem Ende des Zeitraums.'}</Text>
      {vorschau && n.prognose === null && <Text>{n.freigegeben ? 'Voraussichtliche Kosten erscheinen, sobald eine frühere Abrechnung verschickt ist.' : 'Voraussichtliche Kosten zeigst du über die Einstellungen des Hauses (Zahnrad) → „Mieter sehen voraussichtliche Nebenkosten“.'}</Text>}
    </Section>
  );
}
