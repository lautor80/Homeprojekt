import { useMemo, useState, type ReactNode } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, DatePicker, Icon, Input, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { useEinstellung } from '@core/benutzerEinstellungen';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { MasterDetail } from '@core/components/MasterDetail';
import { download } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { heute } from '@core/datum';
import { einstellungLink } from '@core/einstellungen';
import { useKlein } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import type { Vorgang, VorgaengeDaten } from '../../server/zahlung/vorgaenge';
import { NaechsterSchritt } from '../halle/neu/NaechsterSchritt';
import { dat, eur } from '../util';
import { AnsichtKnopf } from './AnsichtKnopf';
import { Auswertung } from './Auswertung';
import { OZ } from './JetztBezahlen';
import { KontaktBlock } from './KontaktBlock';
import { VorkasseBestaetigenDialog, vorkasseBestaetigen } from './OnlineListen';
import { GRUPPE_TEXT, KACHELN, ZEITRAEUME, filtern, kachelZahlen, linkUebersetzen, zeitraum, type Gruppe, type Kachel, type ZeitraumKey } from './regeln';
import { ZahlungenBisher } from './Zahlungen';
import { ZahlungsauswertungBisher } from './Zahlungsauswertung';
import './onlinezahlungen.css';

/**
 * App „Onlinezahlungen“ (Finanzen → Onlinezahlungen, 29.12.2026): fasst „Zahlungen“ und „Zahlungsauswertung“ zusammen. Entwürfe in
 * den Projektdateien Konzepte/zahlungen-vereinheitlichen, Doku docs/tco/zahlungen.md.
 *  - Reiter „Zahlungen“: eine Liste für Kartenleser, Online-Zahlungen und Vorkasse. Kacheln sagen, was zu tun ist; rechts der nächste
 *    Schritt und der Weg des Geldes (Server: zahlung/vorgaenge.ts).
 *  - Reiter „Auswertung“ (?tab=auswertung): Auswertung.tsx, eigenes Recht.
 * Die bisherige Ansicht bleibt über „Bisherige Ansicht“ erreichbar (Einstellung zahlung.ansicht je Benutzer).
 */
export function Onlinezahlungen() {
  const can = useCan();
  const bisher = useEinstellung('zahlung.ansicht') === 'bisher';
  const [params, setParams] = useSearchParams();
  const darfListe = can('tco.onlinezahlung:display'), darfAuswertung = can('tco.onlinezahlung:auswertung');
  if (bisher) return darfListe && !(darfAuswertung && params.get('tab') === 'auswertung') ? <ZahlungenBisher /> : <ZahlungsauswertungBisher />;
  const tab = darfAuswertung && (!darfListe || params.get('tab') === 'auswertung') ? 'auswertung' : 'zahlungen';
  const reiter = darfListe && darfAuswertung ? (
    <SegmentedButton accessibleName="Bereich" onSelectionChange={(e) => setParams((e.detail.selectedItems[0] as HTMLElement).dataset.key === 'auswertung' ? { tab: 'auswertung' } : {})}>
      <SegmentedButtonItem data-key="zahlungen" selected={tab === 'zahlungen'}>Zahlungen</SegmentedButtonItem>
      <SegmentedButtonItem data-key="auswertung" selected={tab === 'auswertung'}>Auswertung</SegmentedButtonItem>
    </SegmentedButton>
  ) : null;
  return tab === 'auswertung' ? <Auswertung reiter={reiter} darfListe={darfListe} /> : <Liste reiter={reiter} />;
}

/** /tco/zahlungsauswertung: Lesezeichen und Verweise auf die frühere App führen in den Reiter „Auswertung“ */
export function Zahlungsauswertung() {
  return useEinstellung('zahlung.ansicht') === 'bisher' ? <ZahlungsauswertungBisher /> : <Navigate to="/tco/zahlungen?tab=auswertung" replace />;
}

const STATE: Record<Vorgang['stand'], 'None' | 'Positive' | 'Information' | 'Critical'> = {
  KLAEREN: 'Critical', WARTET: 'Information', UNTERWEGS: 'Information', FERTIG: 'Positive', NICHT_BEZAHLT: 'None',
};
const wannText = (v: Vorgang) => `${v.tag ? dat(v.tag) : '–'}${v.zeitpunkt ? ` ${new Date(v.zeitpunkt).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}` : ''}`;

