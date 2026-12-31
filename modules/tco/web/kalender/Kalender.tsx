import { useEffect, useState } from 'react';
import { feld } from '@core/components/Varianten';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, DateTimePicker, Dialog, FlexBox, Icon, Input, Label, MessageStrip, MultiComboBox, MultiComboBoxItem,
  ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, StepInput, Tab, TabContainer, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { LinkText } from '@core/components/LinkText';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { Empty, Section } from '@core/components/Section';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { download, PdfDialog } from '@core/components/PdfDialog';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { TCO } from '../util';
import { MassenanlageDialog } from './Massenanlage';
import { NuligaVereineDialog } from './NuligaVereine';
import { KartenLinks, SpielorteDialog } from './Spielorte';
import { adresseText } from '../../server/kalender/spielorte';
import { EventTabelle } from './EventTabelle';
import { OnlineLeiste, OnlineSymbol } from './OnlineTeilnahme';
import { EinladungDialog, VERANSTALTUNG_PARAM } from './Einladung';
import { AnmeldelisteDialog, PapierlisteDialog } from './Papierliste';
import { GruppenBaum } from '../gruppen/Gruppen';
import { Gebuehren, Helferplan } from './Extras';
import { EventBilder } from './Bilder';
import { RouteBlock, routeKurz, useRoute } from './Route';
import { Anfahrt, FAHRT_TEXT, fahrtArt, fahrtKurz, useFahrten } from './Fahrgemeinschaft';
import { JetztBezahlen } from '../zahlung/JetztBezahlen';
import './kalender.css';
import { eur as euro, zahlLesen } from '@core/zahlen';
import { fehlerMelden } from '@core/fehler';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';

/**
 * Vereinskalender: Veranstaltungen ankündigen und beschreiben, Mitglieder melden sich an bzw. ab.
 * Gruppen (Mannschaften) schränken Veranstaltungen ein und zeigen offene Rückmeldungen (Mannschaftsplanung).
 */
const K = `${TCO}/kalender`;
type Status = 'ZUSAGE' | 'ABSAGE' | 'VIELLEICHT' | 'WARTELISTE' | 'ERSATZ';
interface Ev {
  id: number; titel: string; beschreibung: string | null; ort: string | null; kategorie: string; beginn: string; ende: string | null; ganztags: boolean;
  anmeldung: boolean; anmeldeschluss: string | null; max_teilnehmer: number | null; begleitung: boolean; teilnehmer_sichtbar: boolean;
  /** Ziel Teilnehmer (Maßstab der App Rückmeldungen, keine Grenze) */
  ziel_teilnehmer?: number | null;
  /** „Als Ersatz“ als Antwort (Medenspiel, Mannschaft) */
  ersatz_moeglich?: boolean; ersatz?: number;
  gruppen: number[]; gruppen_namen: string[]; abgesagt: boolean; erstellt_von: string | null;
  /** Medenspiel aus nuLiga: Meldelisten beider Mannschaften als PDF */
  medenspiel?: boolean;
  /** Termin einer anderen Gruppe – nur zum Ansehen (Kalender ohne „Nur meine Gruppen“) */
  fremd?: boolean;
  /** auch ohne Gruppe für mich oder meine Familie (in nuLiga gemeldet, als Ersatz angefragt) */
  persoenlich?: boolean;
  /** Link zur Online-Teilnahme (z. B. Teams-Meeting) */
  online_link?: string | null;
  homepage?: boolean;
  /** weitere Personen anmeldbar (Veranstaltung/Arbeitseinsatz immer, sonst nur mit Schalter „Begleitpersonen erfassen“) */
  begleitung_moeglich: boolean;
  zusagen: number; begleitpersonen: number; absagen: number; vielleicht: number;
  /** Familiensicht: Personen der Familie, für die die Veranstaltung gilt, mit ihrer Rückmeldung */
  familie?: FamPerson[];
  mein_status: Status | null; meine_begleitung: number; mein_kommentar: string | null; offen: string | null; voll: boolean;
  meine_gebuehr?: 'GESTELLT' | 'IM_LAUF' | 'BEZAHLT' | null;
  /** Personen auf der Warteliste; mein Platz darauf (0 = ich warte nicht) */
  warteliste?: number; mein_platz?: number;
  /** Teilnahmegebühr je Person und ihr Erlöskonto */
  gebuehr?: number | null; gebuehr_konto?: string | null;
  /** gepflegter Spielort (Vereinskalender → Spielorte) mit Adresse und Koordinaten, Prüfergebnis des nuLiga-Jobs */
  spielort_id?: number | null;
  spielort?: { id: number; name: string; strasse: string | null; plz: string | null; ort: string | null; lat: number | null; lng: number | null; eigen: boolean; hinweis: string | null } | null;
  spielort_status?: 'OK' | 'ABWEICHUNG' | 'UNGEKLAERT' | null;
  spielort_grund?: string | null;
}
interface FamPerson { adrnr: string; name: string; status?: Status | null }
interface Daten { familie?: FamPerson[]; familiensicht?: boolean; events: Ev[]; kategorien: Record<string, string>; mitglied: boolean; pflege: boolean; /** eigene Gruppen samt den Gruppen darüber */ meineGruppen: number[]; gruppen: { id: number; name: string; aktiv: boolean }[] }
interface Tn { adrnr: string; name: string; status: Status; begleitung: number; kommentar: string | null; geaendert_von: string | null; lk?: number | null }
/** Medenspiel: LK aus der nuLiga-Meldung hinter dem Namen (Listen sind danach sortiert) */
const lkText = (lk?: number | null) => (lk == null ? null : <span className="portal-muted"> · LK {lk.toFixed(1).replace('.', ',')}</span>);
interface Detail { /** Adressnummer des angemeldeten Mitglieds – Familienauswahl, sobald die Veranstaltung für weitere Personen gilt */ ich?: string | null; event: Ev; teilnehmer: { zusagen: { name: string; begleitung: number; lk?: number | null }[]; liste: Tn[]; offen: { adrnr: string; name: string; lk?: number | null }[] } }

const STATUS_TEXT: Record<Status, string> = { ZUSAGE: 'Zusage', ABSAGE: 'Absage', VIELLEICHT: 'Vielleicht', WARTELISTE: 'Warteliste', ERSATZ: 'Als Ersatz' };
const STATUS_STATE: Record<Status, 'Positive' | 'Negative' | 'Critical' | 'Information'> = { ZUSAGE: 'Positive', ABSAGE: 'Negative', VIELLEICHT: 'Critical', WARTELISTE: 'Information', ERSATZ: 'Information' };
/** Antworten zur Auswahl – „Als Ersatz“ (nur wenn gebraucht) bei Medenspielen und Mannschaftsterminen */
const antworten = (e: Ev): Status[] => (e.ersatz_moeglich ? ['ZUSAGE', 'ERSATZ', 'VIELLEICHT', 'ABSAGE'] : ['ZUSAGE', 'VIELLEICHT', 'ABSAGE']);
/** muss zu BEGLEITUNG_IMMER im Server passen */
const BEGLEITUNG_IMMER = ['VERANSTALTUNG', 'ARBEITSEINSATZ'];
/** Teilnehmer gesamt: Zusagen plus mitgebrachte weitere Personen */
const gesamtText = (e: Ev) => (e.begleitpersonen ? ` (${e.zusagen} Zusage${e.zusagen === 1 ? '' : 'n'} + ${e.begleitpersonen} weitere)` : '');
const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const tagIso = (d: Date) => d.toLocaleDateString('sv-SE');
/** YYYY-MM-DD → lokales Datum (Mitternacht) */
const ausIso = (iso: string) => { const [j, m, t] = iso.split('-').map(Number); return new Date(j, m - 1, t); };
type Ansicht = 'LISTE' | 'MONAT' | 'TAG';
const datum = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const zeitText = (e: Ev) => {
  if (e.ganztags) return e.ende && tagIso(new Date(e.ende)) !== tagIso(new Date(e.beginn)) ? `${datum(e.beginn)} – ${datum(e.ende)} · ganztags` : `${datum(e.beginn)} · ganztags`;
  if (!e.ende) return `${datum(e.beginn)} · ${uhr(e.beginn)} Uhr`;
  return tagIso(new Date(e.ende)) === tagIso(new Date(e.beginn)) ? `${datum(e.beginn)} · ${uhr(e.beginn)}–${uhr(e.ende)} Uhr` : `${datum(e.beginn)} ${uhr(e.beginn)} – ${datum(e.ende)} ${uhr(e.ende)}`;
};
/** ISO → Wert für den DateTimePicker (lokale Zeit) und zurück */
// DateTimePicker: Anzeige über displayFormat, nicht über das veraltete formatPattern. Mit formatPattern + valueFormat
// arbeitet der Kalender im Popup im Anzeigeformat, „OK“ liest aber im valueFormat – die Auswahl wurde nicht übernommen (#16).
const lokal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const ausLokal = (v: string) => (v ? new Date(v).toISOString() : null);

