import { useState, type ReactNode } from 'react';
import { Button, Card, CardHeader, Icon, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ArbeitsvorratBaum, type Aufgabe } from '@core/components/Arbeitsvorrat';
import { DIAGRAMM_RAHMEN } from '@core/components/diagramm';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { eur, JahrAuswahl, M, monatText, summe, Tabelle } from './util';
import { hausPfad, imHaus } from './bereiche';
import { mitHaus, useEigen, useHaus } from './haus';
import { HausNeuDialog } from './HausNeu';
import { BelegEingang } from './BelegEingang';
import { ZaehlerFotos } from './ZaehlerFotos';
import { ZahlungFehltDialog } from './ZahlungFehlt';

interface Monat {
  monat: string; vergangen: boolean; sollMiete: number; sollNk: number; istMiete: number; istNk: number;
  kosten: number; umlagefaehig: number; nichtUmlagefaehig: number; mieteranteil: number; nkSaldo: number; ergebnis: number;
}
interface Offen { vertrag_id: number; nummer: string; name: string; einheit: string; soll: number; ist: number; offen: number; angenommen: number }

const betragStatus = (v: number) => <ObjectStatus state={v < -0.005 ? 'Negative' : v > 0.005 ? 'Positive' : 'None'}>{eur(v)}</ObjectStatus>;

interface HausZahlen { id: number; bezeichnung: string; nutzung: 'vermietet' | 'eigen'; monat: string; soll: number; ist: number; angenommen: number; nkDeckung: number; kostenMonat: number }
interface Automatisch { id: number; haus_id: number; haus: string; name: string; einheit: string; monat: string; datum: string; betrag: number }
interface Cockpit { haeuser: HausZahlen[]; aufgaben: Aufgabe[]; automatisch: Automatisch[] }

/** Was der Knopf am Eintrag tut – nach der Art des offenen Punkts */
const KNOPF: [string, string][] = [['MIETE_OFFEN', 'Mietkonto öffnen'], ['MIETE_ANGENOMMEN', 'Bestätigen'], ['MIETE_ABRECHNUNG', 'Abrechnen'], ['MIETE_NKVERSAND', 'Versenden'], ['MIETE_NKABWEICHUNG', 'Ansehen'], ['MIETE_ABLESUNG', 'Ablesen'], ['MIETE_AUSZUG', 'Ablesen'], ['MIETE_EINZUG', 'Ablesen'], ['MIETE_ZUGRIFF', 'Zuordnen'], ['MIETE_UEBERSCHNEIDUNG', 'Ansehen'], ['MIETE_KAUTION', 'Abrechnen'], ['MIETE_VERSORGUNG_ABLESUNG', 'Ablesen'], ['MIETE_VERSORGUNG', 'Vertrag öffnen'], ['MIETE_VERTRAG', 'Vertrag öffnen'], ['MIETE_BELEGE', 'Erfassen']];

/**
 * „Alle Häuser“ (25.12.2026, als Einstieg seit 26.12.2026): offene Punkte aller Häuser mit direktem Sprung, Zählerfotos und Belege
 * ablegen, je Haus eine Karte und die automatisch gebuchten Mieten.
 */
export const Uebersicht = mitHaus(AlleHaeuser);

function AlleHaeuser() {
  const can = useCan();
  const { neuLaden } = useHaus();
  const navigate = useNavigate();
  const [neu, setNeu] = useState(false);
  return (
    <AppPage title="Alle Häuser" subtitle="Was zu tun ist und wie es steht"
      actions={can('miete.stammdaten:edit') ? <Button icon="add" onClick={() => setNeu(true)}>Weiteres Haus</Button> : undefined}>
      <ZuErledigen />
      {neu && <HausNeuDialog onClose={async (id) => { setNeu(false); if (id) { await neuLaden(); navigate(hausPfad(id, 'haus')); } }} />}
    </AppPage>
  );
}

/** Überblick im Haus: dasselbe für dieses eine Haus */
export function HausUeberblick() {
  const { haus } = useHaus();
  return haus ? <ZuErledigen nurHaus={haus.id} /> : null;
}

