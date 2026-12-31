import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Button, DateRangePicker, Dialog, FlexBox, Input, Label, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AblageFlaeche, useAblageZiel } from '@core/ablage';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { MenuButton } from '@core/components/MenuButton';
import { feld } from '@core/components/Varianten';
import { fehlerMelden } from '@core/fehler';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { dat, eur, wtag } from '../../util';
import { BelegeDialog, FiProjektDialog, GegenkontoDialog, KontoBox, NotizenDialog, StornoDialog, useWarnungen, ZahlungenDialog, ZuordnenDialog } from '../FiDialoge';
import { AutomatikDialog } from '../FiAutomatik';
import { BankimportDialog } from '../FiBankimport';
import { GeldkontoDialog } from '../FiGeldkonto';
import { kassenKonten, KassensturzDialog } from '../FiKassensturz';
import { KontierungDialog } from '../FiKontierung';
import { KontoblattDialog } from '../FiKontoblatt';
import { PeriodenDialog } from '../FiPerioden';
import { TKontenDialog, TKontenSicht } from '../FiTKonten';
import { TrefferDialog } from '../FiTreffer';
import { UeberweisungDialog } from '../FiUeberweisung';
import { fiBelegZiel } from '../ablage';
import { auszuegeOeffnen, useAuszuegeGespeichert, useAuszugBuchen, type AuszugWunsch } from '../auszug';
import { F, ZEITRAEUME, zeitraum, type FiInit, type Liste, type Zeile } from '../typen';
import { blattStart, zeitraumAusWert } from '../zeitraumwert';
import { Bankumsaetze } from './Bankumsaetze';
import { BuchungsDetail, type DetailAktionen } from './BuchungsDetail';
import { FehlendeBelege } from './FehlendeBelege';
import { belegFehlt, filtern, gegenkontenVon, kontierungFehlt, monatText, monatVerschieben, nachTagen, offeneOnlineText, postenOffen, postenText, rechnungenVon, rechnungFehlt, rechnungOffen, zeitraumVon, type Filter } from './regeln';
import { AnsichtKnopf, Betrag, Unterzeilen } from './teile';

interface Aufgaben { bank: { konto: string; neu: number; sicher: number }[]; ohneBeleg: number; automatik: { zahlungen: number; belege: number } }
/** so viele Buchungen auf einmal zeichnen */
const SEITE = 150;

/** Filter bleiben beim Seitenwechsel erhalten; Start: aktueller Monat, Konto 1200 */
const merk = { zr: 'monat', von: zeitraum('monat')![0], bis: zeitraum('monat')![1], konto: '1200', filter: 'alle' as Filter, sicht: 'liste' as 'liste' | 'tkonten' };

/**
 * Neue Ansicht der FI-Belege (Torsten, 23.12.2026: „alle Optionen einbauen, aktuellen Stand bestehen lassen und zum Umschalten
 * anbieten“): Aufgabenleiste, ein Suchfeld, flache Liste mit Seitenbereich, eigene Seiten „Fehlende Belege“ und „Bankumsätze
 * buchen“. Nutzt dieselben Dialoge und Schnittstellen wie die bisherige Ansicht (FiBelege.tsx).
 */
