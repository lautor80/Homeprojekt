import { useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, MessageStrip, MultiComboBox, MultiComboBoxItem, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { PdfDialog } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { feld } from '@core/components/Varianten';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import { GS, ZAHLART_TEXT, menge, type Art, type Gutschein } from './typen';
import { FORTSCHRITT, bestand, gespielt, type FortschrittStatus } from '../../server/gutschein/regeln';
import { FortschrittAnzeige } from './FortschrittAnzeige';
import '../haushalt/haushalt.css';
import '../arbeitsstunden/arbeitsstunden.css';
import './gutscheine.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Tennishalle → Gutscheine: Gutscheine (Wert in Euro) und Zehnerkarten (Stunden) ausstellen – mit Nummer, Einlösecode und
 * Gutschein als PDF im Vereinslayout –, einer Person zuordnen, Zahlung vermerken, stornieren. Die Liste zeigt Fortschritt, Rest,
 * Inhaber und Gültigkeit und filtert nach Status; im Detail steht der Verbrauch je Rechnung. Verrechnet wird automatisch in der App „Rechnungen verwalten“.
 */
interface Zehnerkarte { prod_key: string | null; text: string | null; preis: number | null; konto: string | null }
interface Daten { gutscheine: Gutschein[]; einstellung: { konto: string | null; theke: boolean; zehnerkarte: Zehnerkarte }; pflege: boolean; zahlarten: string[]; gueltig_bis: string; personen: { adrnr: string; name: string }[] }
interface Detail extends Gutschein { code: string | null; bestellmail?: { an: string | null; am: string | null }; bewegungen: { rgnr: string; menge: number; betrag: number; am: string; rg_status: string }[] }
/** Reihenfolge beim Sortieren nach Fortschritt: wie die Schritte, innerhalb von „gespielt“ nach Prozent */
const RANG = Object.keys(FORTSCHRITT);
const rang = (g: Gutschein) => RANG.indexOf(g.fortschritt.status) * 1000 + g.fortschritt.prozent;
/** zweiter Filter: was am Gutschein noch zu tun ist – unabhängig vom Status (z. B. gespielt, aber nicht bezahlt) */
const OFFEN = { '': 'alle', ZAHLUNG: 'Zahlung fehlt', VERSAND: 'nicht versendet' } as const;
type Offen = keyof typeof OFFEN;
const gilt = (g: Gutschein) => g.status !== 'STORNIERT' && !(g.abgelaufen && g.rest > 0);
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function Gutscheine() {
  const [d, setD] = useState<Daten | null>(null);
  // Absprung aus der Benutzerverwaltung: ?suche=NAME
  const [suche, setSuche] = useState(() => new URLSearchParams(window.location.search).get('suche') ?? '');
  const [status, setStatus] = useState<string[]>([]);
  const [fehlt, setFehlt] = useState<Offen>('');
  const [neu, setNeu] = useState<null | { art: Art; wert: string; preis: string; fuer: string; von: string; widmung: string; gueltig_bis: string; konto: string; bezahlt: boolean; zahlart: string; adrnr: string }>(null);
  const [offen, setOffen] = useState<Detail | null>(null);
  const [pdf, setPdf] = useState<{ id: number; titel: string } | null>(null);
  const [storno, setStorno] = useState<Gutschein | null>(null);
  const [mail, setMail] = useState<Detail | null>(null);
  const [konto, setKonto] = useState<string | null>(null);
  const [theke, setTheke] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const laden = () => api.get<Daten>(GS).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  const oeffnen = (id: number) => api.get<Detail>(`${GS}/${id}`).then(setOffen).catch((e) => setError((e as Error).message));
  async function lauf<T extends { text?: string }>(fn: () => Promise<T>, danach?: (r: T) => void) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 6000); danach?.(r); await laden(); if (offen) await oeffnen(offen.id); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const neuOeffnen = (art: Art) => d && setNeu({
    art, wert: art === 'WERT' ? '' : '10', preis: '', fuer: '', von: '', widmung: '', gueltig_bis: d.gueltig_bis, konto: d.einstellung.konto ?? '', bezahlt: false, zahlart: 'BAR', adrnr: '',
  });
  const ausstellen = () => neu && lauf(() => api.post<{ text: string; id: number; nummer: string }>(GS, {
    art: neu.art, wert: neu.art === 'WERT' ? neu.wert : null, preis: neu.art === 'WERT' ? neu.preis || '0' : null, fuer: neu.fuer || null, von: neu.von || null, widmung: neu.widmung || null, gueltig_bis: neu.gueltig_bis || null,
    konto: neu.konto || null, bezahlt_am: neu.bezahlt ? heute() : null, zahlart: neu.bezahlt ? neu.zahlart : null, adrnr: neu.adrnr || null,
  }), (r) => { setNeu(null); setPdf({ id: r.id, titel: r.nummer }); });

  const worte = suche.toLowerCase().split(/\s+/).filter(Boolean);
  const liste = (d?.gutscheine ?? []).filter((g) => worte.every((w) => `${g.nummer} ${g.inhaber ?? ''} ${g.fuer ?? ''} ${g.von ?? ''} ${g.kaeufer ?? ''}`.toLowerCase().includes(w))
    && (!status.length || status.includes(g.fortschritt.status))
    && (!fehlt || (gilt(g) && (fehlt === 'ZAHLUNG' ? !g.fortschritt.gezahlt : !g.fortschritt.versendet && g.status !== 'BESTELLT'))));
  // Bestand (Backlog): offenes Guthaben ohne Bestellungen, Abgelaufene und Stornierte – Regeln in server/gutschein/regeln.ts
  const b = bestand(d?.gutscheine ?? []);
  const ges = gespielt(d?.gutscheine ?? []);
  const std = (v: number) => `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Std.`;

  const jeStatus = (k: string) => (d?.gutscheine ?? []).filter((g) => g.fortschritt.status === k).length;
  const pflegt = !!d?.pflege;
  const spalten = useMemo(() => [
    { Header: 'Nummer', accessor: 'nummer', width: 150, Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return <span className="gs-zelle"><b>{g.nummer}</b><small>{g.art_text} · {dat(g.ausgestellt_am.slice(0, 10))}</small></span>; } },
    { Header: 'Fortschritt', id: 'fortschritt', width: 250, accessor: (g: Gutschein) => g.fortschritt.text, sortType: (a: { original: Gutschein }, z: { original: Gutschein }) => rang(a.original) - rang(z.original),
      Cell: ({ row }: Cell) => <FortschrittAnzeige g={row.original as Gutschein} /> },
    { Header: 'Für / Inhaber', id: 'inhaber', accessor: (g: Gutschein) => [g.inhaber, g.fuer].filter(Boolean).join(' '), Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return <span className="gs-zelle">{g.inhaber ?? g.fuer ?? '–'}{g.inhaber && g.fuer && g.fuer !== g.inhaber ? <small>für {g.fuer}</small> : g.von ? <small>von {g.von}</small> : null}</span>; } },
    { Header: 'Käufer', id: 'kaeufer', accessor: (g: Gutschein) => g.kaeufer ?? g.von ?? '', Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return <span className="gs-zelle">{g.kaeufer ?? g.von ?? '–'}{g.kaeufer ? <small>{ZAHLART_TEXT[g.zahlart ?? ''] ?? 'gekauft'}</small> : g.von ? <small>laut Gutschein („Von“)</small> : g.ausgestellt_von ? <small>ausgestellt von {g.ausgestellt_von}</small> : null}</span>; } },
    { Header: 'Wert', accessor: 'wert', hAlign: 'End', width: 100, Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return menge(g.art, g.wert); } },
    { Header: 'Rest', accessor: 'rest', hAlign: 'End', width: 100, Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return <b>{menge(g.art, g.rest)}</b>; } },
    { Header: 'Preis', accessor: 'preis', hAlign: 'End', width: 140, Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return <span className="gs-zelle gs-zelle--rechts">{eur(g.preis)}<small>{g.preis <= 0 ? 'kostenlos' : g.bezahlt_am ? `bezahlt ${dat(g.bezahlt_am)}` : 'nicht bezahlt'}</small></span>; } },
    { Header: 'Gültig bis', accessor: 'gueltig_bis', width: 110, Cell: ({ value }: Cell) => dat(value as string) },
    ...(pflegt ? [{ Header: '', id: 'aktion', width: 56, disableFilters: true, disableSortBy: true, Cell: ({ row }: Cell) => { const g = row.original as Gutschein; return g.status === 'STORNIERT' || g.status === 'BESTELLT' ? null
      : <Button design="Transparent" icon="pdf-attachment" tooltip="Gutschein als PDF" accessibleName="Gutschein als PDF" onClick={(e) => { e.stopPropagation(); setPdf({ id: g.id, titel: g.nummer }); }} />; } }] : []),
  ] as unknown as AnalyticalTableColumnDefinition[], [pflegt]);

  return (
    <AppPage title="Gutscheine" varianten={{
               repid: 'tco.gutscheine', ansicht: { suche, status, fehlt }, leer: { suche: '', status: [], fehlt: '' },
               onAnwenden: (a) => { setSuche(feld(a, 'suche', suche)); setStatus(feld<string[]>(a, 'status', status).filter((k) => k in FORTSCHRITT)); const f = feld<string>(a, 'fehlt', fehlt); setFehlt(f in OFFEN ? f as Offen : ''); },
             }} subtitle="Gutscheine (für alles auf der Hallenrechnung) und Zehnerkarten (für Hallenstunden) – verrechnet werden sie automatisch als eigene Position der Hallenrechnung"
             actions={d?.pflege ? <>
               <Button design="Emphasized" icon="add" onClick={() => neuOeffnen('WERT')}>Gutschein</Button>
               <Button icon="add" onClick={() => neuOeffnen('STUNDEN')}>Zehnerkarte</Button>
               <Button design="Transparent" icon="settings" tooltip="Erlöskonto der Wertgutscheine und Einlösen an der Theke" onClick={() => { setKonto(d.einstellung.konto ?? ''); setTheke(d.einstellung.theke); }}>Einstellungen</Button>
             </> : undefined}
             header={d ? (
               <Filters>
                 <Filter label="Suche" width="16rem"><Input style={{ width: '100%' }} placeholder="Nummer, Inhaber, Käufer, für, von" value={suche} showClearIcon onInput={(x) => setSuche(x.target.value)} /></Filter>
                 <Filter label="Status" width="16rem">
                   <MultiComboBox style={{ width: '100%' }} placeholder="alle" accessibleName="Status" showClearIcon
                                  onSelectionChange={(e) => setStatus(e.detail.items.map((i) => (i as HTMLElement).dataset.key!))}>
                     {(Object.keys(FORTSCHRITT) as FortschrittStatus[]).map((k) => <MultiComboBoxItem key={k} data-key={k} text={FORTSCHRITT[k]} additionalText={String(jeStatus(k))} selected={status.includes(k)} />)}
                   </MultiComboBox>
                 </Filter>
                 <Filter label="Noch offen" width="11rem">
                   <Select style={{ width: '100%' }} accessibleName="Noch offen" onChange={(e) => setFehlt(((e.detail.selectedOption as HTMLElement).dataset.k ?? '') as Offen)}>
                     {(Object.keys(OFFEN) as Offen[]).map((k) => <Option key={k} data-k={k} selected={fehlt === k}>{OFFEN[k]}</Option>)}
                   </Select>
                 </Filter>
                 <HeaderKpi label={`Offenes Guthaben (${b.gutscheine} Gutscheine)`} value={eur(b.euro)} />
                 <HeaderKpi label={`Offene Stunden (${b.karten} Karten)`} value={std(b.stunden)} />
                 {b.nichtEingeloest.anzahl > 0 && <HeaderKpi label={`davon noch nicht eingelöst (${b.nichtEingeloest.anzahl})`}
                   value={[b.nichtEingeloest.euro || !b.nichtEingeloest.stunden ? eur(b.nichtEingeloest.euro) : '', b.nichtEingeloest.stunden ? std(b.nichtEingeloest.stunden) : ''].filter(Boolean).join(' · ')} />}
                 {(ges.euro > 0 || ges.stunden > 0) && <HeaderKpi label="Bereits gespielt" value={[ges.euro ? eur(ges.euro) : '', ges.stunden ? std(ges.stunden) : ''].filter(Boolean).join(' · ')} />}
                 {b.bestellt.anzahl > 0 && <HeaderKpi label={`Bestellt, Zahlung offen (${b.bestellt.anzahl})`} value={eur(b.bestellt.betrag)} state="Critical" />}
                 {b.verfallen.anzahl > 0 && <HeaderKpi label={`Abgelaufen mit Rest (${b.verfallen.anzahl})`}
                   value={[b.verfallen.euro || !b.verfallen.stunden ? eur(b.verfallen.euro) : '', b.verfallen.stunden ? std(b.verfallen.stunden) : ''].filter(Boolean).join(' · ')} state="Negative" />}
               </Filters>
             ) : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          {d.pflege && !d.einstellung.konto && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Es ist noch kein Erlöskonto für Gutscheine festgelegt – bitte über „Einstellungen“ eintragen.</MessageStrip>}
          <Section title="Gutscheine und Zehnerkarten" count={liste.length === d.gutscheine.length ? liste.length : `${liste.length} von ${d.gutscheine.length}`} flush>
            {liste.length === 0 ? <Empty>{d.gutscheine.length ? 'Kein Gutschein zu dieser Auswahl.' : 'Noch kein Gutschein ausgestellt.'}</Empty> : (
              <ResponsiveTable columns={spalten} data={liste} visibleRows={Math.min(liste.length, 20)} onRowClick={(e) => oeffnen((e.detail.row.original as Gutschein).id)} />
            )}
          </Section>
        </>
      )}

      {neu && d && (
        <Dialog open headerText={neu.art === 'WERT' ? 'Gutschein ausstellen' : 'Zehnerkarte ausstellen'} onClose={() => setNeu(null)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || (neu.art === 'WERT' && !neu.wert.trim())} onClick={ausstellen}>Ausstellen</Button>
                  <Button design="Transparent" onClick={() => setNeu(null)}>Abbrechen</Button>
                </>} />}>
          {neu.art === 'STUNDEN' && (
            <MessageStrip design={d.einstellung.zehnerkarte.konto && d.einstellung.zehnerkarte.preis != null ? 'Information' : 'Critical'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
              {d.einstellung.zehnerkarte.prod_key
                ? <>10 Stunden zu {d.einstellung.zehnerkarte.preis != null ? eur(d.einstellung.zehnerkarte.preis) : '– (kein gültiger Preis)'} auf Erlöskonto {d.einstellung.zehnerkarte.konto ?? '– (nicht festgelegt)'} – aus dem Produkt {d.einstellung.zehnerkarte.prod_key} „{d.einstellung.zehnerkarte.text}“. Preis und Konto änderst du unter Produkte und Preise; verschenkt kostet die Karte nichts.</>
                : 'Das Produkt „Zehnerkarte“ fehlt – bitte unter Produkte und Preise prüfen.'}
            </MessageStrip>
          )}
          <div className="as-felder">
            {neu.art === 'WERT' && <>
              <label><span>Wert (€)</span><Input value={neu.wert} accessibleName="Wert" onInput={(x) => setNeu({ ...neu, wert: x.target.value })} /></label>
              <label><span>Verkaufspreis (€, 0 = verschenkt)</span><Input value={neu.preis} accessibleName="Verkaufspreis" placeholder="0" onInput={(x) => setNeu({ ...neu, preis: x.target.value })} /></label>
            </>}
            <label><span>Für (steht auf dem Gutschein)</span><Input value={neu.fuer} maxlength={120} onInput={(x) => setNeu({ ...neu, fuer: x.target.value })} /></label>
            <label><span>Von</span><Input value={neu.von} maxlength={120} onInput={(x) => setNeu({ ...neu, von: x.target.value })} /></label>
            <label className="as-breit"><span>Widmung (optional)</span><TextArea rows={3} value={neu.widmung} maxlength={400} onInput={(x) => setNeu({ ...neu, widmung: x.target.value })} /></label>
            <label><span>Gültig bis</span><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={neu.gueltig_bis} onChange={(x) => setNeu({ ...neu, gueltig_bis: x.detail.value })} /></label>
            {neu.art === 'WERT' && <label><span>Erlöskonto</span><Input value={neu.konto} maxlength={20} onInput={(x) => setNeu({ ...neu, konto: x.target.value })} /></label>}
            <label><span>Zahlung</span>
              <Select onChange={(x) => { const z = (x.detail.selectedOption as HTMLElement).dataset.z ?? ''; setNeu({ ...neu, bezahlt: !!z, zahlart: z || 'BAR' }); }}>
                <Option data-z="" selected={!neu.bezahlt}>noch offen</Option>
                {d.zahlarten.map((z) => <Option key={z} data-z={z} selected={neu.bezahlt && neu.zahlart === z}>heute – {ZAHLART_TEXT[z] ?? z}</Option>)}
              </Select></label>
            <label><span>Gleich zuordnen (sonst löst die Person den Code selbst ein)</span>
              <AuswahlBox eintraege={d.personen.map((p) => ({ key: p.adrnr, text: p.name }))} wert={neu.adrnr} max={60} placeholder="Person suchen" style={{ width: '100%' }} onWaehle={(k) => setNeu({ ...neu, adrnr: k ?? '' })} /></label>
          </div>
          <Text className="portal-muted portal-small">
            {neu.art === 'STUNDEN'
              ? 'Eine Stunde der Karte gilt für eine gespielte Hallenstunde – egal zu welcher Tageszeit; Abos und sonstige Positionen zählen nicht. '
              : 'Der Wert wird gegen alle Positionen der Hallenrechnungen der Person verrechnet – Buchungen, Abos, Pfand, Bälle. '}
            Der Verkauf wird hier nur vermerkt; gebucht wird er in FI auf das Erlöskonto.
          </Text>
        </Dialog>
      )}

      {offen && d && (
        <Dialog open headerText={`${offen.art_text} ${offen.nummer}`} onClose={() => setOffen(null)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste startContent={<ChangeHistoryButton objectType="GUTSCHEIN" objectKey={String(offen.id)} />} endContent={<>
                  {d.pflege && offen.status !== 'STORNIERT' && offen.status !== 'BESTELLT' && <Button icon="pdf-attachment" onClick={() => setPdf({ id: offen.id, titel: offen.nummer })}>Gutschein (PDF)</Button>}
                  {d.pflege && offen.status !== 'STORNIERT' && <Button design="Transparent" disabled={busy} onClick={() => setStorno(offen)}>Stornieren</Button>}
                  <Button design="Transparent" onClick={() => setOffen(null)}>Schließen</Button>
                </>} />}>
          {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
          <div className="gs-detail"><FortschrittAnzeige g={offen} /></div>
          <div className="as-kpis" style={{ marginBottom: '1rem' }}>
            <div className="as-kpi"><span>Wert</span><b>{menge(offen.art, offen.wert)}</b><small>Preis {eur(offen.preis)}</small></div>
            <div className="as-kpi"><span>Rest</span><b>{menge(offen.art, offen.rest)}</b><small>verbraucht {menge(offen.art, offen.verbraucht)}</small></div>
            <div className="as-kpi"><span>Gültig bis</span><b>{dat(offen.gueltig_bis)}</b><small>{offen.abgelaufen ? 'abgelaufen' : offen.status_text}</small></div>
            <div className="as-kpi"><span>Inhaber</span><b>{offen.inhaber ?? '–'}</b><small>{offen.eingeloest_am ? `eingelöst ${dat(offen.eingeloest_am.slice(0, 10))}` : 'noch nicht eingelöst'}</small></div>
          </div>
          {d.pflege && (
            <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
              Einlösecode: {offen.status === 'BESTELLT' ? 'nach Zahlungseingang' : offen.status === 'STORNIERT' ? 'gilt nicht mehr (storniert)'
                : <><strong>{offen.code}</strong>{offen.status === 'EINGELOEST' && ' (eingelöst)'}</>}
            </Text>
          )}
          {offen.status === 'BESTELLT' && (
            <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
              Bestellt, aber noch nicht bezahlt – gültig wird der Gutschein, sobald die Zahlung im FI-Beleg der Rechnung {offen.rgnr} zugeordnet ist (Bankimport erkennt die Rechnungsnummer).
              Kommt keine Zahlung, die Bestellung stornieren – die Rechnung wird ausgebucht.
            </MessageStrip>
          )}
          {offen.bestellmail && (
            <div className="hh-leiste" style={{ alignItems: 'center' }}>
              <Button icon="email" disabled={busy || !offen.bestellmail.an} onClick={() => setMail(offen)}>Zahlungsdaten per E-Mail senden</Button>
              <Text className="portal-muted">{!offen.bestellmail.an ? 'Zum Käufer ist keine E-Mail-Adresse hinterlegt.' : offen.bestellmail.am ? `zuletzt gesendet am ${dat(new Date(offen.bestellmail.am).toLocaleDateString('sv-SE'))}` : 'noch nicht gesendet'}</Text>
            </div>
          )}
          <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>
            {[offen.kaeufer && `Käufer ${offen.kaeufer}`, offen.fuer && `für ${offen.fuer}`, offen.von && `von ${offen.von}`, `Erlöskonto ${offen.konto}`, offen.bezahlt_am ? `bezahlt am ${dat(offen.bezahlt_am)} (${ZAHLART_TEXT[offen.zahlart ?? ''] ?? '–'})` : 'Zahlung nicht vermerkt'].filter(Boolean).join(' · ')}
          </Text>
          {d.pflege && offen.status !== 'STORNIERT' && offen.status !== 'BESTELLT' && (
            <div className="hh-leiste" style={{ alignItems: 'flex-end' }}>
              <label className="hh-feld" style={{ flex: '1 1 16rem' }}><span>{offen.adrnr ? 'Anderer Person zuordnen' : 'Einer Person zuordnen'}</span>
                <AuswahlBox eintraege={d.personen.filter((p) => p.adrnr !== offen.adrnr).map((p) => ({ key: p.adrnr, text: p.name }))} wert="" max={60} placeholder="Person suchen" style={{ width: '100%' }}
                            onWaehle={(k) => { if (k) lauf(() => api.post<{ text: string }>(`${GS}/${offen.id}/zuordnen`, { adrnr: k })); }} /></label>
              {offen.versendet_am
                ? <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${GS}/${offen.id}/versand`, { versendet_am: null }))}>Versandvermerk zurücknehmen</Button>
                : !offen.fortschritt.versendet && <Button disabled={busy} tooltip="Gutschein ist verschickt oder übergeben" onClick={() => lauf(() => api.post<{ text: string }>(`${GS}/${offen.id}/versand`, { versendet_am: heute() }))}>Heute versendet</Button>}
              {offen.zahlart === 'ONLINE' ? null : offen.bezahlt_am
                ? <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${GS}/${offen.id}/zahlung`, { bezahlt_am: null, zahlart: null }))}>Zahlungsvermerk zurücknehmen</Button>
                : <Button disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${GS}/${offen.id}/zahlung`, { bezahlt_am: heute(), zahlart: 'BAR' }))}>Heute bar bezahlt</Button>}
            </div>
          )}
          <Section title="Verbrauch je Rechnung" count={offen.bewegungen.length} flush>
            {offen.bewegungen.length === 0 ? <Empty>Noch nichts verrechnet.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Rechnung</th><th className="z">Verbraucht</th><th className="z">Gutschrift</th><th>Stand der Rechnung</th></tr></thead>
                  <tbody>
                    {offen.bewegungen.map((b) => (
                      <tr key={b.rgnr}><td>{b.rgnr}</td><td className="z">{menge(offen.art, b.menge)}</td><td className="z">{eur(b.betrag)}</td>
                        <td>{b.rg_status === 'T' ? 'an der Theke eingelöst' : b.rg_status === '1' ? 'in Bearbeitung – ändert sich noch mit der Rechnung' : 'fest'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </Dialog>
      )}

      {konto !== null && (
        <Dialog open headerText="Einstellungen Gutscheine" onClose={() => setKonto(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || !konto.trim()} onClick={() => lauf(() => api.put<{ text: string }>(`${GS}/einstellung`, { konto, theke }), () => setKonto(null))}>Sichern</Button>
                  <Button design="Transparent" onClick={() => setKonto(null)}>Abbrechen</Button>
                </>} />}>
          <label className="hh-feld"><span>Konto aus dem Kontenstamm</span><Input style={{ width: '100%' }} value={konto} maxlength={20} onInput={(x) => setKonto(x.target.value)} /></label>
          <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>Der Verkauf ist die Einnahme auf diesem Konto; die Einlösung steht als Minuszeile auf demselben Konto. So wird nichts doppelt als Erlös gezählt.
            Die Zehnerkarte hat ihr Erlöskonto am Produkt (Produkte und Preise) – ist dort keines eingetragen, wird dieses übernommen.</Text>
          <CheckBox style={{ marginTop: '0.5rem' }} checked={theke} text="Wertgutscheine auch an der Theke einlösbar" onChange={(x) => setTheke(x.target.checked)} />
          <Text className="portal-muted portal-small" style={{ display: 'block' }}>Der Thekendienst gibt beim Kassieren eines Gastbelegs den Code ein; der Rest des Gutscheins bleibt für später. Zehnerkarten gelten nur für Hallenstunden.</Text>
        </Dialog>
      )}
      <ConfirmDialog open={!!storno} title="Gutschein stornieren" askReason confirmText="Stornieren" danger
                     text={storno ? `${storno.art_text} ${storno.nummer} stornieren? Der Rest (${menge(storno.art, storno.rest)}) verfällt; was auf festen Rechnungen schon verrechnet ist, bleibt.` : ''}
                     onConfirm={(g) => { const s = storno!; setStorno(null); lauf(() => api.post<{ text: string }>(`${GS}/${s.id}/storno`, { grund: g })); }} onCancel={() => setStorno(null)} />
      <ConfirmDialog open={!!mail} title="Zahlungsdaten senden" confirmText="Senden"
                     text={mail ? `${mail.art_text} ${mail.nummer}: Zahlungsdaten und Rechnung ${mail.rgnr} per E-Mail an ${mail.bestellmail?.an} senden?` : ''}
                     onConfirm={() => { const m = mail!; setMail(null); lauf(() => api.post<{ text: string }>(`${GS}/${m.id}/bestellmail`, {})); }} onCancel={() => setMail(null)} />
      {pdf && <PdfDialog url={`${GS}/${pdf.id}/pdf`} title={`Gutschein ${pdf.titel}`} filename={`Gutschein ${pdf.titel}.pdf`} onClose={() => setPdf(null)} />}
    </AppPage>
  );
}