function ZuErledigen({ nurHaus }: { nurHaus?: number }) {
  const navigate = useNavigate();
  const can = useCan();
  const alle = useHaus().haeuser;
  const edit = can('miete.zahlungen:edit');
  const d = useLoad(() => api.get<Cockpit>(`${M}/cockpit`), []);
  const [fehlt, setFehlt] = useState<Automatisch | null>(null);
  if (d.error) return <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>;
  if (!d.data) return null;
  // im Haus ohne den Namen des Hauses am Ende des Titels
  const name = ` – ${alle.find((x) => x.id === nurHaus)?.bezeichnung}`;
  const aufgaben = nurHaus ? imHaus(d.data.aufgaben, nurHaus, alle.length).map((a) => (a.titel.endsWith(name) ? { ...a, titel: a.titel.slice(0, -name.length) } : a)) : d.data.aufgaben;
  const haeuser = d.data.haeuser.filter((h) => !nurHaus || h.id === nurHaus);
  const automatisch = d.data.automatisch.filter((x) => !nurHaus || x.haus_id === nurHaus);
  async function erledigen(a: Aufgabe) {
    if (!a.erledigen) return;
    try { const r = await api.post<{ text?: string }>(a.erledigen.url, a.erledigen.body); toast(r.text ?? 'Erledigt.'); } catch (e) { toast((e as Error).message, 6000); }
    d.reload();
  }
  async function bestaetigen(x: Automatisch) {
    try { await api.post(`${M}/zahlungen/bestaetigen`, { ids: [x.id] }); toast('Eingang bestätigt'); d.reload(); } catch (e) { toast((e as Error).message); }
  }
  const h = nurHaus ? haeuser[0] : undefined;
  return (
    <div style={DIAGRAMM_RAHMEN}>
      {!nurHaus && haeuser.length > 0 && <HausKarten haeuser={haeuser} offen={(id) => imHaus(aufgaben, id, alle.length).length} onHaus={(id) => navigate(hausPfad(id))} />}
      {aufgaben.length
        ? <ArbeitsvorratBaum liste={aufgaben} titel="Zu erledigen" flach onOeffnen={(a) => navigate(a.pfad)} onErledigen={erledigen} onNeuLaden={d.reload}
            zusatz={(a) => { const k = KNOPF.find(([art]) => a.key.startsWith(art)); return k ? <Button style={{ marginInlineEnd: '0.5rem' }} onClick={() => navigate(a.pfad)}>{k[1]}</Button> : null; }} />
        : <Section title="Zu erledigen"><p style={{ margin: 0 }}>Nichts offen – alles andere läuft von selbst.</p></Section>}
      <ZaehlerFotos onGesichert={d.reload} />
      {can('miete.kosten:edit') && haeuser.length > 0 && <BelegEingang nurHaus={nurHaus} onGebucht={d.reload} />}
      {h && <Section title="Auf einen Blick"><HausStand h={h} /></Section>}
      {automatisch.length > 0 && <Section title="Automatisch gebucht" flush
        actions={nurHaus ? <Button design="Transparent" onClick={() => navigate(hausPfad(nurHaus, 'einnahmen'))}>Alle Mieteingänge</Button> : undefined}>
        <Tabelle<Automatisch> schluessel={(x) => x.id} zeilen={automatisch} spalten={[
          { titel: 'Mieter', wert: (x) => <>{x.name} ({x.einheit})<div className="portal-muted" style={{ fontSize: '0.8rem' }}>{monatText(x.monat)}{haeuser.length > 1 ? ` · ${x.haus}` : ''}</div></> },
          { titel: 'Miete', rechts: true, wert: (x) => eur(x.betrag) },
          ...(edit ? [{ titel: '', wert: (x: Automatisch) => <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '0.25rem' }}>
            <Button onClick={() => setFehlt(x)}>Zahlung fehlt</Button>
            <Button design="Transparent" icon="accept" tooltip="Eingang bestätigen" onClick={() => bestaetigen(x)} />
          </div> }] : []),
        ]} />
        <p className="portal-muted" style={{ fontSize: '0.8rem', margin: '0.5rem 1rem' }}>
          Das Portal nimmt an, dass die vereinbarte Miete eingegangen ist. Melde nur, wenn eine Zahlung fehlt. Vor der Nebenkostenabrechnung bestätigst du alle zusammen.
        </p>
      </Section>}
      {fehlt && <ZahlungFehltDialog z={fehlt} onClose={(neu) => { setFehlt(null); if (neu) d.reload(); }} />}
    </div>
  );
}

