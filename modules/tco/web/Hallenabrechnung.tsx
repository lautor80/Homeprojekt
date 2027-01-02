import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { feld } from '@core/components/Varianten';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AblageDialog } from '@core/ablage';
import {
  BusyIndicator, Button, DatePicker, DateRangePicker, Dialog, FlexBox, Icon, Input, Label, Link, List, ListItemCustom, Tag,
  ListItemGroup, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus, Option, Panel, SegmentedButton, SegmentedButtonItem,
  Select, Switch, Text, Title,
} from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import '@ui5/webcomponents-fiori/dist/illustrations/NoData.js';
import '@ui5/webcomponents-fiori/dist/illustrations/SimpleEmptyList.js';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ImportKnopf, ImportSchritte } from '@core/components/ImportDialog';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { SperrHinweis, useSperre } from '@core/sperre';
import { IconAktionen, iconSpalte } from '@core/components/IconAktionen';
import { MenuButton } from '@core/components/MenuButton';
import { useEinstellung } from '@core/benutzerEinstellungen';
import { PdfDialog } from '@core/components/PdfDialog';
import { Section } from '@core/components/Section';
import { Attribute, Attributes } from '@core/components/Attributes';
import { ObjectHeader } from '@core/components/ObjectHeader';
import { MasterDetail } from '@core/components/MasterDetail';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import {
  H, PROBLEM_ICON, RG_STATE, RG_STATUS, TCO, VORKASSE_PERSON, dat, dateiLesen, eur, rgErledigt, wtag, zeit,
  type Buchung, type BuchungVorkasse, type OnlineZahlweg, type PaperlessInfo, type Person, type PersonDetail, type Position, type Rechnung,
  bidText,
} from './util';
import { AutoDialog } from './AutoZuordnung';
import { SammelDialog } from './SammelRechnung';
import { WinterKontrolleDialog } from './WinterKontrolle';
import { SammelVersandDialog } from './SammelVersand';
import { ZusammenfassenDialog } from './ZusammenfassenDialog';
import './halle.css';
import { AnschriftDialog, istHallenkunde, MailDialog, MailtextDialog, PositionAendernDialog, PositionDialog, VersionenDialog, WhatsAppDialog, ZahlungenDialog } from './HalleDialoge';
import { DIALOG_BREITE } from '@core/geraet';
import { HalleAnsichtKnopf, NaechsterSchritt, RechnungenNeu, VorratKacheln } from './halle/neu/RechnungenNeu';
import { VORRAT, ersterVorrat, hatOffenes, naechsterSchritt, personZeile, vorratAbfrage, vorratBetrag, vorratKennzahlen, vorratListe, wirdGesucht, type Vorrat } from './halle/neu/regeln';
import './halle/neu/neu.css';

/** Filter bleiben beim Wechsel zwischen Seiten erhalten */
const merk = {
  status: ['1', '2', '3', '5'],
  von: '', bis: '', buchungen: true, suche: '', sort: 'buchungen' as 'buchungen' | 'name' | 'betrag', kunde: null as string | null,
  zahlweg: '' as Zahlweg,
};
/** Filter „Zahlweg“: Vorkasse (Platz buchen) bzw. alle online bezahlten Rechnungen – im Nachgang gezielt suchen */
type Zahlweg = '' | 'VORKASSE' | 'ONLINE';
const ZAHLWEG_TEXT: Record<Zahlweg, string> = { '': 'alle', VORKASSE: 'Vorkasse (offen und bezahlt)', ONLINE: 'online bezahlt (Vorkasse, „Jetzt bezahlen“)' };

type Confirm = { titel: string; text: string; grund?: boolean; danger?: boolean; ok: string; run: (grund: string) => Promise<void> } | null;

/** Symbol je Rechnungsstatus in der Personenliste (Farbe über CSS-Klasse) */
const RG_SYMBOL: Record<string, { icon: string; klasse: string }> = {
  '1': { icon: 'receipt', klasse: 'offen' },  // in Bearbeitung
  '2': { icon: 'receipt', klasse: 'offen' },  // gedruckt, noch nicht versendet
  '3': { icon: 'email', klasse: 'versendet' },
  '5': { icon: 'money-bills', klasse: 'teil' },
  '4': { icon: 'paid-leave', klasse: 'bezahlt' },
  '6': { icon: 'decline', klasse: 'ausgefallen' },
  '7': { icon: 'combine', klasse: 'bezahlt' },  // in eine andere Rechnung zusammengefasst
};

/** Farbe der Führungslinie je Statusgruppe der Personenliste (erste Ziffer der Gruppe, wie RG_SYMBOL) */
const GRUPPE_KLASSE: Record<string, string> = { '0': 'ohne', '1': 'offen', '2': 'offen', '3': 'versendet', '4': 'bezahlt', '5': 'teil', '6': 'ausgefallen', '7': 'bezahlt' };
const ZU_SCHLUESSEL = 'tco.halle.gruppenZu';

/** Bisherige oder neue Ansicht – jeder Benutzer schaltet selbst um (Knopf im Kopf), Vorgabe ist die bisherige */
export function Hallenabrechnung() {
  return useEinstellung('halle.ansicht') === 'neu' ? <RechnungenNeu rechnungen={(leiste) => <HallenSeite neu leiste={leiste} />} /> : <HallenSeite />;
}

/** Arbeitsvorrat der neuen Ansicht bleibt beim Wechsel zwischen Seiten erhalten */
const merkNeu = { vorrat: 'abrechnen' as Vorrat, suche: '' };

/**
 * Die Seite in beiden Ansichten: `neu` zeigt statt der Filter den Arbeitsvorrat, eine Liste in Klartext und je Rechnung den
 * nächsten Schritt (26.12.2026, Torsten: „als neue Version zur Auswahl, die alte Logik und Optik bleibt bestehen“). Daten,
 * Dialoge und Abläufe sind dieselben – nur die Darstellung unterscheidet sich.
 */