function Liste({ reiter }: { reiter: ReactNode }) {
  const can = useCan();
  const klein = useKlein(1024);
  const [params, setParams] = useSearchParams();
  const link = useMemo(() => linkUebersetzen(params), [params]);
  const [kachel, setKachel] = useState<Kachel>(link.kachel);
  const [zeit, setZeit] = useState<ZeitraumKey>(link.zeit);
  const [eigen, setEigen] = useState(link.eigen ?? zeitraum('30', heute()));
  const [gruppe, setGruppe] = useState<Gruppe | ''>(link.gruppe);
  const [suche, setSuche] = useState('');
  const [auchNicht, setAuchNicht] = useState(false);
  const [wahl, setWahl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const z = zeit === 'eigen' ? eigen : zeitraum(zeit, heute());
  const { data, error: ladeFehler, loading, reload } = useLoad(() => api.get<VorgaengeDaten & { admin: boolean }>(`${OZ}/vorgaenge?von=${z.von}&bis=${z.bis}`), [z.von, z.bis]);

  const alle = useMemo(() => data?.vorgaenge ?? [], [data]);
  const zahlen = useMemo(() => kachelZahlen(alle, z, gruppe), [alle, z.von, z.bis, gruppe]); // eslint-disable-line react-hooks/exhaustive-deps
  const zeilen = useMemo(() => filtern(alle, { kachel, von: z.von, bis: z.bis, gruppe, suche, auchNicht }), [alle, kachel, z.von, z.bis, gruppe, suche, auchNicht]);
  // am Rechner steht rechts immer ein Vorgang, auf Handy und Tablet erst nach dem Antippen
  const aktiv = zeilen.find((v) => v.id === wahl) ?? (klein ? null : zeilen[0] ?? null);

  async function lauf(fn: () => Promise<{ text?: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 7000); await reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const kachelWaehlen = (k: Kachel) => { setKachel(k); setWahl(null); if ([...params.keys()].length) setParams({}, { replace: true }); };

  const columns = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    { Header: 'Wann', id: 'wann', accessor: (r: Record<string, any>) => `${r.tag ?? ''} ${r.zeitpunkt ?? ''}`, width: 130, Cell: ({ row }: Cell) => wannText(row.original as Vorgang) },
    { Header: 'Betrag', accessor: 'betrag', width: 90, hAlign: 'End', Cell: ({ value }: Cell) => <b>{eur(value as number)}</b> },
    { Header: 'Wofür', id: 'wofuer', accessor: (r: Record<string, any>) => `${r.titel} ${r.info}`, minWidth: 165, Cell: ({ row }: Cell) => {
      const v = row.original as Vorgang;
      return <span className="portal-oz__wofuer" title={[v.titel, v.info].filter(Boolean).join(' · ')}><b>{v.titel}</b>{v.info && <span className="portal-small portal-muted">{v.info}</span>}</span>;
    } },
    { Header: 'Weg', accessor: 'weg', width: 120 },
    { Header: 'Stand', accessor: 'stand_text', width: 145, Cell: ({ row }: Cell) => { const v = row.original as Vorgang; return <ObjectStatus state={STATE[v.stand]}>{v.stand_text}</ObjectStatus>; } },
  ], []);
  const k = KACHELN.find((x) => x.key === kachel)!;
  const s = data?.summen;

  return (
    <AppPage title="Onlinezahlungen" subtitle="Online, Kartenleser und PayPal: klären, verfolgen, auswerten"
             actions={<>
               {data?.eingerichtet && <Button icon="download-from-cloud" disabled={loading || busy} onClick={() => lauf(() => api.post(`${OZ}/alle/abholen`, z))}
                                              tooltip={`${data.abholung ? `Zuletzt abgeholt: ${new Date(data.abholung.am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' })}. ` : ''}Holt den gewählten Zeitraum jetzt; sonst stündlich.`}>Von SumUp abholen</Button>}
               <Button icon="excel-attachment" disabled={!data} tooltip="Alle Zahlungen des Zeitraums als CSV-Datei (Excel)"
                       onClick={() => { download(`${OZ}/alle.csv?von=${z.von}&bis=${z.bis}`, `onlinezahlungen-${z.von}-${z.bis}.csv`).catch((e) => setError((e as Error).message)); }}>CSV-Export</Button>
               <AnsichtKnopf nach="bisher" />
             </>}>
      <div className="portal-oz">
        <div className="portal-oz__leiste">
          {reiter}<span className="portal-oz__luft" />
          <label className="portal-oz__feld"><span className="portal-muted">Zeitraum</span>
            <Select accessibleName="Zeitraum" onChange={(e) => setZeit((e.detail.selectedOption as HTMLElement).dataset.k as ZeitraumKey)}>
              {ZEITRAEUME.map((x) => <Option key={x.key} data-k={x.key} selected={x.key === zeit}>{x.text}</Option>)}
            </Select></label>
          {zeit === 'eigen' && <>
            <DatePicker accessibleName="Von" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={eigen.von} onChange={(e) => e.detail.valid && e.detail.value && setEigen({ ...eigen, von: e.detail.value })} />
            <DatePicker accessibleName="Bis" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={eigen.bis} onChange={(e) => e.detail.valid && e.detail.value && setEigen({ ...eigen, bis: e.detail.value })} />
          </>}
          <GruppeWahl wert={gruppe} onWahl={setGruppe} />
        </div>
        <div className="portal-rv__vorrat">
          <div className="portal-rv__kacheln" role="tablist" aria-label="Was ist zu tun?">
            {KACHELN.map((x) => {
              const n = zahlen[x.key];
              return (
                <button key={x.key} type="button" role="tab" aria-selected={x.key === kachel}
                        className={`portal-rv__kachel portal-rv__kachel--${x.key}${x.key === kachel ? ' portal-rv__kachel--an' : ''}${data && !n.anzahl ? ' portal-rv__kachel--leer' : ''}`} onClick={() => kachelWaehlen(x.key)}>
                  <b>{data ? n.anzahl : '…'}</b>
                  <span>{x.text}{!n.anzahl ? '' : x.key === 'klaeren' ? ` · seit ${dat(n.seit).slice(0, 6)}` : ` · ${eur(n.betrag)}`}</span>
                </button>
              );
            })}
          </div>
          <Input className="portal-rv__suche" icon={<span />} placeholder="Name, Betrag oder Beleg" accessibleName="Zahlung suchen" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} />
        </div>
        {(error || ladeFehler) && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error ?? ladeFehler}</MessageStrip>}
        {data?.hinweis && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{data.hinweis}</MessageStrip>}
        {!data ? !ladeFehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
          <MasterDetail onBack={() => setWahl(null)} emptyTitle={zeilen.length ? 'Nichts ausgewählt' : 'Nichts zu tun'} emptyText={zeilen.length ? 'Eine Zahlung antippen.' : 'Hier steht gerade keine Zahlung.'}
            master={
              <Section title={k.text} count={zeilen.length} flush
                       actions={kachel === 'alle' ? <CheckBox text="auch nicht bezahlte" checked={auchNicht} onChange={(e) => setAuchNicht(e.target.checked)} /> : <span className="portal-small portal-muted">immer alle, egal welcher Zeitraum</span>}>
                {kachel === 'alle' && s && !gruppe && !suche && (
                  <div className="portal-small" style={{ padding: '0.625rem 1rem' }}>
                    Halle <b>{eur(s.halle)}</b> · Theke <b>{eur(s.theke)}</b> · Sonstige <b>{eur(s.sonstige)}</b> · erstattet <b>{eur(s.erstattet)}</b> · Gebühren <b>{eur(s.gebuehren)}</b>
                  </div>
                )}
                <ResponsiveTable columns={columns} data={zeilen} titelSpalten={2} minRows={1} visibleRows={Math.min(Math.max(zeilen.length, 1), 12)} ansichtId="tco.onlinezahlungen"
                                 withRowHighlight highlightField={(r: Record<string, any>) => (r.id === aktiv?.id ? 'Information' : r.stand === 'KLAEREN' ? 'Critical' : 'None')}
                                 onRowClick={(e) => setWahl((e.detail.row as unknown as { original: Vorgang }).original.id)}
                                 noDataText={suche ? 'Keine Zahlung passt zur Suche.' : kachel === 'klaeren' ? 'Alles geklärt.' : 'Keine Zahlung.'} />
              </Section>
            }
            detail={aktiv && <Einzelheiten key={aktiv.id} v={aktiv} admin={data.admin} busy={busy} lauf={lauf} />} />
        )}
        {can('tco.onlinezahlung:admin') && <p className="portal-small portal-muted">Einrichten: <Link href={einstellungLink('tco', 'onlinezahlung')}>Einstellungen → Online-Zahlung</Link></p>}
      </div>
    </AppPage>
  );
}

export function GruppeWahl({ wert, onWahl }: { wert: Gruppe | ''; onWahl: (g: Gruppe | '') => void }) {
  return (
    <label className="portal-oz__feld"><span className="portal-muted">Wofür</span>
      <Select accessibleName="Wofür" onChange={(e) => onWahl(((e.detail.selectedOption as HTMLElement).dataset.g ?? '') as Gruppe | '')}>
        <Option data-g="" selected={!wert}>Alle</Option>
        {(Object.keys(GRUPPE_TEXT) as Gruppe[]).map((g) => <Option key={g} data-g={g} selected={wert === g}>{GRUPPE_TEXT[g]}</Option>)}
      </Select></label>
  );
}

const WEG_ICON = { ok: 'sys-enter-2', fehlt: 'alert', offen: 'circle-task' } as const;

function Einzelheiten({ v, admin, busy, lauf }: { v: Vorgang; admin: boolean; busy: boolean; lauf: (fn: () => Promise<{ text?: string }>) => Promise<void> }) {
  const can = useCan();
  const [kandidat, setKandidat] = useState(0);
  const [abhaken, setAbhaken] = useState(false);
  const [bestaetigen, setBestaetigen] = useState(false);
  const k = v.kandidaten[kandidat];
  const zuordnen = admin && k;
  const knoepfe = [
    zuordnen && <Button key="z" design="Emphasized" disabled={busy} onClick={() => lauf(() => api.post(`${OZ}/klaerung/zuordnen`, { zeile: k.zeile, beleg: k.beleg }))}>Zuordnen</Button>,
    admin && v.oz?.verbuchen && <Button key="v" design="Emphasized" disabled={busy} onClick={() => lauf(() => api.post(`${OZ}/${v.oz!.id}/verbuchen`, {}))}>Erneut verbuchen</Button>,
    v.oz?.pruefen && <Button key="p" icon="refresh" disabled={busy} tooltip="Stand jetzt beim Anbieter abfragen" onClick={() => lauf(() => api.post(`${OZ}/${v.oz!.id}/pruefen`, {}))}>Prüfen</Button>,
    admin && v.vorkasse && <Button key="b" icon="accept" disabled={busy} onClick={() => setBestaetigen(true)}>Zahlungseingang bestätigen</Button>,
    admin && v.oz?.geklaert && <Button key="g" icon="accept" disabled={busy} onClick={() => lauf(() => api.post(`${OZ}/${v.oz!.id}/geklaert`, {}))}>Geklärt</Button>,
    v.stand === 'KLAEREN' && v.gruppe === 'theke' && !k && v.beleg && can('tco.verzehr:display') && <Button key="vb" onClick={() => window.location.assign('/tco/verzehrbuch')}>Verzehrbuch</Button>,
    v.stand === 'KLAEREN' && v.gruppe === 'theke' && !k && !v.beleg && v.betrag > 0 && v.weg === 'Kartenterminal' && can('tco.verzehr:theke') && <Button key="th" onClick={() => window.location.assign('/tco/theke')}>Zur Theke</Button>,
    admin && v.abhaken && <Button key="a" disabled={busy} onClick={() => setAbhaken(true)}>Erledigt …</Button>,
    admin && v.klaerung && <Button key="r" icon="undo" disabled={busy} onClick={() => lauf(() => api.post(`${OZ}/klaerung/zuruecknehmen`, { zeile: v.klaerung!.zeile }))}>Zurücknehmen</Button>,
    v.fi && can('tco.fi:display') && <Button key="f" onClick={() => window.location.assign(`/tco/fi?buchung=${encodeURIComponent(v.fi!)}`)}>FI-Beleg</Button>,
  ].filter(Boolean);
  const felder: [string, ReactNode][] = [
    ['Gebühr', v.gebuehr == null ? null : eur(v.gebuehr)], ['Nach Gebühr', v.gebuehr == null ? null : eur(Math.round((v.betrag - v.gebuehr) * 100) / 100)],
    ['Karte', v.karte], ['Transaktion', v.code], ['Kassiert von', v.benutzer], ['Beleg', v.beleg],
  ];
  const da = felder.filter(([, w]) => w);
  return (
    <Section>
      <div className={v.stand === 'KLAEREN' ? 'portal-oz__schritt--klaeren' : v.stand === 'FERTIG' ? 'portal-oz__schritt--fertig' : ''}>
        <NaechsterSchritt titel={v.schritt} text={v.schritt_text} ruhig={v.stand !== 'KLAEREN'}>
          {(knoepfe.length > 0 || (zuordnen && v.kandidaten.length > 1)) && <>
            {zuordnen && v.kandidaten.length > 1 && (
              <Select className="portal-oz__auswahl" accessibleName="Gegenstück wählen" onChange={(e) => setKandidat(Number((e.detail.selectedOption as HTMLElement).dataset.i))}>
                {v.kandidaten.map((x, i) => <Option key={`${x.zeile}${x.beleg}`} data-i={i} selected={i === kandidat}>{x.text}</Option>)}
              </Select>
            )}
            {knoepfe}
          </>}
        </NaechsterSchritt>
      </div>
      {v.stand === 'KLAEREN' && !admin && <p className="portal-small portal-muted">Erledigen darf den Fall, wer „Online-Zahlung einrichten“ darf.</p>}
      <div className="portal-oz__kopf"><h3>{v.titel}</h3><b>{eur(v.betrag)}</b></div>
      <div className="portal-muted">{wannText(v)} · {v.weg}{v.info ? ` · ${v.info}` : ''}</div>
      {v.adrnr && <KontaktBlock adrnr={v.adrnr} titel={v.titel} betrag={v.betrag} />}
      <ul className="portal-oz__weg" aria-label="Weg des Geldes">
        {v.geldweg.map((g) => (
          <li key={g.titel} className={g.stand}><Icon name={WEG_ICON[g.stand]} accessibleName={g.stand === 'ok' ? 'erledigt' : g.stand === 'fehlt' ? 'fehlt' : 'offen'} />
            <div><b>{g.titel}</b><span className="portal-small portal-muted">{g.text}</span></div></li>
        ))}
      </ul>
      {da.length > 0 && <div className="portal-oz__felder">{da.map(([t, w]) => <div key={t}><span className="portal-small portal-muted">{t}</span>{w}</div>)}</div>}
      <ConfirmDialog open={abhaken} title="Als erledigt abhaken" askReason confirmText="Erledigt"
                     text={`${v.titel} vom ${wannText(v)} über ${eur(v.betrag)}: Der Fall steht danach nicht mehr unter „Zu klären“. Gebucht wird dabei nichts, und du kannst es zurücknehmen.\n\nBitte kurz begründen (z. B. „war bar, Beleg storniert“).`}
                     onCancel={() => setAbhaken(false)} onConfirm={(grund) => { setAbhaken(false); lauf(() => api.post(`${OZ}/klaerung/erledigen`, { zeile: v.id, grund })); }} />
      <VorkasseBestaetigenDialog v={bestaetigen ? v.vorkasse : null} onCancel={() => setBestaetigen(false)}
                                 onConfirm={(grund) => { setBestaetigen(false); lauf(() => vorkasseBestaetigen(v.vorkasse!.bid, grund)); }} />
    </Section>
  );
}