/** je Haus eine Karte mit den Zeilen, die zählen – Klick öffnet das Haus */
function HausKarten({ haeuser, offen, onHaus }: { haeuser: HausZahlen[]; offen: (id: number) => number; onHaus: (id: number) => void }) {
  return (
    <div className="portal-hauskarten">
      {haeuser.map((h) => {
        const n = offen(h.id);
        return (
          <Card key={h.id} accessibleName={h.bezeichnung} header={<CardHeader interactive titleText={h.bezeichnung} subtitleText={h.nutzung === 'eigen' ? 'Selbst bewohnt' : 'Vermietet'}
            avatar={<Icon name={h.nutzung === 'eigen' ? 'home' : 'building'} />} additionalText={n ? `${n} offen` : undefined} onClick={() => onHaus(h.id)} />}>
            {/* der Kopf ist der Knopf (Tastatur, Vorlesen); die Zahlen darunter reagieren auf Klick und Tipp genauso */}
            <div className="portal-hauskarten__stand" onClick={() => onHaus(h.id)}><HausStand h={h} /></div>
          </Card>
        );
      })}
    </div>
  );
}

function HausStand({ h }: { h: HausZahlen }) {
  const zeilen: [string, ReactNode][] = [
    ...(h.nutzung !== 'eigen' && h.soll ? [[`Miete ${monatText(h.monat)}`, <MieteStatus key="m" h={h} />], ['Deckung Nebenkosten', betragStatus(h.nkDeckung)]] as [string, ReactNode][] : []),
    ['Kosten je Monat (Ø)', eur(h.kostenMonat)],
  ];
  return <dl className="portal-hausstand">{zeilen.map(([t, w]) => <div key={t}><dt>{t}</dt><dd>{w}</dd></div>)}</dl>;
}

function MieteStatus({ h }: { h: HausZahlen }) {
  if (h.ist < h.soll - 0.005) return <ObjectStatus state={h.ist > 0 || new Date().getDate() >= 6 ? 'Critical' : 'None'}>{h.ist > 0 ? `${eur(h.soll - h.ist)} offen` : 'noch offen'}</ObjectStatus>;
  return h.angenommen > 0 ? <ObjectStatus state="Information">angenommen</ObjectStatus> : <ObjectStatus state="Positive">eingegangen</ObjectStatus>;
}

/**
 * Monatsübersicht: Mieteinnahmen getrennt nach Kaltmiete und Nebenkosten-Abschlag, gegenübergestellt den laufenden
 * Kosten (zeitanteilig nach Leistungszeitraum). „NK-Deckung“ = Abschläge der Mieter minus ihr Anteil an den umlagefähigen Kosten.
 */