export function Kalender() {
  const heute = new Date();
  const can = useCan();
  // Nur Anzeige/Anmeldung (ohne Pflegerecht): Reiter, Zeitraum und Filter eingeklappt, Liste der nächsten 12 Monate (#16)
  const einfach = !can('tco.kalender:edit');
  const [kompakt, setKompakt] = useState(einfach);
  const [monat, setMonat] = useState({ j: heute.getFullYear(), m: heute.getMonth() });
  const [ansicht, setAnsicht] = useState<Ansicht>('LISTE');
  // Tagesansicht: gewählter Tag (YYYY-MM-DD)
  const [tag, setTag] = useState(tagIso(heute));
  const [tab, setTab] = useState('kal');
  // zählt hoch, wenn Veranstaltungen geladen wurden – die Tabelle lädt dann ebenfalls neu
  const [version, setVersion] = useState(0);
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Einladungslink (?veranstaltung=<id>): die Veranstaltung öffnet sich sofort; beim Schließen verschwindet der Zusatz aus der Adresse
  const [params, setParams] = useSearchParams();
  const ausLink = Number(params.get(VERANSTALTUNG_PARAM));
  const [detail, setDetail] = useState<number | null>(Number.isInteger(ausLink) && ausLink > 0 ? ausLink : null);
  const detailZu = () => {
    setDetail(null);
    if (params.has(VERANSTALTUNG_PARAM)) { const p = new URLSearchParams(params); p.delete(VERANSTALTUNG_PARAM); setParams(p, { replace: true }); }
  };
  const [form, setForm] = useState<Partial<Ev> | null>(null);
  const [masse, setMasse] = useState(false);
  const [nuligaVereine, setNuligaVereine] = useState(false);
  const [spielorte, setSpielorte] = useState(false);
  // Filter der Liste: vergangene Veranstaltungen, Gruppe, Art (#33)
  const [vergangene, setVergangene] = useState(false);
  // Gruppen: Mehrfachauswahl per Checkbox; leer = alle Gruppen, „-“ = Veranstaltungen für alle Mitglieder (ohne Gruppe)
  const [fGruppen, setFGruppen] = useState<string[]>([]);
  const [fArt, setFArt] = useState('');
  // „Nur meine Gruppen“: voreingestellt an, abschaltbar. Pflege bekommt immer alle Veranstaltungen und filtert hier;
  // Mitglieder bekommen die Termine anderer Gruppen erst ohne den Haken (fremde=1), nur zum Ansehen und ohne Sitzungen.
  const [nurMeine, setNurMeine] = useState(true);

  const von = kompakt ? tagIso(heute) : ansicht === 'TAG' ? tag : tagIso(new Date(monat.j, monat.m, 1));
  const bis = kompakt ? tagIso(new Date(heute.getFullYear() + 1, heute.getMonth(), heute.getDate()))
    : ansicht === 'TAG' ? tag : ansicht === 'MONAT' ? tagIso(new Date(monat.j, monat.m + 1, 0)) : tagIso(new Date(monat.j, monat.m + 3, 0));
  // Familiensicht: Veranstaltungen aller verknüpften Personen, Anmeldung je Person
  // Familientermine sind immer dabei (Personen, die über das Mitglied zahlen) – der Server liefert die Familiensicht
  const laden = () => api.get<Daten>(`${K}?von=${von}&bis=${bis}${einfach && !nurMeine ? '&fremde=1' : ''}`).then((x) => { setD(x); setVersion((v) => v + 1); }).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, [von, bis, nurMeine]); // eslint-disable-line react-hooks/exhaustive-deps

  async function aktion(fn: () => Promise<{ text?: string } | void>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 5000); await laden(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const meldenFamilie = (e: Ev, dabei: string[]) => aktion(() => api.post(`${K}/${e.id}/rueckmeldung-familie`, { dabei }));
  const melden = (e: Ev, status: Status, begleitung = e.meine_begleitung) => aktion(() => api.post(`${K}/${e.id}/rueckmeldung`, { status, begleitung, kommentar: e.mein_kommentar }));
  const schieben = (n: number) => {
    if (ansicht === 'TAG') { const x = ausIso(tag); x.setDate(x.getDate() + n); setTag(tagIso(x)); setMonat({ j: x.getFullYear(), m: x.getMonth() }); return; }
    setMonat(({ j, m }) => { const x = new Date(j, m + n, 1); return { j: x.getFullYear(), m: x.getMonth() }; });
  };
  const zuHeute = () => { setMonat({ j: heute.getFullYear(), m: heute.getMonth() }); setTag(tagIso(heute)); };
  /** aus der Monatsansicht: Klick auf die Tageszahl öffnet den Tag */
  const tagOeffnen = (iso: string) => { setTag(iso); setAnsicht('TAG'); };
  const ansichtWaehlen = (a: Ansicht) => {
    // Wechsel zur Tagesansicht: heute, wenn er im gezeigten Monat liegt, sonst der Erste des Monats
    if (a === 'TAG' && ansicht !== 'TAG') { const h = heute.getFullYear() === monat.j && heute.getMonth() === monat.m; setTag(h ? tagIso(heute) : tagIso(new Date(monat.j, monat.m, 1))); }
    if (a !== 'TAG' && ansicht === 'TAG') { const x = ausIso(tag); setMonat({ j: x.getFullYear(), m: x.getMonth() }); }
    setAnsicht(a);
  };

  // Kopie als neue Veranstaltung: alle Angaben übernehmen, Termin wird im Dialog angepasst; Rückmeldungen werden nicht kopiert
  const kopieren = (e: Ev) => { detailZu(); setForm({ ...e, id: undefined, abgesagt: false }); };

  // Gruppen: jede gewählte Gruppe samt ihren Untergruppen (Pfad „A › B“), mehrere werden ODER-verknüpft;
  // „-“ = Veranstaltungen für alle Mitglieder (ohne Gruppe)
  const ohneGruppeGewaehlt = fGruppen.includes('-');
  const gruppenGewaehlt = d ? d.gruppen.filter((g) => fGruppen.includes(String(g.id))) : [];
  const gruppenIds = gruppenGewaehlt.length
    ? new Set(d!.gruppen.filter((g) => gruppenGewaehlt.some((w) => g.id === w.id || g.name.startsWith(`${w.name} › `))).map((g) => g.id)) : null;
  const gruppeFilter = ohneGruppeGewaehlt || !!gruppenIds;
  const meineWaehlbar = !!d?.pflege && !!d?.mitglied;
  const fremdeWaehlbar = !!d?.mitglied && !d.pflege;
  const meine = meineWaehlbar && nurMeine ? new Set(d!.meineGruppen) : null;
  const passt = (e: Ev) => (!fArt || e.kategorie === fArt)
    && (!meine || !e.gruppen.length || e.persoenlich || e.gruppen.some((g) => meine.has(g)))
    && (!gruppeFilter || (ohneGruppeGewaehlt && !e.gruppen.length) || (!!gruppenIds && e.gruppen.some((g) => gruppenIds.has(g))));
  const jetzt = Date.now();
  const gefiltert = d ? { ...d, events: d.events.filter(passt) } : null;
  const fuerListe = gefiltert ? { ...gefiltert, events: gefiltert.events.filter((e) => vergangene || new Date(e.ende ?? e.beginn).getTime() >= jetzt) } : null;
  const ausgeblendet = gefiltert && fuerListe ? gefiltert.events.length - fuerListe.events.length : 0;

  const kalInhalt = (
    <>
      {kompakt ? (
        <div className="portal-kal__leiste">
          <Title level="H5" className="portal-kal__monat">Die nächsten 12 Monate</Title>
          <span style={{ flex: 1 }} />
          <Button design="Transparent" icon="filter" tooltip="Zeitraum, Monatsansicht und Filter einblenden" onClick={() => { setMonat({ j: heute.getFullYear(), m: heute.getMonth() }); setKompakt(false); }}>Ansicht & Filter</Button>
        </div>
      ) : <>
      <div className="portal-kal__leiste">
        <Button icon="navigation-left-arrow" design="Transparent" tooltip={ansicht === 'TAG' ? 'Tag zurück' : 'zurück'} onClick={() => schieben(-1)} />
        <Title level="H5" className="portal-kal__monat">
          {ansicht === 'TAG' ? ausIso(tag).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
            : `${MONATE[monat.m]} ${monat.j}${ansicht === 'LISTE' ? ` – ${MONATE[(monat.m + 2) % 12]}` : ''}`}
        </Title>
        <Button icon="navigation-right-arrow" design="Transparent" tooltip={ansicht === 'TAG' ? 'Tag weiter' : 'weiter'} onClick={() => schieben(1)} />
        <Button design="Transparent" onClick={zuHeute}>Heute</Button>
        <SegmentedButton onSelectionChange={(e) => ansichtWaehlen((e.detail.selectedItems[0] as HTMLElement).dataset.a as Ansicht)}>
          <SegmentedButtonItem data-a="LISTE" icon="list" selected={ansicht === 'LISTE'}>Liste</SegmentedButtonItem>
          <SegmentedButtonItem data-a="MONAT" icon="appointment-2" selected={ansicht === 'MONAT'}>Monat</SegmentedButtonItem>
          <SegmentedButtonItem data-a="TAG" icon="calendar" selected={ansicht === 'TAG'}>Tag</SegmentedButtonItem>
        </SegmentedButton>
        <span style={{ flex: 1 }} />
        {d?.pflege && <Button design="Transparent" icon="chain-link" tooltip="nuLiga-Vereine, deren Spieltermine automatisch übernommen werden (TC Oberthal, SG …)" onClick={() => setNuligaVereine(true)}>nuLiga-Vereine</Button>}
        {d?.pflege && (() => {
          const offen = d.events.filter((e) => !e.abgesagt && (e.spielort_status === 'UNGEKLAERT' || e.spielort_status === 'ABWEICHUNG')).length;
          return <Button design={offen ? 'Attention' : 'Transparent'} icon="map" tooltip="Hallen und Anlagen mit Adresse und Geokoordinaten (Google Maps) – Spielorte aus nuLiga klären"
                         onClick={() => setSpielorte(true)}>Spielorte{offen ? ` (${offen} offen)` : ''}</Button>;
        })()}
        {d?.pflege && <Button icon="paste" tooltip="Mehrere Veranstaltungen aus eingefügtem Text anlegen (z. B. Spielplan)" onClick={() => setMasse(true)}>Mehrere anlegen</Button>}
        {einfach && <Button design="Transparent" icon="collapse-group" tooltip="Zurück zur Liste der nächsten 12 Monate" onClick={() => { setKompakt(true); setAnsicht('LISTE'); setFGruppen([]); setFArt(''); setVergangene(false); }}>Einklappen</Button>}
        {d?.pflege && <Button design="Emphasized" icon="add" onClick={() => setForm({ kategorie: 'VERANSTALTUNG', anmeldung: true, teilnehmer_sichtbar: true, gruppen: [], ganztags: false, begleitung: false })}>Neue Veranstaltung</Button>}
      </div>
      {d && (
        <div className="portal-kal__leiste">
          <MultiComboBox accessibleName="Gruppen" placeholder="Alle Gruppen" style={{ width: 'min(20rem, 100%)' }}
                         onSelectionChange={(e) => setFGruppen(e.detail.items.map((i) => (i as HTMLElement).dataset.g ?? '').filter(Boolean))}>
            <MultiComboBoxItem data-g="-" text="Ohne Gruppe (alle Mitglieder)" selected={ohneGruppeGewaehlt} />
            {d.gruppen.map((g) => <MultiComboBoxItem key={g.id} data-g={g.id} text={g.name} selected={fGruppen.includes(String(g.id))} />)}
          </MultiComboBox>
          <Select accessibleName="Art" style={{ width: 'min(14rem, 100%)' }} onChange={(e) => setFArt((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
            <Option data-k="" selected={!fArt}>Alle Arten</Option>
            {Object.entries(d.kategorien).map(([k, t]) => <Option key={k} data-k={k} selected={k === fArt}>{t}</Option>)}
          </Select>
          {meineWaehlbar && <CheckBox text="Nur meine Gruppen" checked={nurMeine} onChange={(e) => setNurMeine(e.target.checked)} />}
          {ansicht === 'LISTE' && <CheckBox text="Vergangene anzeigen" checked={vergangene} onChange={(e) => setVergangene(e.target.checked)} />}
          {(fGruppen.length > 0 || fArt) && <Button design="Transparent" icon="clear-filter" onClick={() => { setFGruppen([]); setFArt(''); }}>Filter zurücksetzen</Button>}
        </div>
      )}
      </>}
      {/* Mitglieder: Häkchen immer sichtbar, auch bei eingeklappten Filtern – Pflege hat es in der Filterleiste */}
      {fremdeWaehlbar && (
        <div className="portal-kal__meine">
          <CheckBox text="Nur meine Gruppen" checked={nurMeine} onChange={(e) => setNurMeine(e.target.checked)} />
          <Text className="portal-kal__hinweis">{!nurMeine ? 'Du siehst auch Termine anderer Gruppen. Anmelden kannst du dich nur zu deinen.'
            : d!.familiensicht ? 'Termine deiner Gruppen, deiner Familie und die für alle Mitglieder.' : 'Termine deiner Gruppen und die für alle Mitglieder.'}</Text>
        </div>
      )}
      {!d || !gefiltert || !fuerListe ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <BusyIndicator active={busy} delay={300} style={{ display: 'block', width: '100%' }}>
          <div className="portal-busy-inhalt">
            {ansicht === 'LISTE'
              ? <Liste d={fuerListe} onOeffnen={setDetail} onMelden={melden} onFamilie={meldenFamilie} onKopieren={kopieren} busy={busy}
                       leer={ausgeblendet ? `${ausgeblendet} vergangene Veranstaltung${ausgeblendet === 1 ? ' ist' : 'en sind'} ausgeblendet – „Vergangene anzeigen“ blendet sie ein.`
                         : fGruppen.length || fArt ? 'Keine Veranstaltung passt zu Gruppe und Art in diesem Zeitraum.'
                           : meine && d.events.length ? 'In diesem Zeitraum gibt es nur Veranstaltungen anderer Gruppen – „Nur meine Gruppen“ abwählen, um sie zu sehen.' : undefined} />
              : ansicht === 'MONAT' ? <Monat d={gefiltert} j={monat.j} m={monat.m} onOeffnen={setDetail} onTag={tagOeffnen} />
                : <Tag d={gefiltert} tag={tag} onOeffnen={setDetail} />}
          </div>
        </BusyIndicator>
      )}
    </>
  );

  return (
    <AppPage varianten={{ repid: 'tco.kalender', ansicht: { kompakt, ansicht, tab, vergangene, fGruppen, fArt, nurMeine }, onAnwenden: (a) => { setKompakt(feld(a, 'kompakt', kompakt)); setAnsicht(feld(a, 'ansicht', ansicht)); setTab(feld(a, 'tab', tab)); setVergangene(feld(a, 'vergangene', vergangene)); setFGruppen(gruppenAusVariante(a, fGruppen)); setFArt(feld(a, 'fArt', fArt)); setNurMeine(feld(a, 'nurMeine', nurMeine)); } }} title="Vereinskalender" subtitle="Veranstaltungen, Termine und Mannschaften – mit An- und Abmeldung">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {d && !d.mitglied && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Dein Benutzer ist keinem Mitglied zugeordnet – An- und Abmelden ist nur für Mitglieder möglich.</MessageStrip>}
      {einfach ? kalInhalt : (
      <TabContainer tabLayout="Inline" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key!)}>
        <Tab data-key="kal" text="Kalender" icon="calendar" selected={tab === 'kal'}>
          {kalInhalt}
        </Tab>
        {d?.pflege && (
          <Tab data-key="tabelle" text="Tabelle" icon="table-view" selected={tab === 'tabelle'}>
            <EventTabelle aktiv={tab === 'tabelle'} version={version} kategorien={d.kategorien} gruppen={d.gruppen} onOeffnen={setDetail} onGeaendert={laden} onError={setError} />
          </Tab>
        )}
        {d?.pflege && (
          <Tab data-key="gruppen" text="Gruppen / Mannschaften" icon="group" selected={tab === 'gruppen'}>
            {/* dasselbe Layout wie die App „Mitgliedergruppen“: Baumtabelle mit Suche, Rollen, Anzahl und Aktionen (#16) */}
            <GruppenBaum eingebettet aktiv={tab === 'gruppen'} onGeaendert={laden} />
          </Tab>
        )}
      </TabContainer>
      )}
      {detail !== null && d && <DetailDialog id={detail} pflege={d.pflege} mitglied={d.mitglied} kategorien={d.kategorien} onClose={() => { detailZu(); laden(); }}
                                             onBearbeiten={(e) => { detailZu(); setForm(e); }} onKopieren={kopieren} onError={setError} />}
      {masse && d && <MassenanlageDialog kategorien={d.kategorien} gruppen={d.gruppen} onClose={() => setMasse(false)}
                                         onDone={(t) => { setMasse(false); if (t) toast(t, 5000); laden(); }} />}
      {spielorte && <SpielorteDialog onClose={() => { setSpielorte(false); laden(); }} onMeldung={(t) => toast(t, 6000)} />}
      {nuligaVereine && <NuligaVereineDialog onClose={() => setNuligaVereine(false)} onGespeichert={(t) => { setNuligaVereine(false); toast(t, 6000); }} />}
      {form && d && <EventDialog e={form} d={d} onClose={() => setForm(null)} onGespeichert={(t) => { setForm(null); toast(t, 5000); laden(); }} />}
    </AppPage>
  );
}