export function FiNeu() {
  const can = useCan();
  const an = useFunktion();
  const buchen = can('tco.fi:buchen');
  const [init, setInit] = useState<FiInit | null>(null);
  const [zr, setZr] = useState(merk.zr);
  const [von, setVon] = useState(merk.von);
  const [bis, setBis] = useState(merk.bis);
  const [konto, setKonto] = useState(merk.konto);
  const [filter, setFilter] = useState(merk.filter);
  const [sicht, setSicht] = useState(merk.sicht);
  Object.assign(merk, { zr, von, bis, konto, filter, sicht });
  const [suche, setSuche] = useState('');
  const [liste, setListe] = useState<Liste | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [stand, setStand] = useState(0);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [anzahl, setAnzahl] = useState(SEITE);
  const [aufgaben, setAufgaben] = useState<Aufgaben | null>(null);
  const [ueberweisungen, setUeberweisungen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const { warnungen, schliessen } = useWarnungen();
  const schmal = useKlein(1200);
  const handy = useKlein(BREITE.klein);

  // eigene Seiten über die Adresse – „Zurück“ im Browser und am Handy führt zur Liste
  const [params, setParams] = useSearchParams();
  const seite = params.get('seite');
  const gehe = (s: 'belege' | 'bank' | null) => setParams(s ? { seite: s } : {});

  const [dlg, setDlg] = useState<null | 'manuell' | 'bank' | 'ueberweisung' | 'geldkonto' | 'perioden' | 'treffer' | 'kontoblatt'>(null);
  const [belege, setBelege] = useState<string | null>(() => params.get('buchung'));
  const [belegRg, setBelegRg] = useState<string | null>(null);
  const [automatik, setAutomatik] = useState<false | 'zahlungen' | 'belege'>(() => (params.get('automatik') === '1' ? 'zahlungen' : params.get('automatik') === 'belege' ? 'belege' : false));
  const [zuordnen, setZuordnen] = useState<string[] | null>(null);
  const [stornoZ, setStornoZ] = useState<Zeile | null>(null);
  const [notizZ, setNotizZ] = useState<Zeile | null>(null);
  const [projektZ, setProjektZ] = useState<Zeile | null>(null);
  const [kontNr, setKontNr] = useState<string | null>(null);
  const [gkZ, setGkZ] = useState<Zeile | null>(null);
  const [tkNr, setTkNr] = useState<string | null>(null);
  const [zahlRg, setZahlRg] = useState<string | null>(null);
  const [sturz, setSturz] = useState<false | { konto: string; stichtag?: string }>(false);
  const [vorlage, setVorlage] = useState<{ konto: string; datum: string; text: string; betrag: number } | null>(null);

  const jahr = Number(bis.slice(0, 4)) || new Date().getFullYear();
  useEffect(() => {
    api.get<FiInit>(`${F}/init${qs({ jahr })}`).then((i) => { setInit(i); setKonto((k) => (k && !i.konten.some((x) => x.konto === k) ? '' : k)); }).catch((e) => setError((e as Error).message));
  }, [jahr]);

  // Liste folgt Zeitraum und Konto sofort; eine überholte Antwort zählt nicht
  const lauf = useRef(0);
  const laden = useCallback(async () => {
    if (!von || !bis) return;
    const n = ++lauf.current;
    setLaedt(true);
    try {
      const l = await api.get<Liste>(`${F}/buchungen${qs({ von, bis, konto })}`);
      if (n === lauf.current) { setListe(l); setStand((s) => s + 1); setError(null); }
    } catch (e) { if (n === lauf.current) setError((e as Error).message); } finally { if (n === lauf.current) setLaedt(false); }
  }, [von, bis, konto]);
  useEffect(() => { setAnzahl(SEITE); void laden(); }, [laden]);
  const aufgabenLaden = useCallback(() => { api.get<Aufgaben>(`${F}/aufgaben`).then(setAufgaben).catch(fehlerMelden('Aufgaben')); }, []);
  const paperless = !!init?.paperless;
  const ueberweisungenLaden = useCallback(() => {
    if (paperless) api.get<{ anzahl: number | null }>(`${F}/aufgaben/ueberweisungen`).then((r) => setUeberweisungen(r.anzahl)).catch(fehlerMelden('Offene Überweisungen'));
  }, [paperless]);
  useEffect(() => { if (!seite) aufgabenLaden(); }, [seite, aufgabenLaden]);
  useEffect(() => { if (!seite) ueberweisungenLaden(); }, [seite, ueberweisungenLaden]);
  const neuLaden = useCallback(() => { void laden(); aufgabenLaden(); }, [laden, aufgabenLaden]);
  useAuszuegeGespeichert(neuLaden);
  const [auszugWunsch, setAuszugWunsch] = useState<AuszugWunsch | null>(null);
  useAuszugBuchen((k) => { setAuszugWunsch((w) => ({ konto: k, n: (w?.n ?? 0) + 1 })); gehe('bank'); });

  const zeilen = useMemo(() => liste?.zeilen ?? [], [liste]);
  const rgStand = useMemo(() => liste?.rgStand ?? {}, [liste]);
  const gefiltert = useMemo(() => filtern(zeilen, filter, suche, rgStand), [zeilen, filter, suche, rgStand]);
  const zahlen = useMemo(() => ({ ohne: zeilen.filter(belegFehlt).length, mit: zeilen.filter((z) => z.anhaenge > 0).length, rechnung: zeilen.filter((z) => rechnungOffen(z, rgStand)).length, kontierung: zeilen.filter(kontierungFehlt).length, offen: zeilen.filter(postenOffen).length }), [zeilen, rgStand]);
  const tage = useMemo(() => nachTagen([...gefiltert].sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0)).slice(0, anzahl)), [gefiltert, anzahl]);
  const akt = zeilen.find((z) => z.key === gewaehlt && z.internenr) ?? null;
  const salden = liste?.salden;
  const gesperrt = (d: string) => !!init?.abgeschlossenBis && d.slice(0, 7) <= init.abgeschlossenBis;
  const kasse = init ? kassenKonten(init.konten, init.manuellKonten) : [];
  const istKasse = kasse.some((k) => k.konto === konto);
  // Kassenkonto: Tage, zu denen schon gezählt wurde (maßgeblich ist der zuletzt gespeicherte Kassensturz)
  const [stuerze, setStuerze] = useState<Record<string, { soll: number; gezaehlt: number; differenz: number; gezaehlt_von: string }>>({});
  useEffect(() => {
    setStuerze({});
    if (!istKasse || !von || !bis) return;
    let weg = false;
    api.get<{ stichtag: string; soll: number; gezaehlt: number; differenz: number; gezaehlt_von: string }[]>(`${F}/kassensturz/zeitraum${qs({ konto, von, bis })}`)
      .then((l) => { if (!weg) setStuerze(Object.fromEntries(l.map((p) => [p.stichtag, p]))); }).catch(fehlerMelden('Kassenstürze'));
    return () => { weg = true; };
  }, [istKasse, konto, von, bis, sturz]);
  const zaehlen = (tag: string) => {
    const p = stuerze[tag];
    if (!istKasse || (!buchen && !p)) return null;
    if (!p) return <Button design="Transparent" icon="money-bills" tooltip={`Kassensturz zum ${dat(tag)}`} onClick={() => setSturz({ konto, stichtag: tag })}>Zählen</Button>;
    const saldo = salden?.tag[tag];
    const gut = Math.abs(p.differenz) < 0.01 && (saldo === undefined || Math.abs(saldo - p.soll) < 0.01);
    const tip = `Gezählt ${eur(p.gezaehlt)} von ${p.gezaehlt_von}, Buchbestand damals ${eur(p.soll)}${saldo !== undefined && Math.abs(saldo - p.soll) >= 0.01 ? `, heute ${eur(saldo)}` : ''}`;
    return <Button design={gut ? 'Positive' : 'Attention'} icon={gut ? 'accept' : 'alert'} tooltip={tip} disabled={!buchen} onClick={() => setSturz({ konto, stichtag: tag })}>Gezählt</Button>;
  };
  const kasseStart = istKasse ? konto : kasse.some((k) => k.konto === '1000') ? '1000' : kasse[0]?.konto ?? '';
  const ziele = (z: Zeile) => [...new Set(zeilen.filter((x) => x.internenr && (z.belnr ? x.belnr === z.belnr && x.datum === z.datum && x.konto === z.konto : x.internenr === z.internenr)).map((x) => x.internenr!))];

  useAblageZiel(!buchen || !paperless || seite ? null
    : akt ? fiBelegZiel(ziele(akt), `Buchung ${akt.internenr}`, neuLaden) : fiBelegZiel([], 'FI-Beleg (offen, für den Bankimport)'));

  function zeitraumSetzen(k: string, v = von, b = bis) {
    const [a, e] = zeitraumVon(k, v, b);
    setZr(k); setVon(a); setBis(e);
  }
  const monat = zr === 'frei' ? monatText(von, bis) : null;
  const zeitraumText = monat ?? ZEITRAEUME.find((z) => z.key === zr && z.key !== 'frei')?.text ?? `${dat(von)} – ${dat(bis)}`;
  const kontoText = konto ? `${konto} ${init?.konten.find((k) => k.konto === konto)?.name ?? ''}`.trim() : 'Alle Konten';
  const warnen = (t: string) => setError(t);

  // ---------------------------------------------------------------- eigene Seiten
  if (seite === 'belege') {
    return <><FehlendeBelege buchen={buchen} liste={{ von, bis, konto, text: `${kontoText}, ${zeitraumText}` }} onWarnung={(t) => toast(t, 8000)} onZurueck={() => { gehe(null); void laden(); }} /></>;
  }
  if (seite === 'bank' && buchen && an('tco.fi.bankimport')) {
    if (!init || !liste) return <AppPage title="Bankumsätze buchen"><Text>{error ?? 'Lädt …'}</Text></AppPage>;
    return <Bankumsaetze init={init} konto={konto} auszugWunsch={auszugWunsch} rechnungen={liste.rechnungen} onZurueck={() => { setAuszugWunsch(null); gehe(null); }} onDone={() => { void laden(); }} />;
  }

  // ---------------------------------------------------------------- Aufgabenleiste
  const neu = aufgaben?.bank.reduce((s, b) => s + b.neu, 0) ?? 0;
  const sicher = aufgaben?.bank.reduce((s, b) => s + b.sicher, 0) ?? 0;
  const auto = aufgaben ? aufgaben.automatik.zahlungen + aufgaben.automatik.belege : 0;
  const aufgabe = (key: string, n: number | null, eins: string, mehr: string, klein: string, los: () => void): ReactNode => (n === null ? null : (
    <button key={key} type="button" className={`fi-n__karte fi-n__aufgabe${n ? '' : ' fi-n__aufgabe--leer'}`} onClick={los}>
      <span className="fi-n__zahl">{n}</span><span><b>{n === 1 ? eins : mehr}</b><small className="fi-n__leise">{klein}</small></span>
    </button>
  ));
  const mitBank = buchen && an('tco.fi.bankimport');
  const leiste = aufgaben && (
    <section className="fi-n__aufgaben" aria-label="Zu tun">
      {mitBank && aufgabe('bank', aufgaben.bank.length ? neu : null, 'neuer Bankumsatz', 'neue Bankumsätze', neu ? `${sicher} davon sicher zugeordnet` : 'alles gebucht', () => gehe('bank'))}
      {aufgabe('belege', aufgaben.ohneBeleg, 'Buchung ohne Beleg', 'Buchungen ohne Beleg', aufgaben.ohneBeleg ? 'letzte 12 Monate' : 'alles erledigt', () => gehe('belege'))}
      {an('tco.fi.bankimport') && aufgabe('auto', auto, 'Eintrag der Automatik prüfen', 'Einträge der Automatik prüfen', auto ? 'ansehen und abhaken' : 'nichts zu prüfen', () => setAutomatik(!aufgaben.automatik.zahlungen && aufgaben.automatik.belege ? 'belege' : 'zahlungen'))}
      {aufgabe('ueb', ueberweisungen, 'Überweisung an Einreicher offen', 'Überweisungen an Einreicher offen', ueberweisungen ? 'Auslagen erstatten' : 'nichts offen', () => setDlg('ueberweisung'))}
    </section>
  );

  // ---------------------------------------------------------------- Liste
  const aktionen: DetailAktionen = {
    zuordnen: (z) => setZuordnen(ziele(z)), belege: (z) => { setBelegRg(z.rgnr_txt); setBelege(z.internenr); }, frueher: setGkZ, projekt: setProjektZ, kontierung: (z) => setKontNr(z.internenr), storno: setStornoZ,
    tkonten: (z) => setTkNr(z.internenr), notizen: setNotizZ, rechnung: setZahlRg,
  };
  const zeile = (z: Zeile) => {
    const rgs = rechnungenVon(z);
    const gk = gegenkontenVon(z);
    const rgOffen = rgs.reduce((s, r) => s + Math.max(0, rgStand[r]?.offen ?? 0), 0);
    const inhalt = (
      <div className={`fi-n__zeile${z === akt ? ' fi-n__zeile--aktiv' : ''}${z.storniert || z.stornoZu ? ' fi-n__zeile--storno' : ''}`} onClick={() => z.internenr && setGewaehlt(z.key)}>
        <button type="button" className="fi-n__haupt" disabled={!z.internenr} aria-pressed={z === akt}>{z.text}</button>
        <span className="fi-n__gegen fi-n__leise">{konto ? '' : `${z.konto} → `}{z.sammel ? `${z.sammel} Buchungen` : gk.length > 1 ? `${gk.length} Gegenkonten` : `${gk[0].konto} ${gk[0].name}`}</span>
        <span className="fi-n__stand">
          {z.storniert ? <span className="fi-n__leise">storniert</span> : z.stornoZu ? <span className="fi-n__leise">Storno zu {z.stornoZu}</span>
            : belegFehlt(z) ? <span className="fi-n__marke">Beleg fehlt</span>
              : z.keinBeleg ? <span className="fi-n__leise" title={z.keinBeleg.grund}>kein Beleg nötig</span>
                : z.anhaenge ? <span>{z.anhaenge === 1 ? '1 Beleg' : `${z.anhaenge} Belege`}</span> : null}
          {kontierungFehlt(z) && <span className="fi-n__marke">Kontierung: {eur(Math.abs(z.rest!))} offen</span>}
          {rgs.length > 0 ? <span>{rgs.length === 1 ? rgs[0] : `${rgs.length} Rechnungen`}{rgOffen > 0 ? <b> offen {eur(rgOffen)}</b> : ''}</span> : rechnungFehlt(z) && <span className="fi-n__leise">ohne Rechnung</span>}
          {postenOffen(z) ? <span className="fi-n__marke">offen</span> : postenText(z) && <span className="fi-n__leise">{postenText(z)}</span>}
          {z.projekt && <span className="fi-n__leise">{z.projekt.bezeichnung ?? z.projekt.projektnr}</span>}
          {z.notizen > 0 && <span className="fi-n__leise" title={z.letzteNotiz ?? undefined}>{z.notizen === 1 ? '1 Notiz' : `${z.notizen} Notizen`}</span>}
        </span>
        <Betrag konto={z.konto} betrag={z.betrag} />
        <Unterzeilen z={z} />
      </div>
    );
    return buchen && paperless && z.internenr && !z.stornoZu
      ? <AblageFlaeche key={z.key} ziel={fiBelegZiel(ziele(z), `Buchung ${z.internenr}`, neuLaden)}>{inhalt}</AblageFlaeche> : <div key={z.key}>{inhalt}</div>;
  };
  const detail = akt && <BuchungsDetail key={akt.key} z={akt} ziele={ziele(akt)} stand={rgStand} rechnungen={liste?.rechnungen ?? []} buchen={buchen} storno={can('tco.fi:storno')} kontieren={can('tco.fi:kontieren')}
    gesperrt={gesperrt(akt.datum)} paperless={paperless} paperlessUrl={init?.paperlessUrl ?? null} aktionen={aktionen} onChanged={neuLaden} onWarnung={warnen} />;

  const actions = <>
    {mitBank && <Button design="Emphasized" onClick={() => gehe('bank')}>{neu ? `Bankumsätze buchen (${neu})` : 'Bankumsätze buchen'}</Button>}
    {buchen && an('tco.fi.manuell') && <Button icon="add" onClick={() => setDlg('manuell')}>Manuelle Buchung</Button>}
    {buchen && kasse.length > 0 && <Button icon="money-bills" onClick={() => setSturz({ konto: kasseStart })}>Kassensturz</Button>}
    <MenuButton text="Mehr" design="Transparent" items={[
      { text: 'Überweisung an Einreicher', icon: 'qr-code', hidden: !paperless, onClick: () => setDlg('ueberweisung') },
      { text: 'Kontoauszüge', icon: 'monitor-payments', hidden: !paperless, onClick: () => auszuegeOeffnen(null) },
      { text: 'Kontoblätter als PDF', icon: 'pdf-attachment', onClick: () => setDlg('kontoblatt') },
      { text: 'Automatik', icon: 'complete', hidden: !an('tco.fi.bankimport'), onClick: () => setAutomatik('zahlungen') },
      { text: 'Trefferqualität', icon: 'target-group', hidden: !an('tco.fi.bankimport'), onClick: () => setDlg('treffer') },
      { text: 'Perioden', icon: 'locked', onClick: () => setDlg('perioden') },
      { text: 'Geldkonto tauschen', icon: 'journey-change', hidden: !can('tco.fi:geldkonto'), onClick: () => setDlg('geldkonto') },
      { text: 'Bankimport wie bisher', icon: 'upload', hidden: !mitBank, onClick: () => setDlg('bank') },
    ]} />
    <AnsichtKnopf nach="bisher" />
  </>;

  return (
    <AppPage title="FI-Belege" subtitle="Kontobewegungen, Belege und Bankumsätze" actions={actions}
             varianten={{ repid: 'tco.fi.neu', ansicht: { zr, von, bis, konto, filter, sicht }, onAnwenden: (a) => {
               zeitraumSetzen(feld(a, 'zr', zr), feld(a, 'von', von), feld(a, 'bis', bis)); setKonto(feld(a, 'konto', konto)); setFilter(feld(a, 'filter', filter)); setSicht(feld(a, 'sicht', sicht));
             } }}>
      <div className={`fi-n${!schmal && sicht === 'liste' ? ' fi-n--fest' : ''}`}>
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
        {ok && <MessageStrip design="Positive" onClose={() => setOk(null)}>{ok}</MessageStrip>}
        {warnungen.length > 0 && <MessageStrip design="Critical" onClose={schliessen} style={{ whiteSpace: 'pre-line' }}>{warnungen.join('\n')}</MessageStrip>}
        {leiste}
        <FlexBox wrap="Wrap" alignItems="End" style={{ gap: '0.5rem 0.75rem' }}>
          <Input type="Search" accessibleName="Buchungen durchsuchen" value={suche} showClearIcon placeholder="Text, Betrag, Beleg- oder Rechnungsnummer" style={{ flex: '1 1 16rem', maxWidth: '24rem' }}
                 onInput={(e) => { setSuche(e.target.value); setAnzahl(SEITE); }} />
          <KontoBox konten={init?.konten ?? []} value={konto} alle onChange={setKonto} style={{ width: '16rem', maxWidth: '100%' }} />
          <FlexBox alignItems="Center" style={{ gap: '0.25rem' }}>
            <Button icon="navigation-left-arrow" design="Transparent" tooltip="Monat zurück" accessibleName="Monat zurück" onClick={() => { const [a, b] = monatVerschieben(von, -1); zeitraumSetzen('frei', a, b); }} />
            <Select accessibleName="Zeitraum" style={{ width: '11rem' }} onChange={(e) => { const k = (e.detail.selectedOption as HTMLElement).dataset.key!; if (k !== 'monatswahl') zeitraumSetzen(k); }}>
              {monat && <Option data-key="monatswahl" selected>{monat}</Option>}
              {ZEITRAEUME.map((z) => <Option key={z.key} data-key={z.key} selected={!monat && z.key === zr}>{z.text}</Option>)}
            </Select>
            <Button icon="navigation-right-arrow" design="Transparent" tooltip="Monat vor" accessibleName="Monat vor" onClick={() => { const [a, b] = monatVerschieben(von, 1); zeitraumSetzen('frei', a, b); }} />
          </FlexBox>
          {zr === 'frei' && <DateRangePicker accessibleName="Von – Bis" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" delimiter=" – " value={von && bis ? `${von} – ${bis}` : ''} style={{ width: '15rem', maxWidth: '100%' }}
                                             onChange={(e) => { const z = zeitraumAusWert(e.detail.value); if (z) { setVon(z[0]); setBis(z[1]); } }} />}
          <SegmentedButton accessibleName="Anzeige" onSelectionChange={(e) => setSicht((e.detail.selectedItems[0] as HTMLElement).dataset.key as typeof sicht)}>
            <SegmentedButtonItem data-key="liste" selected={sicht === 'liste'}>Liste</SegmentedButtonItem>
            <SegmentedButtonItem data-key="tkonten" selected={sicht === 'tkonten'}>T-Konten</SegmentedButtonItem>
          </SegmentedButton>
          {salden && <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <Label>{salden.art === 'bestand' ? `Saldo${salden.aktuellDatum ? ` ${dat(salden.aktuellDatum)}` : ''}` : 'Summe im Zeitraum'}</Label><br />
            <b className="fi-n__betrag fi-n__betrag--gross" title={salden.art === 'bestand' ? `Jahresanfang ${eur(salden.jahresanfang)} (${salden.quelle})` : undefined}>{eur(salden.aktuell)}</b>
          </div>}
        </FlexBox>
        {sicht === 'tkonten' ? <TKontenSicht filter={{ von, bis, konto }} stand={stand} onBeleg={setBelege} /> : <>
          <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.25rem 1rem' }}>
            <SegmentedButton accessibleName="Filter" onSelectionChange={(e) => { setFilter((e.detail.selectedItems[0] as HTMLElement).dataset.key as Filter); setAnzahl(SEITE); }}>
              <SegmentedButtonItem data-key="alle" selected={filter === 'alle'}>{`Alle (${zeilen.length})`}</SegmentedButtonItem>
              <SegmentedButtonItem data-key="ohne" selected={filter === 'ohne'}>{`Ohne Beleg (${zahlen.ohne})`}</SegmentedButtonItem>
              <SegmentedButtonItem data-key="rechnung" selected={filter === 'rechnung'}>{`Rechnung offen (${zahlen.rechnung})`}</SegmentedButtonItem>
              {!handy && <SegmentedButtonItem data-key="mit" selected={filter === 'mit'}>{`Mit Beleg (${zahlen.mit})`}</SegmentedButtonItem>}
              {(!handy || zahlen.kontierung > 0 || filter === 'kontierung') && <SegmentedButtonItem data-key="kontierung" selected={filter === 'kontierung'}>{`Kontierung unvollständig (${zahlen.kontierung})`}</SegmentedButtonItem>}
              {(liste?.onlineOffen || filter === 'offen') && <SegmentedButtonItem data-key="offen" selected={filter === 'offen'}>{`Offen (${zahlen.offen})`}</SegmentedButtonItem>}
            </SegmentedButton>
            {liste?.onlineOffen && <span className="fi-n__leise fi-n__klein">{offeneOnlineText(liste.onlineOffen, eur, dat)}</span>}
            {init?.abgeschlossenBis && <span className="fi-n__leise fi-n__klein">Abgeschlossen bis {init.abgeschlossenBis.slice(5, 7)}/{init.abgeschlossenBis.slice(0, 4)}</span>}
            {laedt && <span className="fi-n__leise" role="status">Lädt …</span>}
          </FlexBox>
          <div className={`fi-n__teilung${!schmal && detail ? ' fi-n__teilung--breit' : ''}`}>
            <div className="fi-n__liste">
              {liste && !gefiltert.length && <Text>{suche || filter !== 'alle' ? 'Keine passende Buchung in diesem Zeitraum.' : 'Keine Buchungen in diesem Zeitraum.'}</Text>}
              {tage.map(([tag, zs]) => (
                <section key={tag} className="fi-n__karte">
                  <div className="fi-n__tag"><span>{wtag(tag)}, {dat(tag)}</span>
                    <span>{salden?.tag[tag] !== undefined ? `${salden.art === 'bestand' ? 'Saldo' : 'Summe'} ${eur(salden.tag[tag])}` : ''}</span>
                    {zaehlen(tag)}</div>
                  {zs.map(zeile)}
                </section>
              ))}
              {gefiltert.length > anzahl && <button type="button" className="fi-n__karte fi-n__mehr" onClick={() => setAnzahl(anzahl + SEITE)}>Weitere {Math.min(SEITE, gefiltert.length - anzahl)} von {gefiltert.length - anzahl} anzeigen</button>}
            </div>
            {!schmal && detail && <aside className="fi-n__karte fi-n__detail" aria-label="Gewählte Buchung">{detail}</aside>}
          </div>
        </>}
      </div>

      {schmal && createPortal(<Dialog open={!!akt && sicht === 'liste'} headerText="Buchung" onClose={() => setGewaehlt(null)} style={{ width: DIALOG_BREITE.M }} footer={<FussLeiste endContent={<Button onClick={() => setGewaehlt(null)}>Schließen</Button>} />}>
        <div className="fi-n">{detail}</div>
      </Dialog>, document.body)}
      {init && <BankimportDialog open={dlg === 'manuell' || dlg === 'bank'} modus={dlg === 'bank' ? 'bank' : 'manuell'} start={vorlage?.konto ?? konto} konten={init.konten} bankkonten={init.bankkonten} manuellKonten={init.manuellKonten}
                                 rechnungen={liste?.rechnungen ?? []} vorlage={vorlage} onClose={() => { setDlg(null); setVorlage(null); }}
                                 onDone={(t, w) => { setOk(t); if (w.length) setError(w.join('\n')); neuLaden(); }} />}
      {init && <KassensturzDialog open={!!sturz} konten={kasse} start={sturz ? sturz.konto : kasseStart} stichtag={sturz ? sturz.stichtag : undefined} buchen={buchen} differenz={buchen && an('tco.fi.manuell')} onClose={() => setSturz(false)}
                                  onDifferenz={(k, d) => { setSturz(false); setVorlage({ konto: k, ...d }); setDlg('manuell'); }} />}
      {dlg === 'ueberweisung' && <UeberweisungDialog onClose={() => { setDlg(null); ueberweisungenLaden(); }} />}
      {dlg === 'geldkonto' && <GeldkontoDialog onClose={(g) => { setDlg(null); if (g) neuLaden(); }} />}
      <BelegeDialog internenr={belege} rgnr={belegRg} edit={buchen} onClose={() => { setBelege(null); setBelegRg(null); }} onChanged={neuLaden} />
      <ZuordnenDialog open={!!zuordnen} ziele={zuordnen ?? []} titel={`Dokumente zuordnen – ${zuordnen?.length ?? 0} Buchung(en) markiert`} onClose={() => setZuordnen(null)} onDone={neuLaden} />
      <StornoDialog zeile={stornoZ} onClose={() => setStornoZ(null)} onDone={(t) => { toast(t); setOk(t); neuLaden(); }} />
      <TKontenDialog internenr={tkNr} onClose={() => setTkNr(null)} onBeleg={setBelege} />
      <NotizenDialog zeile={notizZ} onClose={() => setNotizZ(null)} onChanged={neuLaden} />
      <FiProjektDialog zeile={projektZ} projekte={init?.projekte ?? []} onClose={() => setProjektZ(null)} onDone={(t) => { toast(t); neuLaden(); }} />
      <KontierungDialog internenr={kontNr} onClose={() => setKontNr(null)} onDone={(t) => { toast(t); setOk(t); neuLaden(); }} />
      <GegenkontoDialog zeile={gkZ} onClose={() => setGkZ(null)} onDone={neuLaden} />
      <AutomatikDialog open={!!automatik} start={automatik || 'zahlungen'} edit={buchen} onClose={() => { setAutomatik(false); neuLaden(); }} />
      {dlg === 'kontoblatt' && <KontoblattDialog basis={F} start={blattStart(von, bis, konto)} onClose={() => setDlg(null)} />}
      <TrefferDialog open={dlg === 'treffer'} edit={buchen} onClose={() => setDlg(null)} />
      <PeriodenDialog open={dlg === 'perioden'} jahr={jahr} edit={can('tco.fi:periode')} onClose={() => setDlg(null)} onChanged={(b) => setInit((i) => (i ? { ...i, abgeschlossenBis: b } : i))} />
      <ZahlungenDialog open={!!zahlRg} rgnr={zahlRg} onClose={() => setZahlRg(null)} />
    </AppPage>
  );
}