export function JahrInZahlen() {
  const eigen = useEigen();
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const d = useLoad(() => api.get<{ monate: Monat[]; offen: Offen[] }>(`${M}/uebersicht?jahr=${jahr}`), [jahr]);
  const ms = d.data?.monate ?? [];
  const sum = (f: (m: Monat) => number) => ms.reduce((s, m) => s + f(m), 0);
  const nkSaldo = sum((m) => m.nkSaldo);
  const offen = (d.data?.offen ?? []).reduce((s, o) => s + o.offen, 0);

  return (
    <>
      <div style={{ margin: '0.5rem 0 1rem' }}>{eigen ? <Filters>
        <Filter label="Jahr"><JahrAuswahl jahr={jahr} onChange={setJahr} /></Filter>
        <HeaderKpi label="Kosten gesamt" value={eur(sum((m) => m.kosten))} />
        <HeaderKpi label="Kosten je Monat (Ø bisher)" value={eur(sum((m) => (m.vergangen ? m.kosten : 0)) / Math.max(1, ms.filter((m) => m.vergangen).length))} />
      </Filters> : <Filters>
        <Filter label="Jahr"><JahrAuswahl jahr={jahr} onChange={setJahr} /></Filter>
        <HeaderKpi label="Kaltmiete (Ist)" value={eur(sum((m) => m.istMiete))} />
        <HeaderKpi label="NK-Abschläge (Ist)" value={eur(sum((m) => m.istNk))} />
        <HeaderKpi label="Kosten gesamt" value={eur(sum((m) => m.kosten))} />
        <HeaderKpi label="NK-Deckung" value={eur(nkSaldo)} state={nkSaldo < 0 ? 'Negative' : 'Positive'} />
        <HeaderKpi label="Offene Mieten" value={eur(offen)} state={offen > 0.005 ? 'Critical' : 'None'} />
      </Filters>}</div>
      {d.error && <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>}
      {eigen ? <Section title="Monate" flush>
        <Tabelle<Monat> schluessel={(m) => m.monat} zeilen={ms} spalten={[
          { titel: 'Monat', fest: true, wert: (m) => monatText(m.monat), summe: () => 'Summe' },
          { titel: 'Kosten', rechts: true, wert: (m) => eur(m.kosten), summe: summe((m) => m.kosten) },
        ]} />
      </Section> : <>
      <Section title="Monate" flush>
        <Tabelle<Monat> schluessel={(m) => m.monat} zeilen={ms} spalten={[
          { titel: 'Monat', fest: true, wert: (m) => monatText(m.monat), summe: () => 'Summe' },
          { titel: 'Kaltmiete Soll', rechts: true, wert: (m) => eur(m.sollMiete), summe: summe((m) => m.sollMiete) },
          { titel: 'Kaltmiete Ist', rechts: true, wert: (m) => eur(m.istMiete), summe: summe((m) => m.istMiete) },
          { titel: 'NK-Abschlag Soll', rechts: true, wert: (m) => eur(m.sollNk), summe: summe((m) => m.sollNk) },
          { titel: 'NK-Abschlag Ist', rechts: true, wert: (m) => eur(m.istNk), summe: summe((m) => m.istNk) },
          { titel: 'Kosten umlagefähig', rechts: true, wert: (m) => eur(m.umlagefaehig), summe: summe((m) => m.umlagefaehig) },
          { titel: 'davon Mieter', rechts: true, wert: (m) => eur(m.mieteranteil), summe: summe((m) => m.mieteranteil) },
          { titel: 'NK-Deckung', rechts: true, wert: (m) => betragStatus(m.nkSaldo), summe: (z) => betragStatus(z.reduce((s, m) => s + m.nkSaldo, 0)) },
          { titel: 'nicht umlagefähig', rechts: true, wert: (m) => eur(m.nichtUmlagefaehig), summe: summe((m) => m.nichtUmlagefaehig) },
          { titel: 'Ergebnis', rechts: true, wert: (m) => betragStatus(m.ergebnis), summe: (z) => betragStatus(z.reduce((s, m) => s + m.ergebnis, 0)) },
        ]} />
      </Section>
      <Section title="Mietkonto je Mietverhältnis" flush>
        <Tabelle<Offen> schluessel={(o) => o.vertrag_id} zeilen={d.data?.offen ?? []} leer="Keine Mietverhältnisse in diesem Jahr" spalten={[
          { titel: 'Mieter', wert: (o) => `${o.name} (${o.einheit})` },
          { titel: 'Soll bis heute', rechts: true, wert: (o) => eur(o.soll) },
          { titel: 'Gezahlt', rechts: true, wert: (o) => <>{eur(o.ist)}{o.angenommen > 0 && <div className="portal-muted" style={{ fontSize: '0.8rem' }}>davon angenommen {eur(o.angenommen)}</div>}</> },
          { titel: 'Offen', rechts: true, wert: (o) => <ObjectStatus state={o.offen > 0.005 ? 'Critical' : o.offen < -0.005 ? 'Information' : 'Positive'}>{o.offen < -0.005 ? `Überzahlt ${eur(-o.offen)}` : eur(o.offen)}</ObjectStatus> },
        ]} />
      </Section>
      </>}
      <p className="portal-muted" style={{ fontSize: '0.8rem' }}>
        Kosten mit Leistungszeitraum (z. B. Jahresbescheid Grundsteuer, Versicherung) werden tageweise auf die Monate verteilt, Belege ohne Zeitraum zählen im Monat des Belegdatums.
        {!eigen && <>„davon Mieter“ ist der Anteil der vermieteten Wohnungen nach den Verteilerschlüsseln; der Rest (Eigennutzung, Leerstand) bleibt beim Vermieter.</>}
        {eigen && 'Versorgungsverträge zählen mit ihren aus den Ablesungen berechneten Kosten.'}
      </p>
    </>
  );
}