function Liste({ d, onOeffnen, onMelden, onFamilie, onKopieren, busy, leer }: {
  d: Daten; onOeffnen: (id: number) => void; onMelden: (e: Ev, s: Status, begleitung?: number) => void; onFamilie: (e: Ev, dabei: string[]) => void; onKopieren: (e: Ev) => void; busy: boolean;
  /** Hinweis, wenn die Liste durch einen Filter leer ist */
  leer?: string;
}) {
  if (!d.events.length) return <Empty>{leer ?? 'In diesem Zeitraum sind keine Veranstaltungen eingetragen.'}</Empty>;
  const gruppen: [string, Ev[]][] = [];
  for (const e of d.events) {
    const k = `${MONATE[new Date(e.beginn).getMonth()]} ${new Date(e.beginn).getFullYear()}`;
    const g = gruppen.find((x) => x[0] === k);
    if (g) g[1].push(e); else gruppen.push([k, [e]]);
  }
  return (
    <>
      {gruppen.map(([titel, liste]) => (
        <Section key={titel} title={titel} count={liste.length} flush>
          <div className="portal-kal__liste">
            {liste.map((e) => {
              const b = new Date(e.beginn);
              return (
                <div key={e.id} className={`portal-kal__ev${e.abgesagt ? ' portal-kal__ev--abgesagt' : ''}`}>
                  <button type="button" className="portal-kal__datum" onClick={() => onOeffnen(e.id)} aria-label={`${e.titel} öffnen`}>
                    <span className="portal-kal__wt">{WT[(b.getDay() + 6) % 7]}</span>
                    <span className="portal-kal__tag">{b.getDate()}</span>
                    <span className="portal-kal__mon">{MONATE[b.getMonth()].slice(0, 3)}</span>
                  </button>
                  <button type="button" className="portal-kal__inhalt" onClick={() => onOeffnen(e.id)}>
                    <span className="portal-kal__titel">{e.titel}{e.abgesagt && <ObjectStatus state="Negative" inverted style={{ marginLeft: '0.5rem' }}>abgesagt</ObjectStatus>}</span>
                    <span className="portal-kal__info">
                      <span>{e.ganztags ? 'ganztags' : `${uhr(e.beginn)}${e.ende ? `–${uhr(e.ende)}` : ''} Uhr`}</span>
                      {e.ort && <span><Icon name="map" className="portal-kal__ico" />{e.ort}{d.pflege && !e.abgesagt && (e.spielort_status === 'UNGEKLAERT' || e.spielort_status === 'ABWEICHUNG')
                        && <Icon name="alert" className="portal-kal__ico portal-kal__so-warn" showTooltip accessibleName={`Spielort prüfen: ${e.spielort_grund ?? ''}`} />}</span>}
                      {e.online_link && <OnlineSymbol />}
                      <span>{d.kategorien[e.kategorie] ?? e.kategorie}</span>
                      {e.gruppen_namen.length > 0 && <span><Icon name="group" className="portal-kal__ico" />{e.gruppen_namen.join(', ')}</span>}
                    </span>
                    {e.anmeldung && (
                      <span className="portal-kal__info">
                        <span><strong>{e.zusagen + e.begleitpersonen}</strong>{e.max_teilnehmer ? ` / ${e.max_teilnehmer}` : ''} Teilnehmer{gesamtText(e)}</span>
                        {e.anmeldeschluss && !e.offen && <span>Anmeldung bis {datum(e.anmeldeschluss)}</span>}
                        {e.voll && <ObjectStatus state="Critical">ausgebucht{e.warteliste ? ` · ${e.warteliste} auf der Warteliste` : ''}</ObjectStatus>}
                        {e.gebuehr ? <span>{euro(e.gebuehr)} je Person</span> : null}
                      </span>
                    )}
                  </button>
                  <div className="portal-kal__aktion">
                    {!d.familiensicht && e.mein_status && <ObjectStatus state={STATUS_STATE[e.mein_status]} showDefaultIcon>{STATUS_TEXT[e.mein_status]}</ObjectStatus>}
                    {d.familiensicht && (e.familie ?? []).some((f) => f.status === 'ZUSAGE') && (
                      <ObjectStatus state="Positive" showDefaultIcon>{(e.familie ?? []).filter((f) => f.status === 'ZUSAGE').map((f) => f.name.split(' ')[0]).join(', ')}</ObjectStatus>
                    )}
                    {e.anmeldung && d.mitglied && !e.offen && (d.familiensicht && (e.familie ?? []).length
                      ? <FamilieMelden e={e} busy={busy} onFamilie={onFamilie} />
                      : <ListeMelden e={e} busy={busy} onMelden={onMelden} />)}
                    {e.anmeldung && e.offen && !e.abgesagt && <Text className="portal-muted portal-small">{e.offen}</Text>}
                    {d.pflege && <Button icon="copy" design="Transparent" tooltip="Als neue Veranstaltung kopieren" accessibleName={`${e.titel} kopieren`} disabled={busy} onClick={() => onKopieren(e)} />}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      ))}
    </>
  );
}

/**
 * Schnell-Anmeldung in der Liste: Dabei / Nicht dabei, bei Veranstaltungen und Arbeitseinsätzen zusätzlich
 * „+ weitere Personen“, die mitgebracht werden (#16). Bei bestehender Zusage wird eine geänderte Anzahl sofort gespeichert.
 */
/**
 * Familiensicht: statt „Dabei / Nicht dabei“ eine Mehrfachauswahl der Personen, für die die Veranstaltung gilt –
 * mit „Alle“ und „Keiner“. Die Auswahl wird sofort gespeichert: Gewählte sagen zu, die übrigen ab.
 */
function FamilieMelden({ e, busy, onFamilie }: { e: Ev; busy: boolean; onFamilie: (e: Ev, dabei: string[]) => void }) {
  const fam = e.familie ?? [];
  const dabei = fam.filter((f) => f.status === 'ZUSAGE').map((f) => f.adrnr);
  const offen = fam.some((f) => !f.status);
  return (
    <MultiComboBox style={{ width: '16rem' }} disabled={busy} noTypeahead accessibleName="Wer ist dabei?"
                   placeholder={offen ? 'Wer ist dabei?' : dabei.length ? undefined : 'Keiner dabei'}
                   onSelectionChange={(x) => {
                     const ids = (x.detail.items as unknown as HTMLElement[]).map((i) => i.dataset.a ?? '');
                     onFamilie(e, ids.includes('*') ? fam.map((f) => f.adrnr) : ids.includes('-') ? [] : ids.filter(Boolean));
                   }}>
      <MultiComboBoxItem data-a="*" text="Alle" />
      <MultiComboBoxItem data-a="-" text="Keiner" />
      {fam.map((f) => <MultiComboBoxItem key={f.adrnr} data-a={f.adrnr} text={f.name} selected={f.status === 'ZUSAGE'} />)}
    </MultiComboBox>
  );
}

function ListeMelden({ e, busy, onMelden }: { e: Ev; busy: boolean; onMelden: (e: Ev, s: Status, begleitung?: number) => void }) {
  const [weitere, setWeitere] = useState(e.meine_begleitung ?? 0);
  useEffect(() => setWeitere(e.meine_begleitung ?? 0), [e.meine_begleitung]);
  return (
    <FlexBox style={{ gap: '0.25rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {e.begleitung_moeglich && (
        <StepInput value={weitere} min={0} max={20} disabled={busy} style={{ width: '7.5rem' }}
                   accessibleName="Weitere Personen, die ich mitbringe" title="Weitere Personen, die ich mitbringe"
                   onChange={(x) => {
                     const n = Math.max(0, Math.min(20, Number(x.target.value) || 0));
                     setWeitere(n);
                     if (e.mein_status === 'ZUSAGE' && n !== e.meine_begleitung) onMelden(e, 'ZUSAGE', n);
                   }} />
      )}
      {e.begleitung_moeglich && <Text className="portal-muted portal-small">weitere</Text>}
      <Button design={e.mein_status === 'ZUSAGE' ? 'Positive' : e.mein_status === 'WARTELISTE' ? 'Attention' : 'Default'} icon="accept" disabled={busy || e.mein_status === 'WARTELISTE'}
              tooltip={e.mein_status === 'WARTELISTE' ? `Du stehst auf der Warteliste (Platz ${e.mein_platz ?? 1}) und rückst nach, sobald ein Platz frei wird` : undefined}
              onClick={() => onMelden(e, 'ZUSAGE', e.begleitung_moeglich ? weitere : 0)}>
        {e.mein_status === 'WARTELISTE' ? `Warteliste (Platz ${e.mein_platz ?? 1})` : e.voll && e.mein_status !== 'ZUSAGE' ? 'Auf die Warteliste' : 'Dabei'}</Button>
      <Button design={e.mein_status === 'ABSAGE' ? 'Negative' : 'Default'} icon="decline" disabled={busy} onClick={() => onMelden(e, 'ABSAGE', 0)}>Nicht dabei</Button>
    </FlexBox>
  );
}

function Monat({ d, j, m, onOeffnen, onTag }: { d: Daten; j: number; m: number; onOeffnen: (id: number) => void; onTag: (iso: string) => void }) {
  const erster = new Date(j, m, 1);
  const tage: (Date | null)[] = Array((erster.getDay() + 6) % 7).fill(null);
  for (let t = 1; t <= new Date(j, m + 1, 0).getDate(); t++) tage.push(new Date(j, m, t));
  const h = tagIso(new Date());
  return (
    <>
    <div className="portal-kal__monatsraster">
      {WT.map((t) => <div key={t} className="portal-kal__kopf">{t}</div>)}
      {tage.map((t, i) => {
        if (!t) return <div key={`l${i}`} />;
        const iso = tagIso(t);
        const evs = d.events.filter((e) => tagIso(new Date(e.beginn)) <= iso && tagIso(new Date(e.ende ?? e.beginn)) >= iso);
        return (
          <div key={iso} className={`portal-kal__zelle${iso === h ? ' portal-kal__zelle--heute' : ''}`}>
            <button type="button" className="portal-kal__zelle-nr" title="Tagesansicht öffnen" onClick={() => onTag(iso)}>{t.getDate()}</button>
            {evs.map((e) => (
              <button key={e.id} type="button" className={`portal-kal__chip portal-kal__chip--art-${e.kategorie} portal-kal__chip--${e.mein_status ?? 'OFFEN'}${e.abgesagt ? ' portal-kal__chip--abgesagt' : ''}`}
                      onClick={() => onOeffnen(e.id)} title={`${e.titel} · ${zeitText(e)} · ${d.kategorien[e.kategorie] ?? e.kategorie}${e.mein_status ? ` · ${STATUS_TEXT[e.mein_status]}` : ''}`}>
                {!e.ganztags && <b>{uhr(e.beginn)}</b>} {e.titel}
              </button>
            ))}
          </div>
        );
      })}
    </div>
    <Legende kategorien={d.kategorien} />
    </>
  );
}

function Legende({ kategorien }: { kategorien: Record<string, string> }) {
  return (
    <div className="portal-kal__legende">
      {Object.entries(kategorien).map(([k, t]) => <span key={k} className={`portal-kal__legende-art portal-kal__chip--art-${k}`}>{t}</span>)}
      <span><span className="portal-kal__legende-punkt" style={{ background: '#36a41d' }} />Zusage</span>
      <span><span className="portal-kal__legende-punkt" style={{ background: '#e76500' }} />Vielleicht</span>
      <span><span className="portal-kal__legende-punkt" style={{ background: '#d20a0a' }} />Absage</span>
    </div>
  );
}

/** Stundenraster der Tagesansicht: Standard 8–22 Uhr, erweitert um frühere bzw. spätere Termine */
const TAG_VON = 8, TAG_BIS = 22;
/** Höhe einer Stunde in rem (CSS: .portal-kal__tag-stunde) */
const STUNDE_REM = 3.5;

/**
 * Tagesansicht: ganztägige und mehrtägige Termine oben, darunter ein Stundenraster mit den Terminen nach Uhrzeit.
 * Überschneiden sich Termine, stehen sie nebeneinander. Ein Klick öffnet die Veranstaltung.
 */
function Tag({ d, tag, onOeffnen }: { d: Daten; tag: string; onOeffnen: (id: number) => void }) {
  const start = ausIso(tag).getTime(), ende = start + 86_400_000;
  const am = d.events.filter((e) => tagIso(new Date(e.beginn)) <= tag && tagIso(new Date(e.ende ?? e.beginn)) >= tag);
  // ganztags oder über Mitternacht hinaus: oben als Band; sonst im Raster
  const band = am.filter((e) => e.ganztags || tagIso(new Date(e.beginn)) !== tagIso(new Date(e.ende ?? e.beginn)));
  const raster = am.filter((e) => !band.includes(e))
    .map((e) => {
      const b = new Date(e.beginn).getTime();
      // ohne Ende: eine Stunde, mindestens aber eine halbe Stunde sichtbar
      const en = Math.min(ende, Math.max(e.ende ? new Date(e.ende).getTime() : b + 3_600_000, b + 1_800_000));
      return { e, von: (b - start) / 3_600_000, bis: (en - start) / 3_600_000 };
    })
    .sort((a, b) => a.von - b.von || b.bis - a.bis);
  // Spalten für Überschneidungen: je Gruppe sich überlappender Termine eigene Spaltenzahl
  const spalte = new Map<number, { s: number; n: number }>();
  let gruppe: typeof raster = [], gruppeBis = -1, belegt: number[] = [];
  const abschliessen = () => { const n = Math.max(1, belegt.length); for (const x of gruppe) spalte.get(x.e.id)!.n = n; gruppe = []; belegt = []; };
  for (const x of raster) {
    if (x.von >= gruppeBis) { abschliessen(); gruppeBis = -1; }
    let s = belegt.findIndex((bis) => bis <= x.von);
    if (s < 0) { s = belegt.length; belegt.push(x.bis); } else belegt[s] = x.bis;
    spalte.set(x.e.id, { s, n: 1 });
    gruppe.push(x); gruppeBis = Math.max(gruppeBis, x.bis);
  }
  abschliessen();
  const vonH = Math.min(TAG_VON, ...raster.map((x) => Math.floor(x.von)));
  const bisH = Math.max(TAG_BIS, ...raster.map((x) => Math.ceil(x.bis)));
  const stunden = Array.from({ length: bisH - vonH }, (_, i) => vonH + i);
  const jetzt = new Date();
  const jetztH = tagIso(jetzt) === tag ? jetzt.getHours() + jetzt.getMinutes() / 60 : null;
  const chip = (e: Ev, extra = '') => `portal-kal__chip portal-kal__chip--art-${e.kategorie} portal-kal__chip--${e.mein_status ?? 'OFFEN'}${e.abgesagt ? ' portal-kal__chip--abgesagt' : ''}${extra}`;
  const titel = (e: Ev) => `${e.titel} · ${zeitText(e)} · ${d.kategorien[e.kategorie] ?? e.kategorie}${e.mein_status ? ` · ${STATUS_TEXT[e.mein_status]}` : ''}`;
  return (
    <div className="portal-kal__tagesansicht">
      {band.length > 0 && (
        <div className="portal-kal__tag-band">
          <span className="portal-kal__tag-label">ganztags</span>
          <div className="portal-kal__tag-bandliste">
            {band.map((e) => (
              <button key={e.id} type="button" className={chip(e)} onClick={() => onOeffnen(e.id)} title={titel(e)}>
                {e.titel}{!e.ganztags && <span className="portal-kal__tag-zeit"> · {zeitText(e)}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {!am.length && <Text className="portal-muted" style={{ display: 'block', margin: '0.25rem 0 0.75rem' }}>An diesem Tag gibt es keine Veranstaltung.</Text>}
      <div className="portal-kal__tag-raster" style={{ height: `${stunden.length * STUNDE_REM}rem` }}>
        {stunden.map((h, i) => (
          <div key={h} className="portal-kal__tag-stunde" style={{ top: `${i * STUNDE_REM}rem` }}>
            <span className="portal-kal__tag-label">{String(h).padStart(2, '0')}:00</span>
          </div>
        ))}
        {jetztH !== null && jetztH >= vonH && jetztH <= bisH && (
          <div className="portal-kal__tag-jetzt" style={{ top: `${(jetztH - vonH) * STUNDE_REM}rem` }} title="jetzt" />
        )}
        <div className="portal-kal__tag-spalte">
          {raster.map(({ e, von, bis }) => {
            const p = spalte.get(e.id)!;
            const hoch = (bis - von) * STUNDE_REM;
            return (
              <button key={e.id} type="button" className={chip(e, ' portal-kal__tag-termin')} onClick={() => onOeffnen(e.id)} title={titel(e)}
                      style={{ top: `${(von - vonH) * STUNDE_REM}rem`, height: `${hoch}rem`, left: `${(p.s / p.n) * 100}%`, width: `calc(${100 / p.n}% - 0.25rem)` }}>
                <b>{uhr(e.beginn)}{e.ende ? `–${uhr(e.ende)}` : ''}</b> {e.titel}
                {hoch >= 2.5 && e.ort && <span className="portal-kal__tag-ort">{e.ort}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <Legende kategorien={d.kategorien} />
    </div>
  );
}

function DetailDialog({ id, pflege, mitglied, kategorien, onClose, onBearbeiten, onKopieren, onError }: {
  id: number; pflege: boolean; mitglied: boolean; kategorien: Record<string, string>; onClose: () => void; onBearbeiten: (e: Ev) => void; onKopieren: (e: Ev) => void; onError: (t: string) => void;
}) {
  const [x, setX] = useState<Detail | null>(null);
  const [mitglieder, setMitglieder] = useState<{ adrnr: string; name: string }[]>([]);
  const [r, setR] = useState<{ status: Status; begleitung: string; kommentar: string }>({ status: 'ZUSAGE', begleitung: '0', kommentar: '' });
  const [busy, setBusy] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const [einladen, setEinladen] = useState(false);
  const [meldelisten, setMeldelisten] = useState(false);
  const [papier, setPapier] = useState<'drucken' | 'uebertragen' | null>(null);
  const laden = () => api.get<Detail>(`${K}/${id}?fremde=1`).then((v) => { setX(v); setR({ status: v.event.mein_status === 'WARTELISTE' ? 'ZUSAGE' : v.event.mein_status ?? 'ZUSAGE', begleitung: String(v.event.meine_begleitung ?? 0), kommentar: v.event.mein_kommentar ?? '' }); }).catch((e) => { onError(e.message); onClose(); });
  useEffect(() => { laden(); if (pflege) api.get<typeof mitglieder>(`${K}/pflege/mitglieder?event=${id}`).then(setMitglieder).catch(fehlerMelden('Mitglieder')); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text?: string }>) {
    setBusy(true);
    try { const t = await fn(); if (t?.text) toast(t.text, 4000); await laden(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  // Fahrgemeinschaft: lädt mit jeder neu geladenen Veranstaltung (z. B. nach einer Zusage) neu
  const fahrt = useFahrten(id, x);
  // Anfahrt als Seitenleiste rechts; schmaler als ein Tablet (20.12.2026, Torsten vermisste sie auf dem Handy): Fahrgemeinschaft
  // direkt im Termin über der Teilnehmerliste, die Route als eine Zeile, die Karte und Zeiten in einem eigenen Fenster öffnet
  const schmal = useKlein(BREITE.tablet);
  const [routeOffen, setRouteOffen] = useState(false);
  // Route vom Clubhaus zum (fremden) Spielort – nur mit Fahrgemeinschaft, dort steht sie oben in der Anfahrt
  const route = useRoute(id, !!fahrt.d?.aktiv && !!x?.event.spielort && !x.event.spielort.eigen && !x.event.abgesagt);
  if (!x) return null;
  const e = x.event;
  const fahrtAktiv = !!fahrt.d?.aktiv && !e.abgesagt;
  const fahrtTeil = <>
    {route && <RouteBlock r={route} titel={e.titel} />}
    <Anfahrt id={id} d={fahrt.d} laden={fahrt.laden} pflege={pflege} zugesagt={e.mein_status === 'ZUSAGE'} vorschlagAbfahrt={route?.losfahren} onError={onError} />
  </>;
  const seite = fahrtAktiv && !schmal;
  /** Name in der Teilnehmerliste: Farbe zeigt, wie die Person hinkommt */
  const fahrtKlasse = (p: { adrnr?: string; name: string }) => { const a = fahrtArt(fahrtAktiv ? fahrt.d : null, p); return a ? ` portal-fg__chip portal-fg__chip--${a}` : ''; };
  const fahrtTitel = (p: { adrnr?: string; name: string }) => { const a = fahrtArt(fahrtAktiv ? fahrt.d : null, p); return a ? FAHRT_TEXT[a] : undefined; };
  const familieMelden = (e.familie ?? []).some((f) => f.adrnr !== x.ich);
  const setzeFuer = (adrnr: string, status: Status | null) => lauf(() => api.post(`${K}/${id}/teilnehmer`, { adrnr, status }));
  return createPortal(
    <Dialog open headerText={e.titel} onClose={onClose} style={{ width: seite ? DIALOG_BREITE.XL : DIALOG_BREITE.L }}
            footer={<FussLeiste startContent={pflege ? <>
                           <Button icon="edit" onClick={() => onBearbeiten(e)}>Bearbeiten</Button>
                           <Button icon="copy" onClick={() => onKopieren(e)}>Kopieren</Button>
                           <Button icon="excel-attachment" onClick={() => download(`${K}/${id}/csv`, `Teilnehmer_${e.titel.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.csv`)}>Teilnehmerliste</Button>
                           <Button icon="delete" design="Transparent" disabled={busy} onClick={() => setLoeschen(true)}>Löschen</Button>
                         </> : undefined}
                         endContent={<>
                           {e.medenspiel && <Button icon="pdf-attachment" onClick={() => setMeldelisten(true)}>Meldelisten</Button>}
                           <Button onClick={onClose}>Schließen</Button>
                         </>} />}>
      {einladen && <EinladungDialog id={id} titel={e.titel} onClose={() => setEinladen(false)} />}
      {papier === 'drucken' && <AnmeldelisteDialog id={id} titel={e.titel} onClose={() => setPapier(null)} />}
      {papier === 'uebertragen' && <PapierlisteDialog id={id} titel={e.titel} begleitung={!!e.begleitung_moeglich} mitglieder={mitglieder}
                                                      angemeldet={new Set(x.teilnehmer.liste.filter((t) => t.status === 'ZUSAGE').map((t) => t.adrnr))}
                                                      onClose={() => setPapier(null)} onGespeichert={() => { laden(); }} />}
      {meldelisten && <PdfDialog url={`${K}/${id}/meldelisten`} title={`Meldelisten – ${e.titel}`}
                                 filename={`Meldelisten_${e.titel.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`} onClose={() => setMeldelisten(false)} />}
      <ConfirmDialog open={loeschen} danger title="Veranstaltung löschen" confirmText="Löschen"
                     text={`„${e.titel}“ endgültig löschen? Das geht nur, solange niemand angemeldet ist, und lässt sich nicht rückgängig machen.`}
                     onCancel={() => setLoeschen(false)}
                     onConfirm={() => { setLoeschen(false); lauf(async () => { const t = await api.del<{ text: string }>(`${K}/${id}`); onClose(); return t; }); }} />
      {routeOffen && route && (
        <Dialog open headerText={`Route · ${routeKurz(route)}`} onClose={() => setRouteOffen(false)} style={{ width: DIALOG_BREITE.M }}
                footer={<FussLeiste endContent={<Button onClick={() => setRouteOffen(false)}>Schließen</Button>} />}>
          <RouteBlock r={route} titel={e.titel} />
        </Dialog>
      )}
      <div className={seite ? 'portal-kal__mit-seite' : undefined}>
      <div className="portal-kal__detail">
        {e.abgesagt && <MessageStrip design="Negative" hideCloseButton>Diese Veranstaltung ist abgesagt.</MessageStrip>}
        <div className="portal-kal__fakten">
          <span><Icon name="appointment" className="portal-kal__ico" />{zeitText(e)}</span>
          {e.ort && <span><Icon name="map" className="portal-kal__ico" />{e.ort}</span>}
          <span><Icon name="tag" className="portal-kal__ico" />{kategorien[e.kategorie] ?? e.kategorie}</span>
          {e.gruppen_namen.length > 0 && <span><Icon name="group" className="portal-kal__ico" />nur für {e.gruppen_namen.join(', ')}</span>}
          {e.anmeldeschluss && <span><Icon name="lateness" className="portal-kal__ico" />Anmeldeschluss {datum(e.anmeldeschluss)} {uhr(e.anmeldeschluss)}</span>}
        </div>
        {e.spielort && !e.spielort.eigen && (
          <div className="portal-kal__so-detail">
            <Icon name="map" className="portal-kal__ico" />
            <span><strong>{e.spielort.name}</strong>{adresseText(e.spielort) ? ` · ${adresseText(e.spielort)}` : ''}</span>
            <KartenLinks o={e.spielort} />
            {e.spielort.hinweis && <div className="portal-muted portal-small" style={{ flexBasis: '100%' }}>{e.spielort.hinweis}</div>}
          </div>
        )}
        {pflege && !e.abgesagt && (e.spielort_status === 'UNGEKLAERT' || e.spielort_status === 'ABWEICHUNG') && (
          <MessageStrip design="Critical" hideCloseButton>
            Spielort {e.spielort_status === 'UNGEKLAERT' ? 'ungeklärt' : 'prüfen'}: {e.spielort_grund} – unter „Spielorte“ klären.
          </MessageStrip>
        )}
        {e.online_link && !e.abgesagt && <OnlineLeiste link={e.online_link} />}
        {e.beschreibung && <div className="portal-kal__beschreibung"><LinkText text={e.beschreibung} /></div>}
        {/* im Inhalt statt in der Fußleiste: dort ist auf dem Handy kein Platz für einen weiteren Knopf */}
        {pflege && !e.abgesagt && (
          <div><Button icon="email" tooltip="Einladungslink kopieren, teilen oder per E-Mail an die Mitglieder senden" onClick={() => setEinladen(true)}>Einladen</Button></div>
        )}

        {/* Familie: gilt die Veranstaltung (auch) für Personen, die über mich zahlen (z. B. Kinder), melde ich sie hier an oder ab */}
        {e.anmeldung && mitglied && familieMelden && (
          <section className="portal-kal__rm">
            <Label showColon>Wer ist dabei?</Label>
            {e.offen ? <Text className="portal-muted">{e.offen}</Text> : (
              <FlexBox style={{ gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <FamilieMelden e={e} busy={busy} onFamilie={(_, dabei) => lauf(() => api.post(`${K}/${id}/rueckmeldung-familie`, { dabei }))} />
                <Text className="portal-muted portal-small">Ausgewählte sagen zu, alle anderen ab.</Text>
              </FlexBox>
            )}
          </section>
        )}
        {e.gebuehr ? <Text>Teilnahmegebühr: <strong>{euro(e.gebuehr)}</strong> je Person – {e.meine_gebuehr === 'BEZAHLT' ? 'deine ist bezahlt, danke!' : 'der Verein rechnet sie nach der Veranstaltung ab, oder du bezahlst sie gleich online.'}</Text> : null}
        {/* Online-Zahlung: eigene Teilnahmegebühr nach der Zusage sofort bezahlen (nicht, wenn sie schon bezahlt ist oder per Lastschrift eingezogen wird) */}
        {e.gebuehr && mitglied && !e.abgesagt && e.mein_status === 'ZUSAGE' && !e.meine_gebuehr?.match(/BEZAHLT|IM_LAUF/) ? (
          <JetztBezahlen ziel="VERANSTALTUNG" bezug={String(id)} betrag={Math.round(e.gebuehr * (1 + (e.meine_begleitung || 0)) * 100) / 100} onError={onError} />
        ) : null}
        {e.anmeldung && mitglied && !familieMelden && (
          <section className="portal-kal__rm">
            <Label showColon>Meine Rückmeldung</Label>
            {e.mein_status === 'WARTELISTE' && <MessageStrip design="Information" hideCloseButton>Du stehst auf der Warteliste (Platz {e.mein_platz ?? 1}) und rückst automatisch nach, sobald ein Platz frei wird.</MessageStrip>}
            {!e.offen && e.voll && e.mein_status !== 'ZUSAGE' && e.mein_status !== 'WARTELISTE' && <Text className="portal-muted">Ausgebucht – mit einer Zusage kommst du auf die Warteliste.</Text>}
            {e.offen ? <Text className="portal-muted">{e.offen}{e.mein_status ? ` Deine Rückmeldung: ${STATUS_TEXT[e.mein_status]}.` : ''}</Text> : (
              <>
                <SegmentedButton onSelectionChange={(ev) => setR({ ...r, status: (ev.detail.selectedItems[0] as HTMLElement).dataset.s as Status })}>
                  {antworten(e).map((s) => <SegmentedButtonItem key={s} data-s={s} selected={r.status === s}>{STATUS_TEXT[s]}</SegmentedButtonItem>)}
                </SegmentedButton>
                <div className="portal-kal__rm-felder">
                  {e.begleitung_moeglich && r.status !== 'ABSAGE' && (
                    <FlexBox style={{ gap: '0.5rem', alignItems: 'center' }}>
                      <Label>Weitere Personen, die ich mitbringe</Label>
                      <StepInput value={Number(r.begleitung) || 0} min={0} max={20} style={{ width: '8rem' }} accessibleName="Weitere Personen, die ich mitbringe"
                                 onChange={(ev) => setR({ ...r, begleitung: String(ev.target.value ?? 0) })} />
                    </FlexBox>
                  )}
                  <Input value={r.kommentar} maxlength={300} onInput={(ev) => setR({ ...r, kommentar: ev.target.value })} placeholder="Kommentar (optional)" style={{ flex: 1 }} />
                  <Button design="Emphasized" disabled={busy}
                          onClick={() => lauf(() => api.post(`${K}/${id}/rueckmeldung`, { status: r.status, begleitung: Number(r.begleitung) || 0, kommentar: r.kommentar || null }))}>Speichern</Button>
                </div>
              </>
            )}
          </section>
        )}

        {/* schmal: Fahrgemeinschaft direkt im Termin statt der Seitenleiste, die Route als Zeile */}
        {fahrtAktiv && schmal && fahrt.d && (
          <section className="portal-fg-handy" aria-label="Fahrgemeinschaft">
            <div className="portal-fg-seite__kopf"><Icon name="car-rental" className="portal-fg__ico portal-fg__ico--auto" /><strong>Fahrgemeinschaft</strong><span className="portal-muted portal-small">{fahrtKurz(fahrt.d)}</span></div>
            {route && (
              <button type="button" className="portal-fg__zeile" onClick={() => setRouteOffen(true)}>
                <Icon name="map" className="portal-fg__ico portal-fg__ico--auto" />
                <span className="portal-fg__zeile-text"><strong>Route</strong> · {routeKurz(route)}</span>
                <Icon name="slim-arrow-right" className="portal-fg__ico" />
              </button>
            )}
            <Anfahrt id={id} d={fahrt.d} laden={fahrt.laden} pflege={pflege} zugesagt={e.mein_status === 'ZUSAGE'} vorschlagAbfahrt={route?.losfahren} onError={onError} />
          </section>
        )}
        {e.anmeldung && (
          <section>
            <Label showColon>
              {e.zusagen + e.begleitpersonen} Teilnehmer{gesamtText(e)}{e.max_teilnehmer ? ` von ${e.max_teilnehmer} Plätzen` : ''}{e.warteliste ? ` · ${e.warteliste} auf der Warteliste` : ''}{pflege ? ` · ${e.absagen} Absage(n) · ${e.vielleicht} vielleicht${e.ersatz ? ` · ${e.ersatz} als Ersatz` : ''}` : ''}
            </Label>
            {!pflege && (x.teilnehmer.zusagen.length
              ? <div className="portal-kal__namen">{x.teilnehmer.zusagen.map((z) => <span key={z.name} className={fahrtKlasse(z).trim() || undefined} title={fahrtTitel(z)}>{z.name}{z.begleitung ? ` +${z.begleitung}` : ''}{lkText(z.lk)}</span>)}</div>
              : <Text className="portal-muted portal-small">{e.teilnehmer_sichtbar ? 'Noch keine Zusagen.' : 'Die Teilnehmerliste ist nur für die Organisatoren sichtbar.'}</Text>)}
            {pflege && !e.abgesagt && (
              <FlexBox wrap="Wrap" style={{ gap: '0.5rem', margin: '0.25rem 0 0.5rem' }}>
                <Button icon="print" design="Transparent" onClick={() => setPapier('drucken')} tooltip="Anmeldeliste zum Aushängen und Eintragen, mit QR-Code zur Online-Anmeldung">Anmeldeliste drucken</Button>
                <Button icon="request" design="Transparent" disabled={busy} onClick={() => setPapier('uebertragen')} tooltip="Namen von der ausgehängten Liste auf einmal als Zusage eintragen">Papierliste übertragen</Button>
              </FlexBox>
            )}
            {pflege && (
              <div className="portal-kal__tabelle">
                {x.teilnehmer.liste.map((t) => (
                  <div key={t.adrnr} className="portal-kal__tn">
                    <span>{t.status === 'ZUSAGE' && fahrtTitel(t) && <span className={fahrtKlasse(t).trim()} style={{ marginRight: '0.375rem' }}>{fahrtTitel(t)}</span>}{t.name}{t.begleitung ? ` +${t.begleitung}` : ''}{lkText(t.lk)}{t.kommentar && <span className="portal-muted"> – {t.kommentar}</span>}</span>
                    <Select style={{ width: '9rem' }} disabled={busy} onChange={(ev) => { const s = (ev.detail.selectedOption as HTMLElement).dataset.s; setzeFuer(t.adrnr, s === 'X' ? null : s as Status); }}>
                      {[...antworten(e), 'WARTELISTE' as Status].map((s) => <Option key={s} data-s={s} selected={t.status === s}>{STATUS_TEXT[s]}</Option>)}
                      <Option data-s="X">entfernen</Option>
                    </Select>
                  </div>
                ))}
                {x.teilnehmer.offen.length > 0 && <>
                  <Label style={{ marginTop: '0.5rem' }}>Noch keine Rückmeldung ({x.teilnehmer.offen.length})</Label>
                  {x.teilnehmer.offen.map((t) => (
                    <div key={t.adrnr} className="portal-kal__tn portal-kal__tn--offen">
                      <span>{t.name}{lkText(t.lk)}</span>
                      <FlexBox style={{ gap: '0.25rem' }}>
                        <Button icon="accept" design="Transparent" tooltip="Zusage eintragen" disabled={busy} onClick={() => setzeFuer(t.adrnr, 'ZUSAGE')} />
                        <Button icon="decline" design="Transparent" tooltip="Absage eintragen" disabled={busy} onClick={() => setzeFuer(t.adrnr, 'ABSAGE')} />
                      </FlexBox>
                    </div>
                  ))}
                </>}
                <AuswahlBox eintraege={mitglieder.filter((m) => !x.teilnehmer.liste.some((t) => t.adrnr === m.adrnr)).map((m) => ({ key: m.adrnr, text: m.name }))} wert="" placeholder={e.gruppen.length ? 'Mitglied der Gruppe eintragen …' : 'Mitglied eintragen …'} style={{ width: '100%', marginTop: '0.5rem' }}
                            onWaehle={(k) => { if (k) setzeFuer(k, 'ZUSAGE'); }} />
              </div>
            )}
          </section>
        )}
        {/* ausgeschaltet: die Pflege bietet hier eine Fahrgemeinschaft an */}
        {!e.abgesagt && !fahrtAktiv && pflege && <Anfahrt id={id} d={fahrt.d} laden={fahrt.laden} pflege zugesagt={false} onError={onError} />}
        <Helferplan id={id} onError={onError} />
        {!e.fremd && <EventBilder id={id} titel={e.titel} pflege={pflege} />}
        {pflege && e.gebuehr ? <Gebuehren id={id} onError={onError} /> : null}
      </div>
      {seite && (
        <aside className="portal-fg-seite" aria-label="Anfahrt">
          <div className="portal-fg-seite__kopf"><Icon name="car-rental" className="portal-fg__ico portal-fg__ico--auto" /><strong>Anfahrt</strong><span className="portal-muted portal-small">{fahrtKurz(fahrt.d)}</span></div>
          {fahrtTeil}
          {e.spielort && !e.spielort.eigen && <div className="portal-muted portal-small">Ziel: {e.spielort.name}{adresseText(e.spielort) ? `, ${adresseText(e.spielort)}` : ''}</div>}
        </aside>
      )}
      </div>
    </Dialog>,
    document.body,
  );
}

function EventDialog({ e, d, onClose, onGespeichert }: { e: Partial<Ev>; d: Daten; onClose: () => void; onGespeichert: (t: string) => void }) {
  const [f, setF] = useState({
    titel: e.titel ?? '', beschreibung: e.beschreibung ?? '', ort: e.ort ?? '', kategorie: e.kategorie ?? 'VERANSTALTUNG',
    beginn: lokal(e.beginn ?? null), ende: lokal(e.ende ?? null), ganztags: !!e.ganztags, anmeldung: e.anmeldung ?? true,
    anmeldeschluss: lokal(e.anmeldeschluss ?? null), max: e.max_teilnehmer ? String(e.max_teilnehmer) : '', ziel: e.ziel_teilnehmer ? String(e.ziel_teilnehmer) : '', begleitung: !!e.begleitung,
    sichtbar: e.teilnehmer_sichtbar ?? true, gruppen: e.gruppen ?? [], abgesagt: !!e.abgesagt,
    gebuehr: e.gebuehr ? String(e.gebuehr).replace('.', ',') : '', konto: e.gebuehr_konto ?? '', online: e.online_link ?? '',
    // neu: vorbelegt bei Veranstaltung und Turnier (#640); beim Ändern gilt, was gespeichert ist
    homepage: e.homepage ?? (!e.id && ['VERANSTALTUNG', 'TURNIER'].includes(e.kategorie ?? 'VERANSTALTUNG')),
    spielort: e.spielort_id ?? null,
  });
  // Spielorte (Hallen, Anlagen) zur Auswahl – wählt man einen, wird der Ort vorbelegt
  const [orte, setOrte] = useState<{ id: number; name: string; aktiv: boolean; eigen: boolean }[]>([]);
  useEffect(() => { if (d.pflege) api.get<{ spielorte: { id: number; name: string; aktiv: boolean; eigen: boolean }[] }>(`${K}/spielorte`).then((r) => setOrte(r.spielorte)).catch(() => setOrte([])); }, [d.pflege]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function speichern() {
    setBusy(true); setError(null);
    try {
      const body = {
        titel: f.titel, beschreibung: f.beschreibung || null, ort: f.ort || null, kategorie: f.kategorie, beginn: ausLokal(f.beginn), ende: ausLokal(f.ende),
        ganztags: f.ganztags, anmeldung: f.anmeldung, anmeldeschluss: f.anmeldung ? ausLokal(f.anmeldeschluss) : null, max_teilnehmer: f.max ? Number(f.max) : null, ziel_teilnehmer: f.anmeldung && f.ziel ? Number(f.ziel) : null,
        begleitung: f.begleitung, teilnehmer_sichtbar: f.sichtbar, gruppen: f.gruppen, abgesagt: f.abgesagt,
        gebuehr: f.anmeldung && f.gebuehr.trim() ? (zahlLesen(f.gebuehr.trim()) ?? 0) : null, gebuehr_konto: f.anmeldung && f.gebuehr.trim() ? f.konto.trim() || null : null,
        online_link: f.online.trim() || null, homepage: f.homepage, spielort_id: f.spielort,
      };
      const r = e.id ? await api.put<{ text: string }>(`${K}/${e.id}`, body) : await api.post<{ text: string }>(K, body);
      onGespeichert(r.text);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText={e.id ? 'Veranstaltung bearbeiten' : 'Neue Veranstaltung'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy || !f.titel.trim() || !f.beginn} onClick={speichern}>Speichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-kal__form">
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        <Label required>Titel</Label>
        <Input value={f.titel} maxlength={120} onInput={(x) => setF({ ...f, titel: x.target.value })} />
        <div className="portal-kal__zwei">
          <div><Label>Art</Label>
            <Select style={{ width: '100%' }} onChange={(x) => { const k = (x.detail.selectedOption as HTMLElement).dataset.k!; setF({ ...f, kategorie: k, ...(e.id ? {} : { homepage: ['VERANSTALTUNG', 'TURNIER'].includes(k) }) }); }}>
              {Object.entries(d.kategorien).map(([k, t]) => <Option key={k} data-k={k} selected={f.kategorie === k}>{t}</Option>)}
            </Select>
          </div>
          <div><Label>Ort</Label><Input value={f.ort} onInput={(x) => setF({ ...f, ort: x.target.value })} style={{ width: '100%' }} placeholder="z. B. Clubhaus" /></div>
        </div>
        {orte.length > 0 && (
          <>
            <Label>Spielort (Adresse und Route für Google Maps)</Label>
            <Select style={{ width: '100%' }} onChange={(x) => {
              const sid = Number((x.detail.selectedOption as HTMLElement).dataset.s) || null;
              const alt = orte.find((o) => o.id === f.spielort), neu = orte.find((o) => o.id === sid);
              const ortName = (o?: { name: string; eigen: boolean }) => (o ? (o.eigen ? 'TC Oberthal' : o.name) : '');
              // Ort mitziehen, solange er leer ist oder dem bisherigen Spielort entspricht
              const mit = !f.ort.trim() || (alt && f.ort.startsWith(ortName(alt)));
              setF({ ...f, spielort: sid, ...(mit && neu ? { ort: ortName(neu) + (alt ? f.ort.slice(ortName(alt).length) : '') } : {}) });
            }}>
              <Option data-s="" selected={!f.spielort}>kein Spielort</Option>
              {orte.filter((o) => o.aktiv || o.id === f.spielort).map((o) => <Option key={o.id} data-s={o.id} selected={f.spielort === o.id}>{o.name}</Option>)}
            </Select>
          </>
        )}
        <div className="portal-kal__zwei">
          <div><Label required>Beginn</Label><DateTimePicker value={f.beginn} valueFormat="yyyy-MM-dd'T'HH:mm" displayFormat="dd.MM.yyyy HH:mm" style={{ width: '100%' }} onChange={(x) => setF({ ...f, beginn: x.detail.value })} /></div>
          <div><Label>Ende</Label><DateTimePicker value={f.ende} valueFormat="yyyy-MM-dd'T'HH:mm" displayFormat="dd.MM.yyyy HH:mm" style={{ width: '100%' }} onChange={(x) => setF({ ...f, ende: x.detail.value })} /></div>
        </div>
        <CheckBox text="ganztägig" checked={f.ganztags} onChange={(x) => setF({ ...f, ganztags: x.target.checked })} />
        <Label>Online-Teilnahme (Link, z. B. Teams-Meeting)</Label>
        <Input value={f.online} type="URL" icon={<Icon name="video" />} placeholder="https://teams.microsoft.com/…" style={{ width: '100%' }}
               onInput={(x) => setF({ ...f, online: x.target.value })} />
        <Label>Beschreibung</Label>
        <TextArea rows={5} value={f.beschreibung} maxlength={5000} onInput={(x) => setF({ ...f, beschreibung: x.target.value })} placeholder="Ablauf, Kosten, Mitbringen, Ansprechpartner …" />
        <Label>Nur für Gruppen (leer = alle Mitglieder)</Label>
        <MultiComboBox placeholder="alle Mitglieder" onSelectionChange={(x) => setF({ ...f, gruppen: x.detail.items.map((i) => Number((i as HTMLElement).dataset.g)) })}>
          {d.gruppen.filter((g) => g.aktiv || f.gruppen.includes(g.id)).map((g) => <MultiComboBoxItem key={g.id} data-g={g.id} text={g.name} selected={f.gruppen.includes(g.id)} />)}
        </MultiComboBox>
        <CheckBox text="An- und Abmeldung" checked={f.anmeldung} onChange={(x) => setF({ ...f, anmeldung: x.target.checked })} />
        {f.anmeldung && (
          <>
            <div className="portal-kal__zwei">
              <div><Label>Anmeldeschluss</Label><DateTimePicker value={f.anmeldeschluss} valueFormat="yyyy-MM-dd'T'HH:mm" displayFormat="dd.MM.yyyy HH:mm" style={{ width: '100%' }} onChange={(x) => setF({ ...f, anmeldeschluss: x.detail.value })} /></div>
              <div><Label>Max. Teilnehmer</Label><Input type="Number" value={f.max} onInput={(x) => setF({ ...f, max: x.target.value })} style={{ width: '100%' }} placeholder="unbegrenzt" /></div>
            </div>
            <div className="portal-kal__zwei">
              <div><Label>Ziel Teilnehmer</Label><Input type="Number" value={f.ziel} onInput={(x) => setF({ ...f, ziel: x.target.value })} style={{ width: '100%' }} placeholder="z. B. 15 Helfer"
                                                       accessibleName="Ziel Teilnehmer: so viele sollen kommen (keine Grenze) – die App Rückmeldungen warnt, wenn es weniger sind" /></div>
              <div><Text className="portal-muted portal-small">Ziel: so viele sollen kommen – keine Grenze. Die App „Rückmeldungen“ warnt, wenn weniger zugesagt haben.</Text></div>
            </div>
            {BEGLEITUNG_IMMER.includes(f.kategorie)
              ? <CheckBox text="Weitere Personen anmeldbar (bei dieser Art immer)" checked disabled />
              : <CheckBox text="Weitere Personen anmeldbar (Begleitpersonen)" checked={f.begleitung} onChange={(x) => setF({ ...f, begleitung: x.target.checked })} />}
            <div className="portal-kal__zwei">
              <div><Label>Teilnahmegebühr je Person (€)</Label><Input value={f.gebuehr} onInput={(x) => setF({ ...f, gebuehr: x.target.value })} style={{ width: '100%' }} placeholder="keine" /></div>
              <div><Label>Erlöskonto der Gebühr</Label><Input value={f.konto} maxlength={20} disabled={!f.gebuehr.trim()} onInput={(x) => setF({ ...f, konto: x.target.value })} style={{ width: '100%' }} placeholder="leer = Standardkonto der Kontenfindung" /></div>
            </div>
            <CheckBox text="Mitglieder sehen, wer zugesagt hat" checked={f.sichtbar} onChange={(x) => setF({ ...f, sichtbar: x.target.checked })} />
          </>
        )}
        <CheckBox text="Auf der Vereinshomepage zeigen (öffentlich: Titel, Zeit, Ort, Beschreibung)" checked={f.homepage} onChange={(x) => setF({ ...f, homepage: x.target.checked })} />
        {e.id && <CheckBox text="Veranstaltung abgesagt" checked={f.abgesagt} onChange={(x) => setF({ ...f, abgesagt: x.target.checked })} />}
      </div>
    </Dialog>,
    document.body,
  );
}

/** Gruppenfilter aus einer Variante: neu „fGruppen“ (Liste); ältere Varianten haben eine einzelne Gruppe in „fGruppe“ */
function gruppenAusVariante(a: Record<string, unknown>, vorgabe: string[]): string[] {
  if (Array.isArray(a.fGruppen)) return a.fGruppen.map(String).filter(Boolean);
  if (typeof a.fGruppe === 'string') return a.fGruppe ? [a.fGruppe] : [];
  return vorgabe;
}