function HallenSeite({ neu = false, leiste }: { neu?: boolean; leiste?: ReactNode }) {
  const can = useCan();
  const navigate = useNavigate();
  // Absprung aus anderen Apps (z. B. Sponsoren): ?kunde=NAME&rgnr=JJJJ_nnn öffnet die Person mit der Rechnung – alle Status
  const [params] = useSearchParams();
  const ziel = useState(() => {
    const k = params.get('kunde');
    if (k) Object.assign(merk, { kunde: k, status: ['1', '2', '3', '4', '5', '6'], suche: '', zahlweg: '' });
    return params.get('rgnr');
  })[0];
  const edit = can('tco.halle:edit');
  const versand = can('tco.halle:versand');
  const [status, setStatus] = useState(merk.status);
  const [von, setVon] = useState(merk.von);
  const [bis, setBis] = useState(merk.bis);
  const [mitBuchungen, setMitBuchungen] = useState(merk.buchungen);
  const [suche, setSuche] = useState(merk.suche);
  const [sort, setSort] = useState(merk.sort);
  const [zahlweg, setZahlweg] = useState<Zahlweg>(merk.zahlweg);
  const [kunde, setKunde] = useState<string | null>(merk.kunde);
  /** neue Ansicht: gewählter Arbeitsvorrat und Suche */
  const [vorrat, setVorrat] = useState<Vorrat>(ziel ? 'erledigt' : merkNeu.vorrat);
  const [sucheNeu, setSucheNeu] = useState(merkNeu.suche);
  Object.assign(merkNeu, { vorrat, suche: sucheNeu });
  const [liste, setListe] = useState<{ personen: Person[]; gesamtOffen: number } | null>(null);
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [rgnr, setRgnr] = useState<string | null>(ziel);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [csvAblage, setCsvAblage] = useState(false);
  /** Dialog vor dem EP3-Import über n8n: Standardzeitraum oder Buchungen ab Datum nachladen (#103) */
  const [ep3Dlg, setEp3Dlg] = useState(false);
  const an = useFunktion();
  const ep3An = an('tco.halle.ep3import');
  /**
   * EP3-Abgleich (#20): simulierter Import (nichts wird geschrieben) – fehlen im Portal Buchungen, die in den letzten 5 Tagen in EP3
   * angelegt wurden? Ohne Abweichung sind die Knöpfe „EP3 importieren“ und „CSV-Datei“ ausgeblendet.
   */
  const [abgleich, setAbgleich] = useState<Abgleich | null>(null);
  const [abgleichLaeuft, setAbgleichLaeuft] = useState(false);
  /** Personen mit Buchungen, die der Import in dieser Sitzung neu ergänzt hat – bewusst nicht in `merk`, entfällt beim Neuladen */
  const [importiert, setImportiert] = useState<Set<string>>(new Set());

  // Dialoge
  const [pdf, setPdf] = useState<string | null>(null);
  const [posDlg, setPosDlg] = useState(false);
  const [mail, setMail] = useState<string[] | null>(null);
  const [wa, setWa] = useState<string[] | null>(null);
  const [mailtext, setMailtext] = useState<string | null>(null);
  const [zahlungen, setZahlungen] = useState<Rechnung | null>(null);
  const [versionen, setVersionen] = useState<PaperlessInfo | null>(null);
  const [auto, setAuto] = useState(false);
  const [sammel, setSammel] = useState(false);
  const [sammelVersand, setSammelVersand] = useState(false);
  /** Dialog „Rechnungen zusammenfassen“: Ausgangsrechnung */
  const [zusammen, setZusammen] = useState<string | null>(null);
  const [winter, setWinter] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [protokoll, setProtokoll] = useState<Protokoll | null>(null);

  Object.assign(merk, { status, von, bis, buchungen: mitBuchungen, suche, sort, kunde, zahlweg });
  // neue Ansicht: Der Arbeitsvorrat bestimmt die Auswahl – alles Offene mit Buchungen, Erledigtes erst beim Öffnen. Mit Absprung (?kunde=…&rgnr=…)
  // oder Suche alle Status. Die Abfrage hängt nur davon ab, ob gesucht wird – nicht vom Suchtext (kein Nachladen je Tastendruck).
  const gesucht = neu && wirdGesucht(sucheNeu);
  const selQs = neu ? qs(ziel ? { status: '1,2,3,4,5,6,7', buchungen: '1' } : vorratAbfrage(vorrat, gesucht ? 'x' : ''))
    : qs({ status: status.join(','), von, bis, buchungen: mitBuchungen ? '1' : '0', zahlweg });

  const ladeListe = useCallback(async () => {
    try {
      setListe(await api.get(`${H}/personen${selQs}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [selQs]);

  const ladeDetail = useCallback(async (k: string | null) => {
    if (!k) { setDetail(null); return; }
    try {
      const d = await api.get<PersonDetail>(`${H}/person${selQs}&kunde=${encodeURIComponent(k)}`);
      setDetail(d);
      // Hinweise der Liste mit dem frisch ermittelten Stand der Person abgleichen
      setListe((l) => (l ? { ...l, personen: l.personen.map((p) => (p.kunde === d.kunde ? { ...p, probleme: d.probleme ?? [] } : p)) } : l));
      setRgnr((alt) => (alt && d.rechnungen.some((r) => r.rgnr_txt === alt) ? alt : d.rechnungen.length === 1 ? d.rechnungen[0].rgnr_txt : null));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [selQs]);

  useEffect(() => { ladeListe(); }, [ladeListe]);
  const abgleichen = useCallback(async () => {
    // Funktionsschalter (#232, F1): ohne EP3-Import kein Abgleich – damit erscheinen auch die Import-Knöpfe nicht
    if (!edit || !ep3An) return;
    setAbgleichLaeuft(true);
    try { setAbgleich(await api.get<Abgleich>(`${H}/import/abgleich`)); }
    catch (e) { setAbgleich({ pruefbar: false, text: (e as Error).message, fehlend: [] }); }
    finally { setAbgleichLaeuft(false); }
  }, [edit, ep3An]);
  useEffect(() => { abgleichen(); }, [abgleichen]);
  /** Import-Knöpfe nur bei Abweichung oder wenn der Abgleich nicht möglich war */
  const importNoetig = !!abgleich && (!abgleich.pruefbar || abgleich.fehlend.length > 0);
  useEffect(() => { ladeDetail(kunde); }, [kunde, ladeDetail]);

  const neuLaden = async () => { await Promise.all([ladeListe(), ladeDetail(kunde)]); };

  /** Aktion mit Meldung und Neuladen */
  const tun = async (fn: () => Promise<{ text?: string; warnungen?: string[] } | void>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r && r.text) toast(r.text, 5000);
      if (r && r.warnungen?.length) setError(r.warnungen.join(' · '));
      await neuLaden();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // --------------------------------------------------------------- Import
  async function csvImport(files: FileList | File[] | null) {
    if (!files?.length) return;
    const zeilen: Protokoll['zeilen'] = [];
    await tun(async () => {
      for (const f of Array.from(files)) {
        try {
          const r = await api.post<{ ok?: boolean; text: string; details?: ImportDetail[]; personenNeu?: string[] }>(`${H}/import/datei`, { name: f.name, data: await dateiLesen(f) });
          zeilen.push({ quelle: f.name, ok: r.ok ?? true, text: r.text, details: r.details, personenNeu: r.personenNeu });
        } catch (e) { zeilen.push({ quelle: f.name, ok: false, text: (e as Error).message }); }
      }
    });
    setProtokoll({ titel: 'Protokoll CSV-Import', zeilen });
    neueMerken(zeilen);
    abgleichen();
  }

  const n8nImport = (ab: string | null) => tun(async () => {
    setEp3Dlg(false);
    const r = await api.post<{ datei: string; ok: boolean; text: string; details?: ImportDetail[]; personenNeu?: string[] }[]>(`${H}/import/n8n`, ab ? { ab } : {});
    const zeilen = r.map((x) => ({ quelle: x.datei, ok: x.ok, text: x.text, details: x.details, personenNeu: x.personenNeu }));
    setProtokoll({ titel: 'Protokoll EP3-Import', zeilen });
    neueMerken(zeilen);
    abgleichen();
  });

  /** Personen mit neu ergänzten Buchungen aus dem Protokoll übernehmen (Symbol der Zeile „n×“ wird rot) */
  function neueMerken(zeilen: Protokoll['zeilen']) {
    // nur der jeweils letzte Import zählt
    setImportiert(new Set(zeilen.flatMap((z) => z.personenNeu ?? [])));
  }

  // --------------------------------------------------------------- Personenliste
  const personen = useMemo(() => {
    const s = suche.trim().toLowerCase();
    const l = (liste?.personen ?? []).filter((p) => !s || p.name.toLowerCase().includes(s) || p.rechnungen.some((r) => r.rgnr_txt.includes(s)));
    const cmp: Record<typeof sort, (a: Person, b: Person) => number> = {
      buchungen: (a, b) => b.offeneBuchungen - a.offeneBuchungen || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
      betrag: (a, b) => b.betrag - a.betrag,
    };
    return [...l].sort(cmp[sort]);
  }, [liste, suche, sort]);
  const gruppen = useMemo(() => [...new Set(personen.map((p) => p.gruppe))].sort(), [personen]);
  // eingeklappte Statusgruppen – je Browser gemerkt
  const [zu, setZu] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem(ZU_SCHLUESSEL) ?? '[]')); } catch { return new Set(); } });
  const umschalten = (g: string) => setZu((alt) => {
    const neu = new Set(alt);
    if (neu.has(g)) neu.delete(g); else neu.add(g);
    try { localStorage.setItem(ZU_SCHLUESSEL, JSON.stringify([...neu])); } catch { /* egal */ }
    return neu;
  });

  const rechnung = detail?.rechnungen.find((r) => r.rgnr_txt === rgnr) ?? null;
  // neue Ansicht: Kennzahlen und Liste des Arbeitsvorrats
  const alle = useMemo(() => liste?.personen ?? [], [liste]);
  // die Suche lädt alle Status: Die Kacheln zählen weiter nur die offene Arbeit
  const kennzahlen = useMemo(() => vorratKennzahlen(gesucht ? alle.filter(hatOffenes) : alle), [alle, gesucht]);
  // „Erledigt“ lädt eine andere Auswahl: die Zahlen der übrigen Kacheln bleiben so lange stehen
  const kennzahlenGemerkt = useRef<typeof kennzahlen | null>(null);
  if (liste && (gesucht || vorrat !== 'erledigt')) kennzahlenGemerkt.current = kennzahlen;
  const imVorrat = useMemo(() => vorratListe(alle, vorrat, sucheNeu), [alle, vorrat, sucheNeu]);
  const vorratText = VORRAT.find((v) => v.key === vorrat)!;

  const header = (
    <Filters>
      <Filter label="Status" width="18rem">
        <MultiComboBox style={{ width: '100%' }} placeholder="alle"
                       onSelectionChange={(e) => setStatus(e.detail.items.map((i) => (i as HTMLElement).dataset.key!))}>
          {Object.entries(RG_STATUS).map(([k, t]) => <MultiComboBoxItem key={k} data-key={k} text={`${k} – ${t}`} selected={status.includes(k)} />)}
        </MultiComboBox>
      </Filter>
      <Filter label="Druckdatum" width="15rem">
        <DateRangePicker style={{ width: '100%' }} placeholder="alle" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd"
                         value={von ? `${von} - ${bis || von}` : ''}
                         onChange={(e) => {
                           const [a, b] = (e.detail.value || '').split(' - ');
                           setVon(a || ''); setBis(b || a || '');
                         }} />
      </Filter>
      <Filter label="Person / Rechnung" width="14rem">
        <Input style={{ width: '100%' }} icon={<span />} placeholder="Name oder Nummer" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} />
      </Filter>
      <Filter label="Zahlweg" width="17rem">
        <Select style={{ width: '100%' }} onChange={(e) => {
          const z = ((e.detail.selectedOption as HTMLElement).dataset.key ?? '') as Zahlweg;
          setZahlweg(z);
          // Vorkasse-Rechnungen sind meist schon bezahlt – „Bezahlt“ beim Wechsel auf einen Zahlweg mit anzeigen
          if (z && !status.includes('4')) setStatus([...status, '4']);
        }}>
          {(Object.keys(ZAHLWEG_TEXT) as Zahlweg[]).map((z) => <Option key={z || 'alle'} data-key={z} selected={zahlweg === z}>{ZAHLWEG_TEXT[z]}</Option>)}
        </Select>
      </Filter>
      <Filter label="Offene Buchungen">
        <Switch checked={mitBuchungen} onChange={(e) => setMitBuchungen(e.target.checked)} />
      </Filter>
      <HeaderKpi label="Gesamt offen" value={eur(liste?.gesamtOffen)} state={(liste?.gesamtOffen ?? 0) > 0 ? 'Critical' : 'None'} />
    </Filters>
  );

  return (
    <AppPage varianten={neu ? undefined : { repid: 'tco.halle', ansicht: { status, von, bis, mitBuchungen, suche, sort, zahlweg }, onAnwenden: (a) => { setStatus(feld(a, 'status', status)); setVon(feld(a, 'von', von)); setBis(feld(a, 'bis', bis)); setMitBuchungen(feld(a, 'mitBuchungen', mitBuchungen)); setSuche(feld(a, 'suche', suche)); setSort(feld(a, 'sort', sort)); setZahlweg(feld(a, 'zahlweg', '' as Zahlweg)); } }}
      title="Rechnungen verwalten" subtitle={neu ? 'Halle, Winterrunde, Sponsoren, Gutscheine: abrechnen, versenden, Zahlung verfolgen' : undefined}
      header={neu ? undefined : header}
      actions={neu ? <>
        {edit && an('tco.halle.auto') && <Button icon="add-process" design="Emphasized" tooltip="Alle gespielten Buchungen in einem Lauf den Rechnungen zuordnen – mit Vorschau" onClick={() => setAuto(true)}>Alle abrechnen</Button>}
        {edit && an('tco.halle.sammelrechnung') && <Button icon="create-form" onClick={() => setSammel(true)}>Rechnung ohne Buchung</Button>}
        {versand && an('tco.halle.sammelversand') && <Button icon="paper-plane" tooltip="Rechnungen „In Bearbeitung“ gesammelt drucken und per E-Mail versenden" onClick={() => setSammelVersand(true)}>Sammelversand</Button>}
        <MenuButton text="Mehr" items={[
          { text: 'Hallenpreise', icon: 'lead', onClick: () => navigate('/tco/hallenpreise') },
          { text: 'EP3 abgleichen', icon: 'synchronize', hidden: !edit || !ep3An, disabled: abgleichLaeuft, onClick: abgleichen },
          { text: 'EP3-Buchungen importieren', icon: 'upload', hidden: !edit || !ep3An || !importNoetig, onClick: () => setEp3Dlg(true) },
          { text: 'EP3-Export einlesen (CSV)', icon: 'upload', hidden: !edit || !ep3An || !importNoetig, onClick: () => setCsvAblage(true) },
        ]} />
        <HalleAnsichtKnopf nach="bisher" />
      </> : <>
        {edit && abgleichLaeuft && <BusyIndicator active size="S" title="EP3 wird abgeglichen" />}
        {edit && !abgleichLaeuft && abgleich?.pruefbar && !abgleich.fehlend.length && (
          <ObjectStatus state="Positive" showDefaultIcon title={abgleich.text}>EP3 abgeglichen</ObjectStatus>
        )}
        {edit && <Button icon="synchronize" design="Transparent" disabled={abgleichLaeuft} tooltip={abgleich?.text ?? 'EP3 abgleichen (nur prüfen, nichts wird importiert)'} onClick={abgleichen} />}
        {edit && importNoetig && <ImportKnopf tooltip="EP3-Buchungen über n8n importieren" onClick={() => setEp3Dlg(true)} />}
        {edit && importNoetig && <Button icon="upload" onClick={() => setCsvAblage(true)}>CSV-Datei</Button>}
        {edit && an('tco.halle.auto') && <Button icon="add-process" onClick={() => setAuto(true)}>Automatisch zuordnen</Button>}
        {edit && an('tco.halle.sammelrechnung') && <Button icon="create-form" onClick={() => setSammel(true)}>Rechnung ohne Buchung</Button>}
        {an('tco.halle.winterkontrolle') && <Button icon="checklist" tooltip="Alle eingesetzten Spieler der Winterhallenrunde: abgerechnet, offen oder ausgelassen – mit Rechnung und Zahler" onClick={() => setWinter(true)}>Kontrolle Winterhallenrunde</Button>}
        {versand && an('tco.halle.sammelversand') && <Button icon="paper-plane" tooltip="Rechnungen „In Bearbeitung“ gesammelt drucken und per E-Mail versenden" onClick={() => setSammelVersand(true)}>Sammelversand</Button>}
        <Button icon="lead" onClick={() => navigate('/tco/hallenpreise')}>Hallenpreise</Button>
        <HalleAnsichtKnopf nach="neu" />
      </>}
    >
      <AblageDialog open={csvAblage} titel="EP3-Export einlesen (CSV)" onClose={() => setCsvAblage(false)} accept=".csv,.txt,text/csv,text/plain"
                    feldTitel="CSV-Dateien hier ablegen" text="Buchungs- und Kundenexport aus EP3 hierher ziehen oder klicken zum Auswählen – das Ergebnis erscheint als Protokoll."
                    ziel={{ titel: 'Rechnungen verwalten (CSV-Import)', annehmen: (f) => { csvImport(f); } }} />
      {leiste}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {neu && <VorratKacheln kennzahlen={kennzahlenGemerkt.current} vorrat={gesucht ? null : vorrat} suche={sucheNeu} setSuche={setSucheNeu}
                             onWahl={(v) => { setVorrat(v); setSucheNeu(''); if (v !== vorrat || gesucht) { setKunde(null); setRgnr(null); } }} />}
      {edit && abgleich && importNoetig && (
        <MessageStrip design={abgleich.pruefbar ? 'Critical' : 'Information'} hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {abgleich.text}
          {abgleich.fehlend.length > 0 && ' ' + abgleich.fehlend.slice(0, 8).map((f) =>
            `${f.kunde || 'ohne Namen'} ${f.datum.split('-').reverse().join('.')} ${f.von ?? ''}${f.bis ? `–${f.bis}` : ''}${f.platz ? ` (${f.platz})` : ''}`).join(' · ')
            + (abgleich.fehlend.length > 8 ? ` · … und ${abgleich.fehlend.length - 8} weitere` : '')}
        </MessageStrip>
      )}
      <BusyIndicator active={busy} delay={300} style={{ width: '100%', display: 'block' }}>
        {/* genau ein Kind: der BusyIndicator legt Kinder sonst als zentrierte Flex-Zeile aus (Liste rückte in die Mitte) */}
        <div className="portal-busy-inhalt">
        <MasterDetail
          masterWidth="26rem" gleicheHoehe
          emptyTitle="Keine Person ausgewählt" emptyText="Links eine Person wählen, um Buchungen und Rechnungen zu bearbeiten."
          onBack={() => { setKunde(null); setRgnr(null); }}
          masterHead={neu ? <Title level="H5">{gesucht ? 'Suchtreffer' : vorratText.text} <span className="portal-muted">({imVorrat.length})</span></Title> : (
            <FlexBox justifyContent="SpaceBetween" alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem' }}>
              <Title level="H5">Personen <span className="portal-muted">({personen.length})</span></Title>
              <SegmentedButton onSelectionChange={(e) => setSort((e.detail.selectedItems[0] as HTMLElement).dataset.key as typeof sort)}>
                <SegmentedButtonItem data-key="buchungen" selected={sort === 'buchungen'}>Buchungen</SegmentedButtonItem>
                <SegmentedButtonItem data-key="name" selected={sort === 'name'}>Name</SegmentedButtonItem>
                <SegmentedButtonItem data-key="betrag" selected={sort === 'betrag'}>Betrag</SegmentedButtonItem>
              </SegmentedButton>
            </FlexBox>
          )}
          master={neu ? (
            <List selectionMode="Single" noDataText={!liste ? 'Wird geladen …' : gesucht ? 'Keine Person und keine Rechnung gefunden – gesucht wurde in allen Status' : vorratText.leer}
                  onItemClick={(e) => { const k = (e.detail.item as HTMLElement).dataset.kunde; if (k) { setKunde(k); setRgnr(null); } }}>
              {imVorrat.map((p) => (
                <ListItemCustom key={p.kunde} data-kunde={p.kunde} selected={p.kunde === kunde} className="portal-hp-eintrag">
                  <div className="portal-hp">
                    <div className="portal-hp__kopf">
                      <span className="portal-hp__name">{p.name}</span>
                      <span className="portal-hp__summe">{eur(vorratBetrag(p, gesucht ? ersterVorrat(p) : vorrat))}</span>
                    </div>
                    <span className="portal-muted portal-small">{personZeile(p)}</span>
                    {p.probleme?.map((x) => (
                      <div key={x.art} className={`portal-hp__problem portal-hp__problem--${x.schwere}`} title={x.text}>
                        <Icon name={PROBLEM_ICON[x.art]} className="portal-hp__symbol" />
                        <span>{x.text}</span>
                      </div>
                    ))}
                    {(p.vorkasseOffen ?? 0) > 0 && (
                      <div className="portal-hp__problem portal-hp__problem--Information">
                        <Icon name="credit-card" className="portal-hp__symbol" />
                        <span>{p.vorkasseOffen}× Vorkasse offen – Zahlung läuft</span>
                      </div>
                    )}
                  </div>
                </ListItemCustom>
              ))}
            </List>
          ) : (
            <List selectionMode="Single" noDataText={liste ? 'Keine Personen in der Selektion' : 'Wird geladen …'}
                  onItemClick={(e) => {
                    // Klick auf einen Gruppenkopf (Auf-/Zuklappen) darf die gewählte Person nicht abwählen
                    const k = (e.detail.item as HTMLElement).dataset.kunde;
                    if (!k) return;
                    setKunde(k); setRgnr(null);
                  }}>
              {gruppen.map((g) => {
                const inGruppe = personen.filter((p) => p.gruppe === g);
                const offen = !zu.has(g);
                const klasse = GRUPPE_KLASSE[g.charAt(0)] ?? 'ohne';
                return (
                <ListItemGroup key={g} headerAccessibleName={g} className={`portal-hp-gruppe portal-hp-gruppe--${klasse}`}
                               header={
                                 <div className="portal-hp-gruppe__kopf" role="button" tabIndex={0} aria-expanded={offen}
                                      title={offen ? 'Gruppe zuklappen' : 'Gruppe aufklappen'}
                                      onClick={(e) => { e.stopPropagation(); umschalten(g); }}
                                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); umschalten(g); } }}>
                                   <Icon name={offen ? 'navigation-down-arrow' : 'navigation-right-arrow'} className="portal-hp-gruppe__pfeil" />
                                   <span className="portal-hp-gruppe__titel">{g} <span className="portal-muted">({inGruppe.length})</span></span>
                                   <span className="portal-hp-gruppe__summe">{eur(inGruppe.reduce((s, p) => s + p.betrag, 0))}</span>
                                 </div>
                               }>
                  {offen && inGruppe.map((p) => (
                    <ListItemCustom key={p.kunde} data-kunde={p.kunde} selected={p.kunde === kunde} className="portal-hp-eintrag">
                      <div className="portal-hp">
                        <div className="portal-hp__kopf">
                          <span className="portal-hp__name">
                            {p.probleme?.length ? <Icon name={p.probleme.some((x) => x.schwere === 'Negative') ? 'message-error' : 'message-warning'}
                                                         className={`portal-hp__warn portal-hp__warn--${p.probleme.some((x) => x.schwere === 'Negative') ? 'Negative' : 'Critical'}`}
                                                         accessibleName="Problem bei der Rechnungserstellung" /> : null}
                            {p.name}
                          </span>
                          <span className="portal-hp__summe">{eur(p.betrag)}</span>
                        </div>
                        {/* Probleme direkt in der Liste – ohne die Detailsicht zu öffnen */}
                        {p.probleme?.map((x) => (
                          <div key={x.art} className={`portal-hp__problem portal-hp__problem--${x.schwere}`} title={x.text}>
                            <Icon name={PROBLEM_ICON[x.art]} className="portal-hp__symbol" />
                            <span>{x.text}</span>
                          </div>
                        ))}
                        {/* jede Rechnung der Person in der Selektion mit Status und offenem Betrag */}
                        {/* je Rechnung: Symbol nach Status (ohne Text), Rechnungsnummer, Betrag */}
                        {[...p.rechnungen].sort((a, b) => a.status.localeCompare(b.status) || b.rgnr_txt.localeCompare(a.rgnr_txt)).map((r) => {
                          const st = RG_SYMBOL[r.status] ?? RG_SYMBOL['1'];
                          return (
                            <div key={r.rgnr_txt} className={`portal-hp__rg portal-hp__rg--${st.klasse}`} title={RG_STATUS[r.status] ?? r.status}>
                              {r.status === '5' ? (
                                <Button design="Transparent" icon={st.icon} className="portal-hp__knopf" tooltip={`Teilbezahlt – Zahlungen anzeigen`}
                                        onClick={(e) => { e.stopPropagation(); setZahlungen({ rgnr_txt: r.rgnr_txt, betrag: r.betrag, gezahlt: r.betrag - r.offen } as Rechnung); }} />
                              ) : <Icon name={st.icon} className="portal-hp__symbol" />}
                              <span className="portal-hp__nr">
                                {r.rgnr_txt}
                                {r.online && <Icon name="credit-card" className="portal-hp__online" accessibleName={onlineText(r.online)} title={onlineText(r.online)} />}
                              </span>
                              <span className="portal-hp__betrag">
                                {r.status === '5' ? <>{eur(r.offen)} <span className="portal-muted">von {eur(r.betrag)}</span></>
                                  : rgErledigt(r.status) ? eur(r.betrag) : eur(r.offen)}
                              </span>
                            </div>
                          );
                        })}
                        {p.offeneBuchungen > 0 && (
                          <div className={`portal-hp__rg portal-hp__rg--offen${importiert.has(p.kunde) ? ' portal-hp__rg--importiert' : ''}`}
                               title={`${p.offeneBuchungen} Buchung(en) ohne Rechnung${importiert.has(p.kunde) ? ' – beim letzten Import ergänzt' : ''}`}>
                            <Icon name="collections-insight" className="portal-hp__symbol" />
                            <span className="portal-hp__nr portal-muted">{p.offeneBuchungen}×</span>
                            <span className="portal-hp__betrag">{eur(p.betragBuchungen)}</span>
                          </div>
                        )}
                        {/* Vorkasse läuft: Die Rechnung entsteht erst mit der Online-Zahlung */}
                        {(p.vorkasseOffen ?? 0) > 0 && (
                          <div className="portal-hp__problem portal-hp__problem--Information" title="Vorkasse offen – die Zahlung per SumUp/PayPal läuft, die Rechnung entsteht mit der Zahlung">
                            <Icon name="credit-card" className="portal-hp__symbol" />
                            <span>{p.vorkasseOffen}× Vorkasse offen – Zahlung läuft</span>
                          </div>
                        )}
                      </div>
                    </ListItemCustom>
                  ))}
                </ListItemGroup>
                );
              })}
            </List>
          )}
          detail={detail ? (
            <PersonPanel
              neu={neu} d={detail} rgnr={rgnr} setRgnr={setRgnr} rechnung={rechnung} edit={edit} versand={versand} tun={tun}
              onSchliessen={() => { setKunde(null); setRgnr(null); }}
              onPdf={(nr) => setPdf(nr)} onPosition={() => setPosDlg(true)} onMail={(nrs) => setMail(nrs)} onWa={(nrs) => setWa(nrs)}
              onMailtext={(nr) => setMailtext(nr)} onZahlungen={setZahlungen} onVersionen={setVersionen} onConfirm={setConfirm}
              onZusammenfassen={setZusammen}
            />
          ) : null}
        />
        </div>
      </BusyIndicator>

      <PdfDialog url={pdf ? `${H}/rechnungen/${encodeURIComponent(pdf)}/pdf` : null} title={`Druckvoransicht Rechnung ${pdf ?? ''}`}
                 filename={`Rechnung_${pdf}.pdf`} onClose={() => setPdf(null)}
                 actions={versand && pdf ? (
                   <Button design="Emphasized" icon="print" onClick={() => {
                     const nr = pdf;
                     setPdf(null);
                     tun(() => api.post(`${H}/rechnungen/${encodeURIComponent(nr)}/drucken`));
                   }}>Drucken und ablegen</Button>
                 ) : undefined} />
      <PositionDialog open={posDlg} rgnr={rgnr} onClose={() => setPosDlg(false)}
                      onSaved={(t) => { setPosDlg(false); toast(t, 5000); neuLaden(); }} />
      <MailDialog rgnrs={mail} detail={detail} onClose={() => setMail(null)} onDone={(t, w) => { setMail(null); toast(t, 5000); if (w?.length) setError(w.join(' · ')); neuLaden(); }} />
      <WhatsAppDialog rgnrs={wa} detail={detail} onClose={() => { setWa(null); neuLaden(); }} onDone={(t) => { setWa(null); toast(t, 5000); neuLaden(); }} />
      <MailtextDialog rgnr={mailtext} onClose={() => setMailtext(null)} />
      <ZahlungenDialog rechnung={zahlungen} onClose={() => setZahlungen(null)} />
      <ProtokollDialog p={protokoll} onClose={() => setProtokoll(null)} />
      {ep3Dlg && <Ep3ImportDialog onClose={() => setEp3Dlg(false)} onStart={n8nImport} />}
      <VersionenDialog info={versionen} onClose={() => setVersionen(null)} />
      <AutoDialog open={auto} onClose={() => setAuto(false)} onDone={(t) => { setAuto(false); toast(t, 6000); neuLaden(); }} />
      <SammelDialog open={sammel} onClose={() => setSammel(false)} onDone={(t) => { setSammel(false); toast(t, 6000); neuLaden(); }} />
      <WinterKontrolleDialog open={winter} onClose={() => setWinter(false)} onAbrechnen={edit && an('tco.halle.sammelrechnung') ? () => { setWinter(false); setSammel(true); } : undefined} />
      <ZusammenfassenDialog rgnr={zusammen} onClose={() => setZusammen(null)}
                            onDone={(t, ziel, kunde, w) => { setZusammen(null); toast(t, 6000); if (w.length) setError(w.join(' · ')); setKunde(kunde); setRgnr(ziel); neuLaden(); }} />
      <SammelVersandDialog open={sammelVersand} onClose={() => setSammelVersand(false)} onDone={(t) => { setSammelVersand(false); toast(t, 6000); neuLaden(); }} />
      <ConfirmDialog open={!!confirm} title={confirm?.titel ?? ''} text={confirm?.text ?? ''} askReason={confirm?.grund}
                     danger={confirm?.danger} confirmText={confirm?.ok}
                     onCancel={() => setConfirm(null)}
                     onConfirm={(grund) => { const c = confirm!; setConfirm(null); tun(() => c.run(grund)); }} />
    </AppPage>
  );
}

// ===========================================================================
// Detailbereich einer Person
// ===========================================================================

function PersonPanel(props: {
  /** neue Ansicht: je Rechnung ein Knopf für den nächsten Schritt, Rest im Menü „…“; darüber der nächste Schritt der Person */
  neu?: boolean;
  d: PersonDetail; rgnr: string | null; setRgnr: (r: string | null) => void; rechnung: Rechnung | null; edit: boolean; versand: boolean;
  tun: (fn: () => Promise<{ text?: string; warnungen?: string[] } | void>) => Promise<void>;
  onSchliessen: () => void; onPdf: (nr: string) => void; onPosition: () => void; onMail: (nrs: string[]) => void; onWa: (nrs: string[]) => void;
  onMailtext: (nr: string) => void; onZahlungen: (r: Rechnung) => void; onVersionen: (i: PaperlessInfo) => void; onConfirm: (c: Confirm) => void;
  /** Dialog „Rechnungen zusammenfassen“ zu dieser Ausgangsrechnung öffnen */
  onZusammenfassen: (rgnr: string) => void;
}) {
  const { d, rgnr, setRgnr, rechnung, edit, versand, tun } = props;
  /** Funktionsschalter (#232, F1): der Versand per WhatsApp lässt sich abschalten */
  const waAn = useFunktion()('tco.halle.whatsapp');
  const k = d.kontakt;
  const aenderbar = d.rechnungen.filter((r) => r.aenderbar);
  const hz = d.hauptzahler ?? null;
  // offene Vorkasse: Die Rechnung entsteht mit der Online-Zahlung, nicht hier
  const vergangene = d.buchungen.filter((b) => b.vergangen && b.vorkasse?.status !== 'OFFEN');
  const ozAdmin = useCan()('tco.onlinezahlung:admin');
  const [pos, setPos] = useState<Position[] | null>(null);
  const [pl, setPl] = useState<PaperlessInfo | null>(null);
  const [posText, setPosText] = useState<Position | null>(null);
  const [anschrift, setAnschrift] = useState(false);
  const [irrelevant, setIrrelevant] = useState<{ bid: string; datum: string; termine: number; time_start: string; time_ende: string }[] | null>(null);
  // gewählte (änderbare) Rechnung gegen gleichzeitige Bearbeitung sperren
  const sperre = useSperre('RECHNUNG', rechnung?.aenderbar ? rechnung.rgnr_txt : null, edit, { bezeichnung: rechnung ? `Hallenrechnung ${rechnung.rgnr_txt}` : undefined });
  const rgEdit = edit && sperre.eigen;

  useEffect(() => {
    setPos(null);
    setPl(null);
    if (!rgnr) return;
    api.get<{ positionen: Position[] }>(`${H}/rechnungen/${encodeURIComponent(rgnr)}`).then((r) => setPos(r.positionen)).catch(() => setPos([]));
    api.get<PaperlessInfo>(`${H}/rechnungen/${encodeURIComponent(rgnr)}/paperless`).then(setPl).catch(() => setPl(null));
  }, [rgnr, d]);

  const post = (url: string, body?: unknown) => () => api.post<{ text: string }>(url, body);
  const rgUrl = (nr: string) => `${H}/rechnungen/${encodeURIComponent(nr)}`;
  const zuordnen = (ziel: string, buchungen: Buchung[]) => tun(async () => {
    const r = await api.post<{ rgnr_txt: string; text: string }>(`${H}/zuordnen`, {
      rgnr: ziel, kunde: d.kunde, buchungen: buchungen.map((b) => ({ bid: b.bid, datum: b.datum })),
    });
    setRgnr(r.rgnr_txt);
    return r;
  });

  const rgMenu = (r: Rechnung) => [
    { text: 'Druckvoransicht', icon: 'show', hidden: r.status === '7', onClick: () => props.onPdf(r.rgnr_txt) },
    { text: 'Drucken und in Paperless ablegen', icon: 'print', hidden: !versand || r.status === '7', onClick: () => tun(post(`${rgUrl(r.rgnr_txt)}/drucken`)) },
    { text: `Per E-Mail senden${d.kanal === 'E' ? ' (bevorzugt)' : ''}`, icon: 'email', hidden: !versand || r.status === '7', disabled: !k?.email, onClick: () => props.onMail([r.rgnr_txt]) },
    { text: `Per WhatsApp senden${d.kanal === 'W' ? ' (bevorzugt)' : ''}`, icon: 'discussion', hidden: !versand || !waAn || r.status === '7', disabled: !k?.mobil, onClick: () => props.onWa([r.rgnr_txt]) },
    { text: 'E-Mail-Text anzeigen', icon: 'document-text', hidden: r.status === '7', onClick: () => props.onMailtext(r.rgnr_txt) },
    // Familie: Rechnungen in eine fassen (Ausgangsrechnung gibt ab oder nimmt auf)
    { text: 'Rechnungen zusammenfassen …', icon: 'combine', hidden: !edit || !r.aenderbar, onClick: () => props.onZusammenfassen(r.rgnr_txt) },
    ...(r.status === '7' ? [r.rgnr_txt] : (r.aufgenommen ?? []).map((q) => q.rgnr)).map((q) => ({
      text: r.status === '7' ? 'Zusammenfassung zurücknehmen' : `${q} wieder herauslösen`, icon: 'undo', hidden: !edit,
      onClick: () => props.onConfirm({
        titel: `Zusammenfassung zurücknehmen`, ok: 'Zurücknehmen',
        text: `Die Positionen von ${q} gehen aus ${r.status === '7' ? r.zusammengefasst_in : r.rgnr_txt} zurück auf ${q}. Gedruckte Rechnungen bitte danach neu drucken.`,
        run: async () => { const x = await api.post<{ text: string; warnungen?: string[] }>(`${rgUrl(q)}/zuruecknehmen`); toast(x.text, 6000); },
      }),
    })),
    { text: 'Als versendet markieren', icon: 'paper-plane', hidden: !edit || r.status === '7', disabled: ['3', '4', '6'].includes(r.status), onClick: () => tun(post(`${rgUrl(r.rgnr_txt)}/status`, { aktion: 'versendet' })) },
    {
      text: 'Gezahlt', icon: 'paid-leave', hidden: !edit || r.status === '7', disabled: ['4', '6'].includes(r.status),
      onClick: () => props.onConfirm({
        titel: 'Rechnung als gezahlt abschließen', ok: 'Gezahlt',
        text: `Rechnung ${r.rgnr_txt} über ${eur(r.betrag)} als vollständig bezahlt abschließen?${r.offen > 0 && r.gezahlt > 0 ? ` Laut FI-Belegen sind noch ${eur(r.offen)} offen.` : ''}`,
        run: async () => { await post(`${rgUrl(r.rgnr_txt)}/status`, { aktion: 'bezahlt' })(); toast('Rechnung als gezahlt markiert und abgeschlossen'); },
      }),
    },
    {
      // versendet – oder durch Guthaben auf 0 € ausgeglichen (mit dem Versand als bezahlt abgeschlossen, ohne Zahlung)
      text: 'Wieder eröffnen', icon: 'unlocked', hidden: !edit || !(r.status === '3' || (r.status === '4' && Math.abs(r.betrag) < 0.005 && !(r.gezahlt > 0))),
      onClick: () => props.onConfirm({
        titel: `Rechnung ${r.rgnr_txt} wieder eröffnen`, ok: 'Wieder eröffnen', grund: true,
        text: 'Die versendete Rechnung wird wieder änderbar. Die Begründung wird als Notiz am Paperless-Dokument gespeichert.',
        run: async (grund) => {
          const x = await api.post<{ text: string }>(`${rgUrl(r.rgnr_txt)}/status`, { aktion: 'entsperren', begruendung: grund });
          toast(x.text);
        },
      }),
    },
  ];
  // ---- neue Ansicht: ein Knopf je Rechnung, „Abrechnen und senden“ in einem Zug
  /** Versand auf dem bevorzugten Weg der Person; ohne E-Mail und Mobilnummer bleibt der Ausdruck (Druckvoransicht) */
  const senden = (nr: string) => {
    if (d.kanal === 'W' && waAn && k?.mobil) props.onWa([nr]);
    else if (k?.email) props.onMail([nr]);
    else if (waAn && k?.mobil) props.onWa([nr]);
    else props.onPdf(nr);
  };
  const sendenText = d.kanal === 'W' && waAn && k?.mobil ? 'per WhatsApp' : k?.email ? 'per E-Mail' : waAn && k?.mobil ? 'per WhatsApp' : 'als Ausdruck';
  const schrittKnopf = (r: Rechnung) => {
    const menu = rgMenu(r);
    const art = naechsterSchritt(r.status, { edit, versand });
    const gezahlt = menu.find((x) => x.text === 'Gezahlt');
    const haupt = art === 'senden' ? { text: k?.email || (waAn && k?.mobil) ? 'Senden' : 'Drucken', icon: 'paper-plane', stark: true, onClick: () => senden(r.rgnr_txt) }
      : art === 'gezahlt' && gezahlt ? { text: 'Gezahlt', icon: 'paid-leave', stark: false, onClick: gezahlt.onClick }
      : art ? { text: 'Ansehen', icon: 'show', stark: false, onClick: () => props.onPdf(r.rgnr_txt) } : null;
    const rest = [
      ...menu.filter((x) => !(haupt && ((haupt.text === 'Gezahlt' && x.text === 'Gezahlt') || (haupt.text === 'Ansehen' && x.text === 'Druckvoransicht')))),
      { text: 'Dokument in Paperless öffnen', icon: 'pdf-attachment', hidden: !r.doknr, onClick: () => { window.open(`${H}/paperless/${r.doknr}/pdf`, '_blank'); } },
    ];
    return (
      <span className="portal-rv__schritt" onClick={(e) => e.stopPropagation()}>
        {haupt && <Button design={haupt.stark ? 'Emphasized' : 'Default'} onClick={haupt.onClick}>{haupt.text}</Button>}
        <MenuButton icon="overflow" design="Transparent" items={rest} />
      </span>
    );
  };
  const rgColsNeu: AnalyticalTableColumnDefinition[] = [
    {
      Header: 'Rechnung', accessor: 'rgnr_txt', minWidth: 150,
      Cell: ({ row }: Cell) => (
        <FlexBox direction="Column">
          <Text style={{ fontWeight: row.original.rgnr_txt === rgnr ? 'bold' : undefined }}>{row.original.rgnr_txt}</Text>
          <Text className="portal-small portal-muted">{row.original.anzahl} {Number(row.original.anzahl) === 1 ? 'Position' : 'Positionen'} · erstellt {dat(row.original.angelegt_am)}</Text>
        </FlexBox>
      ),
    },
    {
      Header: 'Betrag', accessor: 'betrag', width: 130, hAlign: 'End',
      Cell: ({ row }: Cell) => {
        const r = row.original as Rechnung;
        return (
          <FlexBox direction="Column" alignItems="End">
            <Text>{eur(r.betrag)}</Text>
            {r.gezahlt > 0 && r.status !== '4' && <Text className="portal-small portal-muted">{r.betrag - r.gezahlt < 0 ? `überzahlt ${eur(r.gezahlt - r.betrag)}` : `offen ${eur(r.offen)}`}</Text>}
          </FlexBox>
        );
      },
    },
    {
      Header: 'Stand', accessor: 'status', minWidth: 170,
      Cell: ({ row }: Cell) => {
        const r = row.original as Rechnung;
        return (
          <span>
            <ObjectStatus state={RG_STATE[r.status]}>
              {RG_STATUS[r.status]}{r.status === '7' && r.zusammengefasst_in ? ` in ${r.zusammengefasst_in}` : ''}{r.versendet && r.status !== '7' ? ` am ${dat(r.versendet)}` : ''}
            </ObjectStatus>
            {(r.aufgenommen ?? []).length > 0 && <Text className="portal-small portal-muted" style={{ display: 'block' }}>enthält {(r.aufgenommen ?? []).map((q) => `${q.rgnr} (${q.name})`).join(', ')}</Text>}
            {r.mahnstufe && r.offen > 0 && <ObjectStatus state="Negative" title={`${r.mahnstufe} zugestellt am ${dat(r.gemahnt_am)} (App „Mahnwesen“)`} style={{ marginLeft: '0.5rem' }}>{r.mahnstufe}</ObjectStatus>}
            {r.online && <OnlineTag z={r.online} />}
          </span>
        );
      },
    },
    { Header: 'Nächster Schritt', id: 'schritt', width: 190, hAlign: 'End', disableSortBy: true, Cell: ({ row }: Cell) => schrittKnopf(row.original as Rechnung) },
  ];

  const rgCols: AnalyticalTableColumnDefinition[] = props.neu ? rgColsNeu : [
    { Header: 'Rechnung', accessor: 'rgnr_txt', width: 110, Cell: ({ row }: Cell) => <Text style={{ fontWeight: row.original.rgnr_txt === rgnr ? 'bold' : undefined }}>{row.original.rgnr_txt}</Text> },
    { Header: 'Pos.', accessor: 'anzahl', width: 60, hAlign: 'End' },
    {
      Header: 'Betrag', accessor: 'betrag', width: 150, hAlign: 'End',
      Cell: ({ row }: Cell) => {
        const r = row.original as Rechnung;
        return (
          <FlexBox direction="Column" alignItems="End">
            <Text>{eur(r.betrag)}</Text>
            {r.gezahlt > 0 && (
              <Text style={{ fontSize: 'var(--sapFontSmallSize)', color: 'var(--sapContent_LabelColor)' }}>
                {r.status === '4' ? 'vollständig gezahlt' : r.betrag - r.gezahlt < 0 ? `überzahlt ${eur(r.gezahlt - r.betrag)}` : `offen ${eur(r.offen)}`}
              </Text>
            )}
          </FlexBox>
        );
      },
    },
    { Header: 'Erstellt', accessor: 'angelegt_am', width: 95, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Gedruckt', accessor: 'gedruckt', width: 95, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Versendet', accessor: 'versendet', width: 95, Cell: ({ value }: Cell) => dat(value) },
    {
      Header: 'Paperless', accessor: 'doknr', width: 90,
      Cell: ({ row }: Cell) => (row.original.doknr ? (
        <Link onClick={async (e) => {
          e.stopPropagation();
          const i = await api.get<PaperlessInfo>(`${rgUrl(row.original.rgnr_txt)}/paperless`);
          if (i.versionen.length <= 1) window.open(`${H}/paperless/${i.versionen[0]?.id ?? row.original.doknr}/pdf`, '_blank');
          else props.onVersionen(i);
        }}>{row.original.doknr}</Link>
      ) : null),
    },
    {
      Header: 'Status', accessor: 'status', width: 190,
      Cell: ({ row }: Cell) => (
        <span>
          <ObjectStatus state={RG_STATE[row.original.status]}>
            {RG_STATUS[row.original.status]}{row.original.status === '7' && row.original.zusammengefasst_in ? ` in ${row.original.zusammengefasst_in}` : ''}{row.original.wiedereroeffnet ? ' (wieder eröffnet)' : ''}
          </ObjectStatus>
          {(row.original.aufgenommen ?? []).length > 0 && (
            <Text className="portal-small" style={{ display: 'block', color: 'var(--sapContent_LabelColor)' }}>
              enthält {(row.original.aufgenommen as { rgnr: string; name: string }[]).map((q) => `${q.rgnr} (${q.name})`).join(', ')}
            </Text>
          )}
          {/* Mahnwesen: zuletzt zugestellte Stufe, solange die Rechnung offen ist */}
          {row.original.mahnstufe && row.original.offen > 0 && (
            <ObjectStatus state="Negative" title={`${row.original.mahnstufe} zugestellt am ${dat(row.original.gemahnt_am)} (App „Mahnwesen“)`} style={{ marginLeft: '0.5rem' }}>
              {row.original.mahnstufe}
            </ObjectStatus>
          )}
          {row.original.online && <OnlineTag z={row.original.online} />}
        </span>
      ),
    },
    {
      Header: 'Aktionen', id: 'aktion', disableSortBy: true,
      width: iconSpalte(Math.max(1, ...(d.rechnungen ?? []).map((r) => rgMenu(r).filter((x) => !x.hidden).length))),
      Cell: ({ row }: Cell) => <IconAktionen items={rgMenu(row.original)} />,
    },
  ];

  const posCols: AnalyticalTableColumnDefinition[] = [
    { Header: 'Pos.', accessor: 'rgpos', width: 60 },
    { Header: 'Art', accessor: 'art', width: 100, Cell: ({ value }: Cell) => <ArtLabel art={String(value)} /> },
    {
      Header: 'Beschreibung', accessor: 'beschreibung', minWidth: 200,
      Cell: ({ row, value }: Cell) => (
        <FlexBox alignItems="Center" style={{ gap: '0.25rem' }}>
          <Text title={row.original.hinweis || undefined}>{String(value).split('\t').filter(Boolean).join(' · ')}{row.original.hinweis ? ` – ${row.original.hinweis}` : ''}</Text>
          {row.original.beleg_doc_id && (
            <Button icon="attachment" design="Transparent" tooltip={`Beleg ansehen (DOKID ${String(row.original.beleg_doc_id).padStart(6, '0')})`}
                    onClick={() => window.open(`${H}/paperless/${row.original.beleg_doc_id}/pdf`, '_blank')} />
          )}
        </FlexBox>
      ),
    },
    {
      Header: 'Konto', accessor: 'konto', width: 90,
      Cell: ({ row }: Cell) => {
        const p = row.original as Position;
        const name = p.konto_name ? ` – ${p.konto_name}` : '';
        return p.erloeskonto
          ? <Tag design="Set2" colorScheme="10" hideStateIcon title={`Abweichendes Erlöskonto ${p.erloeskonto}${name}`}>{p.erloeskonto}</Tag>
          : <Text title={`Erlöskonto des Produkts ${p.konto ?? ''}${name}`}>{p.konto ?? ''}</Text>;
      },
    },
    { Header: 'Menge', accessor: 'anzahl', width: 80, hAlign: 'End', Cell: ({ value }: Cell) => Number(value).toLocaleString('de-DE', { maximumFractionDigits: 2 }) },
    {
      Header: 'Einzelpreis', accessor: 'ep', width: 180, hAlign: 'End',
      // über mehrere Preisklassen: je Preisklasse Stunden × Stundenpreis statt Durchschnitt
      Cell: ({ row, value }: Cell) => {
        const teile = (row.original as Position).teile;
        if (!teile?.length) return eur(value);
        const zeile = (t: NonNullable<Position['teile']>[number]) => `${t.stunden.toLocaleString('de-DE', { maximumFractionDigits: 2 })} × ${eur(t.stundenpreis)}`;
        return <Text title={teile.map((t) => `${t.von}–${t.bis} Uhr ${t.text}: ${zeile(t)} = ${eur(t.betrag)}`).join('\n')}>{teile.map(zeile).join(' + ')}</Text>;
      },
    },
    {
      Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End',
      Cell: ({ row }: Cell) => <Text style={{ color: row.original.storno ? 'var(--sapNegativeTextColor)' : undefined }}>{eur(row.original.betrag)}{row.original.storno ? ' (storniert)' : ''}</Text>,
    },
    {
      Header: '', id: 'weg', width: iconSpalte(2), disableSortBy: true,
      Cell: ({ row }: Cell) => (rgEdit && rechnung?.aenderbar ? (
        <div style={{ display: 'flex', flexWrap: 'nowrap', justifyContent: 'flex-end', width: '100%' }}>
        {row.original.manuell && (
          <Button icon="edit" design="Transparent" tooltip="Position ändern (Text, Menge, Einzelpreis, Konto)" accessibleName="Position ändern"
                  onClick={() => setPosText(row.original as Position)} />
        )}
        <Button icon="delete" design="Transparent" tooltip="Position entfernen" accessibleName="Position entfernen" onClick={() => {
          const p = row.original as Position;
          const nr = rechnung!.rgnr_txt;
          const loeschen = (grund?: string) => tun(async () => api.del<{ text: string }>(`${rgUrl(nr)}/positionen/${p.rgpos}`, { begruendung: grund }));
          if (rechnung!.wiedereroeffnet) {
            props.onConfirm({
              titel: `Position ${p.rgpos} entfernen`, ok: 'Entfernen', danger: true, grund: true,
              text: 'Die Rechnung war bereits versendet. Die Begründung wird als Notiz am Paperless-Dokument gespeichert.',
              run: async (g) => { const x = await api.del<{ text: string }>(`${rgUrl(nr)}/positionen/${p.rgpos}`, { begruendung: g }); toast(x.text); },
            });
          } else loeschen();
        }} />
        </div>
      ) : null),
    },
  ];

  const bCols: AnalyticalTableColumnDefinition[] = [
    {
      Header: 'Buchung', accessor: 'bid', width: 120,
      Cell: ({ row }: Cell) => (
        <FlexBox direction="Column">
          <Text>{bidText(row.original.bid)}</Text>
          <BuchungsartLabel b={row.original as Buchung} />
          {row.original.vorkasse && <VorkasseTag v={row.original.vorkasse} />}
        </FlexBox>
      ),
    },
    {
      Header: 'Termin', accessor: 'datum', minWidth: 190,
      Cell: ({ row }: Cell) => {
        const b = row.original as Buchung;
        return (
          <FlexBox direction="Column">
            <Text>{wtag(b.datum)}, {dat(b.datum)} · {zeit(b.time_start)}–{zeit(b.time_ende)} Uhr</Text>
            {b.text && <Text style={{ fontSize: 'var(--sapFontSmallSize)', color: 'var(--sapContent_LabelColor)' }}>{b.text}</Text>}
          </FlexBox>
        );
      },
    },
    { Header: 'Dauer', accessor: 'dauer', width: 75, hAlign: 'End', Cell: ({ value }: Cell) => `${value} min` },
    {
      Header: 'Betrag', accessor: 'betrag', width: 200, hAlign: 'End',
      Cell: ({ row }: Cell) => (
        <FlexBox direction="Column" alignItems="End">
          <Text>{eur(row.original.betrag)}</Text>
          {row.original.fehler && <Text style={{ color: 'var(--sapNegativeTextColor)', fontSize: 'var(--sapFontSmallSize)', whiteSpace: 'normal', textAlign: 'right' }}>{row.original.fehler}</Text>}
        </FlexBox>
      ),
    },
    {
      Header: 'Zuordnen zu', id: 'ziel', width: 210, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const b = row.original as Buchung;
        if (b.vorkasse?.status === 'OFFEN') {
          return (
            <Text style={{ color: 'var(--sapContent_LabelColor)', whiteSpace: 'normal' }}>
              kommt per Vorkasse{b.vorkasse.anbieter ? ` (${b.vorkasse.anbieter})` : ''} – Rechnung entsteht mit der Zahlung, Frist {b.vorkasse.bis} Uhr
            </Text>
          );
        }
        if (!edit) return null;
        if (!b.vergangen) return <Text style={{ color: 'var(--sapContent_LabelColor)' }}>erst nach dem Termin</Text>;
        return (
          <Select style={{ width: '100%' }} onChange={(e) => {
            const ziel = (e.detail.selectedOption as HTMLElement).dataset.ziel!;
            if (ziel) zuordnen(ziel, [b]);
          }}>
            <Option data-ziel="" selected>Rechnung wählen …</Option>
            {aenderbar.map((r) => <Option key={r.rgnr_txt} data-ziel={r.rgnr_txt}>{r.rgnr_txt} ({RG_STATUS[r.status]})</Option>)}
            {/* Hauptzahler (abweichender Zahler laut Mitgliederstamm): Position mit „für <Name>“ auf dessen Rechnung */}
            {hz?.rechnungen.map((r) => <Option key={r.rgnr} data-ziel={r.rgnr}>Rechnung an {hz.name}: {r.rgnr} ({RG_STATUS[r.status]})</Option>)}
            <Option data-ziel="NEU">+ Neue Rechnung anlegen</Option>
            {hz && <Option data-ziel="ZAHLER">+ Neue Rechnung an {hz.name} (Hauptzahler)</Option>}
          </Select>
        );
      },
    },
    {
      Header: 'Aktionen', id: 'menu', width: iconSpalte(2), disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const b = row.original as Buchung;
        const aktion = (a: string) => tun(post(`${H}/buchungen/aktion`, { bid: b.bid, datum: b.datum, aktion: a }));
        return edit ? (
          <IconAktionen items={[
            {
              text: 'Zahlungseingang bestätigen (Vorkasse, z. B. bar bezahlt)', icon: 'paid-leave', hidden: b.vorkasse?.status !== 'OFFEN' || !ozAdmin,
              onClick: () => props.onConfirm({
                titel: 'Zahlungseingang bestätigen', ok: 'Bestätigen', grund: true,
                text: `Die Vorkasse der Buchung ${bidText(b.bid)} vom ${dat(b.datum)} (${eur(b.betrag)}) ist bezahlt, z. B. bar. Die Buchung gilt dann und wird wie üblich über die App „Rechnungen verwalten“ abgerechnet. Bitte kurz vermerken, wie bezahlt wurde.`,
                run: async (grund) => { const x = await api.post<{ text: string }>(`${TCO}/zahlung/vorkasse/${encodeURIComponent(b.bid)}/bestaetigen`, { bemerkung: grund }); toast(x.text, 5000); },
              }),
            },
            // 20.12.2026 ausgeblendet, nicht entfernt (Wunsch Kassenwart): die Abrechnung wählt man jetzt am Abo selbst (Feld „Abrechnung“ im Saisonplan, in Serie buchen
            // und unter Abo-Liste → Termine). Zum Wiedereinblenden nur „true ||“ entfernen.
            { text: 'Abo als Einzelbuchungen abrechnen', icon: 'split', hidden: true || b.art !== 'Abo', onClick: () => aktion('einzel') },
            { text: 'Wieder als Abo-Serie abrechnen', icon: 'combine', hidden: b.art !== 'Einzel' || b.status !== '1', onClick: () => aktion('serie') },
            {
              text: 'Buchung irrelevant setzen (wird nicht abgerechnet)', icon: 'hide', onClick: () => props.onConfirm({
                titel: 'Buchung irrelevant setzen', ok: 'Irrelevant',
                text: `Buchung ${bidText(b.bid)} (${dat(b.datum)}${b.art === 'Abo' ? ', ganze Abo-Serie' : ''}) wird nicht abgerechnet. Unter „Irrelevante Buchungen“ lässt sie sich wieder öffnen.`,
                run: async () => { const x = await api.post<{ text: string }>(`${H}/buchungen/aktion`, { bid: b.bid, datum: b.datum, aktion: 'irrelevant' }); toast(x.text); },
              }),
            },
          ]} />
        ) : null;
      },
    },
  ];

  return (
    <div className="portal-stack" style={{ gap: 0 }}>
      {/* neue Ansicht: der nächste Schritt der Person in Klartext – ganz oben, damit er auch auf dem Handy ohne Rollen zu sehen ist */}
      {props.neu && (() => {
        const zielRg = rechnung?.aenderbar && rgEdit ? rechnung.rgnr_txt : null;
        const offen = d.rechnungen.find((r) => r.status === '1' || r.status === '2');
        const wartet = d.rechnungen.filter((r) => r.status === '3' || r.status === '5');
        const summe = vergangene.reduce((x, b) => x + b.betrag, 0);
        if (edit && vergangene.length > 0 && (!rechnung?.aenderbar || rgEdit)) {
          const los = async (danach: boolean) => {
            let nr = '';
            await tun(async () => {
              const r = await api.post<{ rgnr_txt: string; text: string }>(`${H}/zuordnen`, { rgnr: zielRg ?? 'NEU', kunde: d.kunde, buchungen: vergangene.map((b) => ({ bid: b.bid, datum: b.datum })) });
              nr = r.rgnr_txt; setRgnr(nr);
              return r;
            });
            if (danach && nr) senden(nr);
          };
          return (
            <NaechsterSchritt titel={`${vergangene.length} gespielte ${vergangene.length === 1 ? 'Buchung' : 'Buchungen'} abrechnen (${eur(summe)})`}
                              text={`${zielRg ? `Kommt auf die Rechnung ${zielRg}` : 'Es entsteht eine neue Rechnung'}${versand ? `, danach Versand ${sendenText} mit Voransicht.` : '.'}`}>
              {versand && <Button design="Emphasized" icon="paper-plane" onClick={() => los(true)}>Abrechnen und senden</Button>}
              <Button design={versand ? 'Default' : 'Emphasized'} icon="add-process" onClick={() => los(false)}>Nur abrechnen</Button>
            </NaechsterSchritt>
          );
        }
        if (versand && offen) {
          return (
            <NaechsterSchritt titel={`Rechnung ${offen.rgnr_txt} versenden (${eur(offen.betrag)})`} text={`Versand ${sendenText}; die Rechnung wird dabei gedruckt und abgelegt.`}>
              <Button design="Emphasized" icon="paper-plane" onClick={() => senden(offen.rgnr_txt)}>Senden</Button>
            </NaechsterSchritt>
          );
        }
        if (wartet.length) {
          return <NaechsterSchritt ruhig titel={`Wartet auf Zahlung: ${eur(wartet.reduce((x, r) => x + r.offen, 0))}`}
                                   text={`${wartet.map((r) => r.rgnr_txt).join(', ')} – Zahlungen ordnet der Bankimport zu; bei Barzahlung „Gezahlt“ an der Rechnung.`} />;
        }
        return null;
      })()}
      {/* Objektkopf */}
      <ObjectHeader
        title={d.name}
        icon="customer"
        subtitle={d.adrnr ? `Adressnummer ${d.adrnr}` : 'Kein Mitglied oder Kunde zugeordnet'}
        status={<>
          <ObjectStatus state={d.offeneRechnungen ? 'Critical' : 'None'} inverted={!!d.offeneRechnungen}>{d.offeneRechnungen} offene Rechnung(en)</ObjectStatus>
          <ObjectStatus state="Information">{d.buchungen.length} offene Buchung(en)</ObjectStatus>
          {d.kanal === 'E' && <ObjectStatus icon={<Icon name="email" />} state="None">E-Mail bevorzugt</ObjectStatus>}
          {d.kanal === 'W' && <ObjectStatus icon={<Icon name="discussion" />} state="None">WhatsApp bevorzugt</ObjectStatus>}
        </>}
        actions={<>
          {edit && k && istHallenkunde(k.adrnr) && <Button icon="edit" design="Transparent" onClick={() => setAnschrift(true)}>Anschrift bearbeiten</Button>}
          <Button icon="decline" design="Transparent" tooltip="Schließen" onClick={props.onSchliessen} />
        </>}
      >
        <Attributes>
          <Attribute label="Anschrift">{k && <>{k.firma && <>{k.firma}<br />{`${k.vorname} ${k.nachname}`.trim() && <>{`${k.vorname} ${k.nachname}`.trim()}<br /></>}</>}{k.strasse}<br />{k.plz} {k.ort}</>}</Attribute>
          <Attribute label="E-Mail">{k?.email && <Link href={`mailto:${k.email}`}>{k.email}</Link>}</Attribute>
          <Attribute label="Telefon">{k?.telefon && <Link href={`tel:${k.telefon}`}>{k.telefon}</Link>}</Attribute>
          <Attribute label="Bevorzugter Versand">
            {k && (
              <SegmentedButton onSelectionChange={(e) => {
                const kanal = (e.detail.selectedItems[0] as HTMLElement).dataset.k;
                if (kanal && edit) tun(post(`${H}/kanal`, { adrnr: k.adrnr, kanal }));
              }}>
                <SegmentedButtonItem data-k="E" disabled={!k.email || !edit} selected={d.kanal === 'E'}>E-Mail</SegmentedButtonItem>
                <SegmentedButtonItem data-k="W" disabled={!k.mobil || !edit} selected={d.kanal === 'W'}>WhatsApp</SegmentedButtonItem>
              </SegmentedButton>
            )}
          </Attribute>
          <Attribute label="Vorkasse Hallenbuchung">
            {k && (
              <Select style={{ width: '14rem' }} disabled={!edit} onChange={(e) => {
                const art = (e.detail.selectedOption as HTMLElement).dataset.k;
                if (art && edit) tun(post(`${H}/vorkasse`, { adrnr: k.adrnr, art }));
              }}>
                {VORKASSE_PERSON.map(([a, t]) => <Option key={a} data-k={a} selected={(d.vorkasse ?? 'STANDARD') === a}>{t}</Option>)}
              </Select>
            )}
            {d.vorkasse_mahnung && <Text className="portal-small" style={{ display: 'block', color: 'var(--sapCriticalTextColor)' }}>{d.vorkasse_mahnung}</Text>}
          </Attribute>
          <Attribute label="Offene Buchungen">{d.buchungen.length} · {eur(d.betragBuchungen)}</Attribute>
          <Attribute label="Offene Rechnungen">{eur(d.offenRechnungen)}{d.gezahlt ? ` (bereits gezahlt ${eur(d.gezahlt)})` : ''}</Attribute>
          <Attribute label="Gesamtbetrag" strong>{eur(d.offenRechnungen + d.betragBuchungen)}</Attribute>
        </Attributes>
        {(d.probleme ?? []).map((x) => (
          <MessageStrip key={x.art} design={x.schwere} hideCloseButton style={{ marginTop: '0.75rem' }}>{x.text}</MessageStrip>
        ))}
        {/* Familie: eigene Rechnung lässt sich in die des Hauptzahlers bzw. eines Familienmitglieds zusammenfassen */}
        {edit && (d.abgebbar ?? []).length > 0 && (hz || (d.familie ?? []).length > 0) && (
          <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
            {hz ? `Laut Mitgliederstamm zahlt ${hz.name}${hz.rechnungen.length ? ` (offen: ${hz.rechnungen.map((r) => `${r.rgnr} · ${eur(r.betrag)}`).join(', ')})` : ''}.`
              : `In der Familie gibt es offene Rechnungen: ${(d.familie ?? []).map((f) => `${f.rgnr} (${f.name}, ${eur(f.betrag)})`).join(', ')}.`}
            {' '}<Link onClick={() => props.onZusammenfassen(d.abgebbar![0])}>Rechnungen zusammenfassen …</Link>
          </MessageStrip>
        )}
      </ObjectHeader>

      <AnschriftDialog kontakt={anschrift ? k : null} onClose={() => setAnschrift(false)}
                       onSaved={(t) => { setAnschrift(false); tun(async () => ({ text: t })); }} />

      {/* Rechnungen */}
      <Section title="Rechnungen" count={d.rechnungen.length} flush
               actions={<>
                 {versand && d.rechnungen.filter((r) => !rgErledigt(r.status)).length > 1 && (
                   <Button icon="email" design="Transparent" disabled={!k?.email}
                           onClick={() => props.onMail(d.rechnungen.filter((r) => !rgErledigt(r.status)).map((r) => r.rgnr_txt))}>Alle offenen per E-Mail</Button>
                 )}
                 {edit && <Button icon="add" design="Transparent" onClick={() => tun(async () => {
                   const r = await api.post<{ rgnr_txt: string }>(`${H}/rechnungen`, { kunde: d.kunde });
                   setRgnr(r.rgnr_txt);
                   return { text: `Rechnung ${r.rgnr_txt} angelegt` };
                 })}>Anlegen</Button>}
               </>}>
        <ResponsiveTable minRows={1} columns={rgCols} data={d.rechnungen} visibleRows={Math.max(d.rechnungen.length, 1)} rowHeight={48}
                         noDataText="Keine Rechnungen in der Selektion" sortable
                         onRowClick={(e) => setRgnr(e.detail.row.original.rgnr_txt)} />
      </Section>

      {/* Positionen */}
      {rechnung && (
        <Section title={`Positionen zu ${rechnung.rgnr_txt}`} count={pos?.length ?? 0} flush
                 status={<>
                   <ObjectStatus state={RG_STATE[rechnung.status]} inverted>{RG_STATUS[rechnung.status]}</ObjectStatus>
                   {rechnung.mahnstufe && rechnung.offen > 0 && <ObjectStatus state="Negative" inverted style={{ marginLeft: '0.5rem' }}>{rechnung.mahnstufe} · {dat(rechnung.gemahnt_am)}</ObjectStatus>}
                   {rechnung.online && <OnlineTag z={rechnung.online} />}
                 </>}
                 actions={<>
                   {rgEdit && rechnung.aenderbar && <Button icon="add" design="Transparent" onClick={props.onPosition}>Position hinzufügen</Button>}
                   {rgEdit && rechnung.aenderbar && (pos?.length ?? 0) > 1 && <Button icon="sort" design="Transparent" onClick={() => tun(post(`${rgUrl(rechnung.rgnr_txt)}/nummerieren`))}>Neu nummerieren</Button>}
                   <ChangeHistoryButton objectType="RECHNUNG" objectKey={rechnung.rgnr_txt} />
                 </>}>
          <SperrHinweis s={sperre} style={{ margin: '0.75rem 1rem 0.25rem', width: 'auto' }} />
          {!rechnung.aenderbar && <MessageStrip hideCloseButton style={{ margin: '0.75rem 1rem 0.25rem' }}>
            Die Rechnung ist {RG_STATUS[rechnung.status].toLowerCase()} und nimmt keine Positionen mehr auf.{rechnung.status === '3' ? ' Über das Menü „Wieder eröffnen“ wird sie änderbar.' : ''}
          </MessageStrip>}
          <ResponsiveTable minRows={1} columns={posCols} data={pos ?? []} loading={!pos} visibleRows={Math.max(pos?.length ?? 1, 1)}
                           noDataText="Keine Positionen" />
          {pl && (pl.doknr || pl.fehler) && <PaperlessBlock pl={pl} />}
        </Section>
      )}

      {/* Teilzahlungen: eigener Abschnitt, sobald zur Rechnung Zahlungen vorliegen */}
      {rechnung && rechnung.gezahlt > 0 && <TeilzahlungenAbschnitt rechnung={rechnung} />}

      {/* Offene Buchungen */}
      <Section title="Offene Buchungen" count={d.buchungen.length} flush
               actions={!props.neu && edit && vergangene.length > 0 && (!rechnung?.aenderbar || rgEdit) ? (
                 <Button icon="add-process" design="Emphasized"
                         onClick={() => zuordnen(rechnung?.aenderbar ? rechnung.rgnr_txt : 'NEU', vergangene)}>
                   {rechnung?.aenderbar ? `Vergangene zu ${rechnung.rgnr_txt} (${vergangene.length})` : `Vergangene auf neue Rechnung (${vergangene.length})`}
                 </Button>
               ) : undefined}>
        <ResponsiveTable minRows={1} columns={bCols} data={d.buchungen} visibleRows={Math.max(d.buchungen.length, 1)} rowHeight={56}
                         noDataText="Keine offenen Buchungen" sortable />
      </Section>

      {/* Irrelevante Buchungen */}
      <Panel collapsed headerText="Irrelevant gesetzte Buchungen"
             onToggle={(e) => { if (!(e.target as unknown as { collapsed: boolean }).collapsed && !irrelevant) api.get<typeof irrelevant>(`${H}/irrelevant?kunde=${encodeURIComponent(d.kunde)}`).then(setIrrelevant); }}>
        {(irrelevant ?? []).length === 0 ? <Text>Keine</Text> : (irrelevant ?? []).map((b) => (
          <FlexBox key={b.bid} alignItems="Center" style={{ gap: '1rem' }}>
            <Text>{bidText(b.bid)} · {dat(b.datum)} {zeit(b.time_start)}–{zeit(b.time_ende)} Uhr{b.termine > 1 ? ` · ${b.termine} Termine` : ''}</Text>
            {edit && <Button design="Transparent" icon="undo" onClick={() => tun(async () => {
              const r = await api.post<{ text: string }>(`${H}/buchungen/aktion`, { bid: b.bid, datum: b.datum, aktion: 'relevant' });
              setIrrelevant(null);
              return r;
            })}>Wieder offen</Button>}
          </FlexBox>
        ))}
      </Panel>
      <PositionAendernDialog rgnr={rechnung?.rgnr_txt ?? null} position={posText} onClose={() => setPosText(null)}
                          onSaved={(t) => { setPosText(null); tun(async () => ({ text: t })); }} />
    </div>
  );
}

// ===========================================================================
// Bausteine: Protokoll, Buchungsart, Teilzahlungen, Paperless
// ===========================================================================

interface ImportDetail { art: string; text: string }
interface Protokoll { titel: string; zeilen: { quelle: string; ok: boolean; text: string; details?: ImportDetail[]; personenNeu?: string[] }[] }
const zelle = { padding: '0.35rem 0.5rem', verticalAlign: 'top', borderTop: '1px solid var(--sapList_BorderColor)' } as const;

/** Protokolle immer als Tabelle: Quelle, Ergebnis, Meldungen (Teilsätze als eigene Zeilen) */
function ProtokollDialog({ p, onClose }: { p: Protokoll | null; onClose: () => void }) {
  if (!p) return null;
  return (
    <Dialog open headerText={p.titel} style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      <div className="portal-tabrahmen">
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>{['Quelle', 'Ergebnis', 'Meldung'].map((h) => <th key={h} style={{ ...zelle, borderTop: 'none', textAlign: 'left' }}><Label>{h}</Label></th>)}</tr></thead>
        <tbody>
          {p.zeilen.flatMap((z, i) => {
            const teile = z.text.split(/\s·\s|;\s|\.\s(?=[A-ZÄÖÜ])/).map((t) => t.trim()).filter(Boolean);
            const zusammenfassung = teile.map((t, j) => (
              <tr key={`${i}-${j}`}>
                <td style={zelle}>{j === 0 && <Text>{z.quelle}</Text>}</td>
                <td style={zelle}>{j === 0 && <ObjectStatus state={z.ok ? 'Positive' : 'Negative'} showDefaultIcon>{z.ok ? 'ok' : 'Fehler'}</ObjectStatus>}</td>
                <td style={zelle}><Text>{t}</Text></td>
              </tr>
            ));
            // Einzelnachweis: neu angelegte Kunden bzw. neu ergänzte Buchungen (Person, Tag, Uhrzeit)
            const einzeln = (z.details ?? []).map((d, j) => (
              <tr key={`${i}-d${j}`}>
                <td style={zelle} />
                <td style={zelle}><ObjectStatus state="Information">{d.art}</ObjectStatus></td>
                <td style={zelle}><Text>{d.text}</Text></td>
              </tr>
            ));
            return [...zusammenfassung, ...einzeln];
          })}
          {!p.zeilen.length && <tr><td style={zelle} colSpan={3}><Text>Keine Einträge.</Text></td></tr>}
        </tbody>
      </table>
      </div>
    </Dialog>
  );
}

/** Online bezahlt: Weg (Vorkasse, „Jetzt bezahlen“), Anbieter und Tag */
function onlineText(z: OnlineZahlweg): string {
  const art = z.art === 'VORKASSE' ? 'per Vorkasse' : z.art === 'MAHNUNG' ? 'mit einer Vorkasse (Mahnung)' : 'über „Jetzt bezahlen“';
  return `Online ${art} bezahlt – ${z.anbieter}${z.am ? ` am ${dat(z.am)}` : ''}, Referenz ${z.referenz}${z.klaerung ? `. Klärungsfall: ${z.klaerung}` : ''}`;
}
function OnlineTag({ z }: { z: OnlineZahlweg }) {
  return (
    <Tag design={z.klaerung ? 'Critical' : 'Information'} hideStateIcon title={onlineText(z)} style={{ marginLeft: '0.5rem' }}>
      {z.art === 'JETZT' ? 'online' : 'Vorkasse'} · {z.anbieter}
    </Tag>
  );
}
/** Vorkasse einer offenen Buchung: offen (Zahlung läuft) oder vom Kassenwart bestätigt */
function VorkasseTag({ v }: { v: BuchungVorkasse }) {
  const offen = v.status === 'OFFEN';
  const title = offen
    ? `Vorkasse: Zahlung ${v.anbieter ? `per ${v.anbieter} ` : ''}offen bis ${v.bis} Uhr. Mit der Zahlung entsteht die Rechnung automatisch (bezahlt). Ohne Zahlung wird die Stunde wieder frei.`
    : `Vorkasse: Zahlungseingang bestätigt${v.erledigt_von ? ` von ${v.erledigt_von}` : ''}${v.bemerkung ? ` – ${v.bemerkung}` : ''}. Die Rechnung entsteht wie üblich und wird mit der Buchung auf dem Kassenkonto (FI-Belege) ausgeglichen.`;
  return <Tag design={offen ? 'Critical' : 'Positive'} hideStateIcon title={title} style={{ width: 'fit-content', marginTop: '0.25rem' }}>{offen ? 'Vorkasse offen' : 'Vorkasse bestätigt'}</Tag>;
}

/** Art als farbiges Label: Abo blau, Einzel grün, Manuell grau, sonst neutral */
const ART_FARBE: Record<string, string> = { Abo: '6', Einzel: '8', Manuell: '10', Buchung: '7' };
function ArtLabel({ art, text }: { art: string; text?: string }) {
  return <Tag design="Set2" colorScheme={ART_FARBE[art] ?? '10'} hideStateIcon style={{ width: 'fit-content' }}>{text ?? art}</Tag>;
}
function BuchungsartLabel({ b }: { b: Buchung }) {
  return <ArtLabel art={b.art} text={b.art === 'Abo' ? `Abo · ${b.termine} Termin(e)` : 'Einzel'} />;
}

/** Teilzahlungen einer Rechnung – eigener Abschnitt im Detail, sobald Zahlungen vorliegen */
function TeilzahlungenAbschnitt({ rechnung }: { rechnung: Rechnung }) {
  const [z, setZ] = useState<{ fibeleg: string; betrag: number; datum: string | null; text: string | null }[] | null>(null);
  useEffect(() => {
    setZ(null);
    api.get<typeof z>(`${H}/rechnungen/${encodeURIComponent(rechnung.rgnr_txt)}/zahlungen`).then(setZ).catch(() => setZ([]));
  }, [rechnung.rgnr_txt, rechnung.gezahlt]);
  const rest = rechnung.betrag - rechnung.gezahlt;
  const voll = rechnung.status === '4' || rest === 0;
  return (
    <Section title={`${voll ? 'Zahlungen' : 'Teilzahlungen'} zu ${rechnung.rgnr_txt}`} count={z?.length ?? 0} flush
             status={<ObjectStatus state={rest > 0 ? 'Critical' : 'Positive'} inverted>
               {rest > 0 ? `offen ${eur(rest)}` : rest < 0 ? `überzahlt ${eur(-rest)}` : 'vollständig gezahlt'}
             </ObjectStatus>}>
      <div style={{ padding: '0.25rem 1rem 0.75rem' }}>
        <div className="portal-tabrahmen">
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>{['Datum', 'FI-Beleg', 'Text', 'Betrag'].map((h, i) => <th key={h} style={{ ...zelle, borderTop: 'none', textAlign: i === 3 ? 'right' : 'left' }}><Label>{h}</Label></th>)}</tr></thead>
          <tbody>
            {!z && <tr><td style={zelle} colSpan={4}><BusyIndicator active size="S" /></td></tr>}
            {(z ?? []).map((x) => (
              <tr key={x.fibeleg}>
                <td style={{ ...zelle, whiteSpace: 'nowrap' }}><Text>{dat(x.datum)}</Text></td>
                <td style={zelle}><Text>{x.fibeleg}</Text></td>
                <td style={zelle}><Text>{x.text ?? ''}</Text></td>
                <td style={{ ...zelle, textAlign: 'right' }}><Text>{eur(x.betrag)}</Text></td>
              </tr>
            ))}
            <tr>
              <td style={zelle} colSpan={3}><Text style={{ fontWeight: 'bold' }}>Gezahlt {eur(rechnung.gezahlt)} von {eur(rechnung.betrag)}</Text></td>
              <td style={{ ...zelle, textAlign: 'right' }}><Text style={{ fontWeight: 'bold', color: rest > 0 ? 'var(--sapCriticalTextColor)' : undefined }}>{rest < 0 ? `überzahlt ${eur(-rest)}` : `offen ${eur(rest)}`}</Text></td>
            </tr>
          </tbody>
        </table>
        </div>
      </div>
    </Section>
  );
}

/** Paperless: Dokument, Freigabelink (gekürzt, kopierbar) und Notizen als Tabelle – je eigener Abschnitt */
function PaperlessBlock({ pl }: { pl: PaperlessInfo }) {
  const kurz = (u: string) => { try { const x = new URL(u); return `${x.host}/…${x.pathname.slice(-8)}`; } catch { return u.length > 40 ? `${u.slice(0, 28)}…${u.slice(-8)}` : u; } };
  return (
    <div style={{ padding: '0.75rem 1rem 1rem', display: 'grid', gap: '0.75rem' }}>
      {pl.fehler && <MessageStrip design="Critical" hideCloseButton>{pl.fehler}</MessageStrip>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))', gap: '0.5rem 1.5rem' }}>
        {pl.ansicht && (
          <div>
            <Label showColon>Paperless-Dokument</Label><br />
            <Link href={pl.ansicht} target="_blank">Dokument {pl.doknr} öffnen</Link>
            {pl.versionen.length > 1 && <Text className="portal-muted"> · {pl.versionen.length} Fassungen</Text>}
          </div>
        )}
        {pl.link && (
          <div>
            <Label showColon>Freigabelink (30 Tage gültig)</Label><br />
            <Link href={pl.link} target="_blank" tooltip={pl.link}>{kurz(pl.link)}</Link>
            <Button design="Transparent" icon="copy" tooltip="Link kopieren" onClick={() => { navigator.clipboard?.writeText(pl.link!); toast('Freigabelink kopiert'); }} />
          </div>
        )}
      </div>
      {pl.notizen.length > 0 && (
        <div>
          <Label showColon>Paperless-Notizen</Label>
          <div className="portal-tabrahmen">
          <table style={{ borderCollapse: 'collapse', width: '100%', marginTop: '0.25rem' }}>
            <thead><tr>{['Datum', 'Notiz'].map((h) => <th key={h} style={{ ...zelle, borderTop: 'none', textAlign: 'left' }}><Label>{h}</Label></th>)}</tr></thead>
            <tbody>
              {pl.notizen.slice(0, 10).map((n) => (
                <tr key={n.id}><td style={{ ...zelle, whiteSpace: 'nowrap', width: '7rem' }}><Text>{dat(n.created)}</Text></td><td style={zelle}><Text>{n.note}</Text></td></tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </div>
  );
}

interface Abgleich {
  pruefbar: boolean; text: string; geprueft?: number; ab?: string;
  fehlend: { bid: string; datum: string; kunde: string; von: string | null; bis: string | null; platz: string | null; art: 'Abo' | 'Einzel' }[];
}

/**
 * EP3-Import über n8n (#103): Standardzeitraum des Workflows (18 Monate) oder einmalig Buchungen ab einem Datum nachladen.
 * Hinweis: Nachgeladene Buchungen nach dem Stichtag „Buchungen abrechnen ab“ ohne Rechnung im Portal erscheinen als offen.
 */
function Ep3ImportDialog({ onClose, onStart }: { onClose: () => void; onStart: (ab: string | null) => void }) {
  const [modus, setModus] = useState<'STANDARD' | 'AB'>('STANDARD');
  const [ab, setAb] = useState('');
  const [stichtag, setStichtag] = useState<string | null>(null);
  useEffect(() => { api.get<{ stichtag: string }>(`${H}/import/info`).then((x) => setStichtag(x.stichtag)).catch(() => setStichtag(null)); }, []);
  const abOk = /^\d{4}-\d{2}-\d{2}$/.test(ab);
  return (
    <Dialog open headerText="Importieren: EP3-Buchungen (n8n)" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="download-from-cloud" disabled={modus === 'AB' && !abOk} onClick={() => onStart(modus === 'AB' ? ab : null)}>Importieren</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {/* Quelle ist n8n; geprüft wird vorab beim EP3-Abgleich, das Protokoll folgt nach dem Lauf */}
      <ImportSchritte schritt={1} />
      <FlexBox direction="Column" style={{ gap: '0.75rem' }}>
        <SegmentedButton onSelectionChange={(e) => setModus((e.detail.selectedItems[0] as HTMLElement).dataset.m as 'STANDARD' | 'AB')}>
          <SegmentedButtonItem data-m="STANDARD" selected={modus === 'STANDARD'}>Standard (letzte 18 Monate)</SegmentedButtonItem>
          <SegmentedButtonItem data-m="AB" selected={modus === 'AB'}>Ab Datum nachladen</SegmentedButtonItem>
        </SegmentedButton>
        {modus === 'AB' && (
          <>
            <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
              <Label>Buchungen ab</Label>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ab} onChange={(e) => setAb(e.detail.value)} />
            </FlexBox>
            <MessageStrip design="Critical" hideCloseButton>
              Vorhandene Buchungen bleiben, wie sie sind (abgerechnete werden nur um den Platz ergänzt). Neu hinzukommende Buchungen
              {stichtag ? ` nach dem ${dat(stichtag)} („Buchungen abrechnen ab“, Stammdaten)` : ' nach dem Stichtag „Buchungen abrechnen ab“ (Stammdaten)'} ohne
              Rechnung im Portal erscheinen als offen. Wurden sie bereits in SAP abgerechnet, vorher die Buchungen und Rechnungen aus SAP
              übernehmen (Stammdaten → Übernahme aus SAP, „Nur neue Sätze“) – sonst droht eine doppelte Abrechnung.
            </MessageStrip>
          </>
        )}
        <Text className="portal-muted portal-small">
          Das Protokoll zeigt am Ende, welcher Zeitraum tatsächlich geliefert wurde und ob der n8n-Workflow das Datum übernommen hat.
        </Text>
      </FlexBox>
    </Dialog>
  );
}
