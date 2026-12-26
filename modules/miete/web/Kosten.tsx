import { useEffect, useState } from 'react';
import { Button, Dialog, Icon, Link, MessageStrip, ObjectStatus, Tab, TabContainer } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AblageFlaeche, useAblageZiel, type AblageZiel } from '@core/ablage';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { BELEG_ACCEPT, belegWaehlen } from './belegDatei';
import { jahrAufMonat, jahrAufZeitraum, monate, monatZeitraum, type JahreswertModus } from './jahreswert';
import { AuswahlFeld, dat, DatumFeld, eur, heute, JahrAuswahl, M, summe, Tabelle, zahl, zahlText, ZahlFeld, type Einheit, type Kostenart } from './util';
import { FestHinweis } from './festgeschrieben';
import { BelegEingang } from './BelegEingang';
import { HausAuswahl, mitHaus, useEigen, useHaus } from './haus';
import { DIALOG_BREITE } from '@core/geraet';
import { MietePaperlessSuche } from './PaperlessSuche';
import { dateiLesen } from '@core/datei';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { eingangDatei, type EingangZeile } from './BelegEingang';
import { dauerText, rechnungVorlage, WiederkehrendeKosten, type Dauerkosten } from './Dauerkosten';

interface Kosten {
  id: number; kostenart_id: number; kostenart: string; umlagefaehig: boolean; datum: string; von: string | null; bis: string | null; betrag: number;
  lieferant: string | null; belegnr: string | null; einheit_id: number | null; paperless_id: number | null; notiz: string | null;
  /** wiederkehrende Kosten, deren berechneten Betrag der Beleg ersetzt */
  dauerkosten_id: number | null;
}
/** Kosten der Versorgungsverträge je Monat (berechnet: Verbrauch × Arbeitspreis + Grundpreis − Bonus) */
interface VertragsMonat {
  monat: string; von: string; bis: string; verbrauch: number | null; arbeit: number; grund: number; bonus: number; betrag: number; abschlag: number; geschaetzt: boolean;
  versorgung_id: number; anbieter: string; tarif: string | null; zaehler: string; kostenart_id: number | null; kostenart: string | null; umlagefaehig: boolean;
}
interface PlDok { id: number; titel: string; datum: string; korrespondent: string; dateiname: string }

const EDIT = 'miete.kosten:edit';
const oeffnen = (id: number) => window.open(`${M}/paperless/${id}/datei`, '_blank');

/** Laufende Kosten des Hauses mit Leistungszeitraum und Beleg in Paperless */
export const LaufendeKosten = mitHaus(KostenSeite);

function KostenSeite() {
  const eigen = useEigen();
  const { haus, teil } = useHaus();
  const can = useCan();
  const [params] = useSearchParams();
  const [jahr, setJahr] = useState(Number(params.get('jahr')) || new Date().getFullYear());
  const dauer = useLoad(() => api.get<Dauerkosten[]>(`${M}/dauerkosten?jahr=${jahr}`), [jahr]);
  const ds = dauer.data ?? [];
  const [dauerNeu, setDauerNeu] = useState(false);
  const liste = useLoad(() => api.get<Kosten[]>(`${M}/kosten?jahr=${jahr}`), [jahr]);
  const arten = useLoad(() => api.get<Kostenart[]>(`${M}/kostenarten`), []);
  const einheiten = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const pl = useLoad(() => api.get<{ eingerichtet: boolean; tag: string }>(`${M}/paperless/status`), []);
  const vers = useLoad(() => api.get<{ zeilen: VertragsMonat[]; ersetzt: Record<number, { rest: number; text: string }> }>(`${M}/kosten/versorgung?jahr=${jahr}`)
    .catch(() => ({ zeilen: [] as VertragsMonat[], ersetzt: {} as Record<number, { rest: number; text: string }> })), [jahr]);
  const navigate = useNavigate();
  const vz = vers.data?.zeilen ?? [];
  const ersetzt = vers.data?.ersetzt ?? {};
  /** was vom Beleg zählt: ganz, anteilig (Rest außerhalb des Vertrags) oder nichts (ersetzt) */
  const zaehlt = (x: Kosten) => ersetzt[x.id]?.rest ?? x.betrag;
  const [dialog, setDialog] = useState<Partial<Kosten> | null>(null);
  /** aus dem Belegeingang der Übersicht: Kostendialog mit den erkannten Werten, danach zurück */
  const [beleg, setBeleg] = useState<EingangZeile | null>(null);
  const eingangId = Number(params.get('eingang')) || null;
  useEffect(() => {
    if (!eingangId) return;
    api.get<EingangZeile>(`${M}/eingang/${eingangId}`).then((x) => {
      const e = x.erkannt;
      setBeleg(x);
      setDialog({ kostenart_id: e.kostenart_id ?? undefined, dauerkosten_id: e.dauerkosten_id, einheit_id: e.einheit_id, lieferant: e.lieferant, belegnr: e.belegnr, datum: e.datum ?? heute(), von: e.von, bis: e.bis, betrag: e.betrag ?? undefined });
    }).catch((e: Error) => toast(e.message, 5000));
  }, [eingangId]);
  const [reiter, setReiter] = useState(params.get('reiter') ?? 'belege');
  const [loeschen, setLoeschen] = useState<Kosten | null>(null);
  const [eingang, setEingang] = useState(false);
  const k = liste.data ?? [];
  /** berechneter Teil der wiederkehrenden Kosten im Jahr (Tage ohne Beleg) */
  const dauerSumme = (f: (x: Dauerkosten) => boolean) => ds.filter(f).reduce((s, x) => s + x.berechnet, 0);
  const neuLaden = () => { liste.reload(); dauer.reload(); };

  async function entfernen(reason: string) {
    const x = loeschen!;
    setLoeschen(null);
    try { await api.del(`${M}/kosten/${x.id}`, { reason }); toast('Kostenposition gelöscht'); neuLaden(); } catch (e) { toast((e as Error).message); }
  }

  const positionen = (
    <Section title="Kosten" count={k.length} flush>
      <Tabelle<Kosten> schluessel={(x) => x.id} zeilen={k} leer="Noch keine Kosten in diesem Jahr" onZeile={can(EDIT) ? (x) => setDialog(x) : undefined} spalten={[
        { titel: 'Datum', fest: true, wert: (x) => dat(x.datum), summe: () => 'Summe' },
        { titel: 'Kostenart', wert: (x) => <>{x.kostenart}{x.dauerkosten_id && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>Rechnung zu {ds.find((d) => d.id === x.dauerkosten_id)?.bezeichnung ?? 'wiederkehrenden Kosten'}</div>}{!x.umlagefaehig && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>nicht umlagefähig</div>}</> },
        { titel: 'Leistungszeitraum', fest: true, wert: (x) => (x.von ? `${dat(x.von)} – ${dat(x.bis)}` : '') },
        { titel: 'Lieferant', wert: (x) => x.lieferant ?? '' },
        { titel: 'Betrag', rechts: true, wert: (x) => (ersetzt[x.id]
          ? <><span style={{ textDecoration: ersetzt[x.id].rest ? undefined : 'line-through' }}>{eur(x.betrag)}</span>
            <div className="portal-muted" style={{ fontSize: '0.75rem', whiteSpace: 'normal' }}>{ersetzt[x.id].text}{ersetzt[x.id].rest ? ` – zählt ${eur(ersetzt[x.id].rest)}` : ''}</div></>
          : eur(x.betrag)), summe: summe((x) => zaehlt(x)) },
        { titel: 'Beleg', wert: (x) => (x.paperless_id
          ? <Link onClick={(e) => { e.stopPropagation(); oeffnen(x.paperless_id!); }}>Paperless {x.paperless_id}</Link>
          : <ObjectStatus state="Critical">fehlt</ObjectStatus>) },
        ...(can(EDIT) ? [{ titel: '', wert: (x: Kosten) => <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={(e) => { e.stopPropagation(); setLoeschen(x); }} /> }] : []),
      ]} />
    </Section>
  );
  const wiederkehrend = (
    <>
      {dauer.error && <MessageStrip design="Negative" hideCloseButton>{dauer.error}</MessageStrip>}
      {dauer.data && <WiederkehrendeKosten liste={ds} jahr={jahr} arten={(arten.data ?? []).filter((a) => a.aktiv || ds.some((d) => d.kostenart_id === a.id))} einheiten={einheiten.data ?? []} edit={can(EDIT)}
        neu={dauerNeu} onNeuZu={() => setDauerNeu(false)} startId={Number(params.get('id')) || null} onGeaendert={neuLaden} onBeleg={(d) => setDialog(rechnungVorlage(d, jahr))} />}
    </>
  );
  const vertragskosten = (
    <Section title="Versorgungsverträge (monatlich berechnet)" count={vz.length} flush einklappbar={!!teil}
      actions={<Button design="Transparent" icon="document-text" onClick={() => navigate('/miete/versorgung')}>Verträge</Button>}>
      <div className="portal-muted" style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}>
        Verbrauch aus den Ablesungen × Arbeitspreis + Grundpreis − Bonus (auf das erste Vertragsjahr verteilt). Monate ohne eingrenzende
        Ablesung sind mit dem Durchschnitt der letzten 12 Monate geschätzt. Mit Kostenart gehen diese Beträge in Übersicht und Abrechnung
        und ersetzen dort die Belege derselben Kostenart (oben durchgestrichen bzw. anteilig). Ändern unter „Verträge“.
      </div>
      <Tabelle<VertragsMonat> schluessel={(x) => `${x.versorgung_id}-${x.monat}`} zeilen={[...vz].sort((a, b) => b.monat.localeCompare(a.monat) || a.zaehler.localeCompare(b.zaehler))}
        onZeile={() => navigate('/miete/versorgung')} spalten={[
          { titel: 'Monat', fest: true, wert: (x) => `${x.monat.slice(5, 7)}/${x.monat.slice(0, 4)}`, summe: () => 'Summe' },
          { titel: 'Kostenart', wert: (x) => x.kostenart ?? <span className="portal-muted">nur Auswertung</span> },
          { titel: 'Vertrag', wert: (x) => <>{x.anbieter}{x.tarif ? ` · ${x.tarif}` : ''}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{x.zaehler}</div></> },
          { titel: 'Verbrauch', rechts: true, wert: (x) => (x.verbrauch == null ? '–' : `${Math.round(x.verbrauch).toLocaleString('de-DE')} kWh`) },
          { titel: 'Arbeit', rechts: true, wert: (x) => eur(x.arbeit) },
          { titel: 'Grundpreis', rechts: true, wert: (x) => eur(x.grund) },
          { titel: 'Bonus', rechts: true, wert: (x) => (x.bonus ? `−${eur(x.bonus)}` : '') },
          { titel: 'Betrag', rechts: true, wert: (x) => eur(x.betrag), summe: summe((x) => x.betrag) },
          { titel: 'Abschlag', rechts: true, wert: (x) => (x.abschlag ? eur(x.abschlag) : ''), summe: summe((x) => x.abschlag) },
          { titel: '', wert: (x) => (x.geschaetzt ? <ObjectStatus state="Information">geschätzt</ObjectStatus> : <ObjectStatus state="Positive">abgelesen</ObjectStatus>) },
        ]} />
    </Section>
  );

  return (
    <AppPage title="Laufende Kosten" subtitle={teil === 'wiederkehrend' ? `${ds.length} Einträge ${jahr}` : `${k.length} Positionen ${jahr}`}
      actions={<>
        <HausAuswahl />
        {can(EDIT) && teil !== 'wiederkehrend' && <Button icon="add" design="Emphasized" onClick={() => setDialog({ datum: heute() })}>Kosten erfassen</Button>}
        {can(EDIT) && teil !== 'kosten' && <Button icon="synchronize" onClick={() => { setReiter('wiederkehrend'); setDauerNeu(true); }}>Wiederkehrende Kosten anlegen</Button>}
        {can(EDIT) && teil !== 'wiederkehrend' && pl.data?.eingerichtet && <Button icon="inbox" onClick={() => setEingang(true)}>Aus Paperless übernehmen</Button>}
      </>}
      header={<Filters>
        <Filter label="Jahr"><JahrAuswahl jahr={jahr} onChange={setJahr} /></Filter>
        {eigen && <HeaderKpi label="Kosten gesamt" value={eur(k.reduce((s, x) => s + zaehlt(x), 0) + vz.reduce((s, x) => s + x.betrag, 0) + dauerSumme(() => true))} />}
        {!eigen && <HeaderKpi label="Umlagefähig" value={eur(k.filter((x) => x.umlagefaehig).reduce((s, x) => s + zaehlt(x), 0) + vz.filter((x) => x.umlagefaehig).reduce((s, x) => s + x.betrag, 0) + dauerSumme((x) => x.umlagefaehig))} />}
        {!eigen && <HeaderKpi label="Nicht umlagefähig" value={eur(k.filter((x) => !x.umlagefaehig).reduce((s, x) => s + zaehlt(x), 0) + vz.filter((x) => !x.umlagefaehig).reduce((s, x) => s + x.betrag, 0) + dauerSumme((x) => !x.umlagefaehig))} />}
        {ds.length > 0 && <HeaderKpi label="davon wiederkehrend" value={eur(dauerSumme(() => true))} />}
        {vz.length > 0 && <HeaderKpi label="davon Versorgungsverträge" value={eur(vz.reduce((s, x) => s + x.betrag, 0))} />}
        <HeaderKpi label="Ohne Beleg" value={String(k.filter((x) => !x.paperless_id).length)} state={k.some((x) => !x.paperless_id) ? 'Critical' : 'None'} />
      </Filters>}>
      {liste.error && <MessageStrip design="Negative" hideCloseButton>{liste.error}</MessageStrip>}
      {pl.data && !pl.data.eingerichtet && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Paperless ist für die Vermietung noch nicht eingerichtet: Administration → Schnittstellen → Paperless → „Paperless-ngx Vermietung“.
      </MessageStrip>}
      {/* eigenständig als Reiter: So rollt nur die Tabelle, nicht die Seite (zwei Tabellen untereinander ergaben wieder einen
          Seitenscroll, 20.12.2026). Im Haus wählt der Umschalter der Hausseite, dort rollt ohnehin nur der Inhalt. */}
      {teil ? <>{teil === 'wiederkehrend' ? wiederkehrend : <>{can(EDIT) && haus && <BelegEingang nurHaus={haus.id} onGebucht={neuLaden} />}{positionen}{vz.length > 0 && vertragskosten}</>}</>
        : <TabContainer onTabSelect={(e) => setReiter((e.detail.tab as HTMLElement).dataset.key ?? 'belege')}>
          <Tab text={`Kosten (${k.length})`} data-key="belege" selected={reiter !== 'wiederkehrend' && (reiter === 'belege' || !vz.length)}>{positionen}</Tab>
          <Tab text={`Wiederkehrend (${ds.length})`} data-key="wiederkehrend" selected={reiter === 'wiederkehrend'}>{wiederkehrend}</Tab>
          {vz.length > 0 && <Tab text={`Versorgungsverträge (${vz.length})`} data-key="versorgung" selected={reiter === 'versorgung'}>{vertragskosten}</Tab>}
        </TabContainer>}
      {dialog && dauer.data && arten.data && <KostenDialog k={dialog} beleg={beleg} dauer={ds} arten={(arten.data ?? []).filter((a) => a.aktiv || a.id === dialog.kostenart_id)} einheiten={einheiten.data ?? []}
        paperless={!!pl.data?.eingerichtet} onClose={(neu) => { setDialog(null); if (beleg) { navigate(-1); return; } if (neu) neuLaden(); }} />}
      {eingang && <EingangDialog onClose={() => setEingang(false)} onUebernehmen={(d) => { setEingang(false); setDialog({ datum: d.datum || heute(), lieferant: d.korrespondent || null, paperless_id: d.id, notiz: d.titel }); }} />}
      <ConfirmDialog open={!!loeschen} danger askReason title="Kostenposition löschen" confirmText="Löschen"
        text={loeschen ? `${loeschen.kostenart} vom ${dat(loeschen.datum)} über ${eur(loeschen.betrag)} löschen? Der Beleg in Paperless bleibt erhalten.` : ''}
        onConfirm={entfernen} onCancel={() => setLoeschen(null)} />
    </AppPage>
  );
}

function KostenDialog({ k, beleg, dauer, arten, einheiten, paperless, onClose }: { k: Partial<Kosten>; beleg: EingangZeile | null; dauer: Dauerkosten[]; arten: Kostenart[]; einheiten: Einheit[]; paperless: boolean; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({
    kostenart_id: k.kostenart_id ?? null as number | null, datum: k.datum ?? heute(), von: k.von ?? '', bis: k.bis ?? '', betrag: zahlText(k.betrag),
    lieferant: k.lieferant ?? '', belegnr: k.belegnr ?? '', einheit_id: k.einheit_id ?? null as number | null, paperless_id: k.paperless_id ?? null as number | null, notiz: k.notiz ?? '',
    dauerkosten_id: k.dauerkosten_id ?? null as number | null,
  });
  /** wiederkehrende Kosten derselben Kostenart: Rechnung dazu oder zusätzliche Kosten? */
  const passende = dauer.filter((d) => d.kostenart_id === f.kostenart_id || d.id === f.dauerkosten_id);
  const zugeordnet = passende.find((d) => d.id === f.dauerkosten_id);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suche, setSuche] = useState(false);
  const [datei, setDatei] = useState<File | null>(null);
  const art = arten.find((a) => a.id === f.kostenart_id);
  /** Beleg per Drag&Drop, Klick oder Strg+V: wird beim Sichern nach Paperless hochgeladen und verknüpft */
  const belegZiel: AblageZiel = {
    titel: k.id ? `Kostenbeleg (Position ${k.id})` : 'Kostenbeleg (neue Position)',
    annehmen: (files) => {
      const { datei: d, hinweis } = belegWaehlen(files);
      if (!d) return hinweis ?? 'Kein Beleg übernommen.';
      setDatei(d);
      return `„${d.name}“ wird beim Sichern in Paperless abgelegt.${hinweis ? ` ${hinweis}` : ''}`;
    },
  };
  useAblageZiel(paperless && !beleg ? belegZiel : null);
  // Hilfe: Betrag aus einem Jahreswert (wird nicht gespeichert)
  const [jw, setJw] = useState('');
  const [modus, setModus] = useState<JahreswertModus>('zeitraum');
  type Form = typeof f;
  /** Betrag (und beim Monat den Leistungszeitraum) aus dem Jahreswert neu rechnen */
  const rechne = (nf: Form, j = jw, m = modus, zeitraumSetzen = false): Form => {
    const wert = zahl(j);
    if (!wert) return nf;
    if (m === 'monat') {
      const z = zeitraumSetzen || !nf.von || !nf.bis ? monatZeitraum(nf.von || nf.datum || heute()) : { von: nf.von, bis: nf.bis };
      return { ...nf, ...z, betrag: zahlText(jahrAufMonat(wert)) };
    }
    const b = jahrAufZeitraum(wert, nf.von, nf.bis);
    return b === null ? nf : { ...nf, betrag: zahlText(b) };
  };
  const n = monate(f.von, f.bis);

  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const body = { ...f, betrag: zahl(f.betrag), von: f.von || null, bis: f.bis || null };
      if (beleg) {
        const r = await api.post<{ text: string }>(`${M}/kosten`, { ...body, eingang_id: beleg.id });
        toast(`Gebucht. ${r.text}`, 5000);
        onClose(true);
        return;
      }
      const id = k.id ?? (await api.post<{ id: number }>(`${M}/kosten`, body)).id;
      if (k.id) await api.put(`${M}/kosten/${k.id}`, body);
      if (datei) {
        const inhalt = await dateiLesen(datei);
        const r = await api.post<{ text: string; warnungen: string[] }>(`${M}/kosten/${id}/beleg`, { datei: datei.name, inhalt });
        toast([r.text, ...r.warnungen].join(' '), 5000);
      } else toast('Kosten gesichert');
      onClose(true);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  /** Jahresbetrag: Leistungszeitraum auf das Kalenderjahr des Belegs setzen */
  const ganzesJahr = () => { const j = (f.datum || heute()).slice(0, 4); setF(rechne({ ...f, von: `${j}-01-01`, bis: `${j}-12-31` })); };

  return (
    <Dialog open headerText={k.id ? 'Kosten ändern' : 'Kosten erfassen'} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<>
        <Button design="Emphasized" loading={busy} disabled={!f.kostenart_id || !f.datum || (!!beleg && !zahl(f.betrag)) || (!!f.dauerkosten_id && !(f.von && f.bis))} onClick={sichern}>Sichern</Button>
        <Button onClick={() => onClose(false)}>Abbrechen</Button>
      </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {beleg && <MessageStrip design={beleg.erkannt.hinweise.length ? 'Critical' : 'Information'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
        <Link href={eingangDatei(beleg.id)} target="_blank">Beleg ansehen</Link>{beleg.erkannt.hinweise.length ? ` – ${beleg.erkannt.hinweise.join(' · ')}` : ' – Werte aus dem Beleg übernommen'}
      </MessageStrip>}
      <FestHinweis von={f.von && f.bis ? f.von : f.datum} bis={f.von && f.bis ? f.bis : f.datum} />
      <FormGrid>
        <AuswahlFeld label="Kostenart" required value={f.kostenart_id} leer="" onChange={(v) => { const p = dauer.filter((d) => d.kostenart_id === v); setF({ ...f, kostenart_id: v, dauerkosten_id: !k.id && p.length === 1 ? p[0].id : null }); }}
          optionen={arten.map((a) => ({ key: a.id, text: `${a.bezeichnung}${a.umlagefaehig ? '' : ' (nicht umlagefähig)'}` }))} />
        <ZahlFeld label="Betrag" required value={f.betrag} onChange={(v) => setF({ ...f, betrag: v })} />
        <DatumFeld label="Beleg-/Zahlungsdatum" required value={f.datum} onChange={(v) => setF({ ...f, datum: v })} />
        <TextField label="Lieferant / Behörde" value={f.lieferant} onChange={(v) => setF({ ...f, lieferant: v })} />
        <DatumFeld label="Leistungszeitraum von" value={f.von} onChange={(v) => setF(rechne({ ...f, von: v }))} />
        <DatumFeld label="Leistungszeitraum bis" value={f.bis} onChange={(v) => setF(rechne({ ...f, bis: v }))} />
        {art?.schluessel === 'direkt' && <AuswahlFeld label="Wohnung" value={f.einheit_id} leer="(nach Wohnfläche)" onChange={(v) => setF({ ...f, einheit_id: v })}
          optionen={einheiten.map((e) => ({ key: e.id, text: `${e.kuerzel} – ${e.bezeichnung}` }))} />}
        {passende.length > 0 && <AuswahlFeld label="Gehört zu wiederkehrenden Kosten" value={f.dauerkosten_id} leer="nein, zusätzliche Kosten" onChange={(v) => setF({ ...f, dauerkosten_id: v })}
          optionen={passende.map((d) => ({ key: d.id, text: dauerText(d) }))} />}
        <TextField label="Belegnummer" value={f.belegnr} onChange={(v) => setF({ ...f, belegnr: v })} />
        <TextField label="Notiz" wide value={f.notiz} onChange={(v) => setF({ ...f, notiz: v })} />
      </FormGrid>
      {zugeordnet && <MessageStrip design={f.von && f.bis ? 'Information' : 'Critical'} hideCloseButton style={{ marginTop: '0.5rem' }}>
        {f.von && f.bis ? `Der Beleg ersetzt den berechneten Betrag vom ${dat(f.von)} bis ${dat(f.bis)}. Trage den Gesamtbetrag dieses Zeitraums ein, nicht nur eine Nachzahlung.` : 'Bitte den Leistungszeitraum angeben, damit der Beleg den berechneten Betrag ersetzen kann.'}
      </MessageStrip>}
      <div style={{ marginTop: '0.5rem' }}><Button design="Transparent" icon="calendar" onClick={ganzesJahr}>Ganzes Kalenderjahr</Button>
        <span className="portal-muted" style={{ fontSize: '0.8rem' }}> Mit Leistungszeitraum wird der Betrag tageweise auf die Monate verteilt (z. B. Jahresbescheid Grundsteuer).</span></div>

      <h4 style={{ margin: '1rem 0 0.5rem' }}>Betrag aus Jahreswert</h4>
      <FormGrid>
        <ZahlFeld label="Jahreswert" value={jw} onChange={(v) => { setJw(v); setF(rechne(f, v)); }} />
        <AuswahlFeld<JahreswertModus> label="Umrechnen auf" value={modus} onChange={(v) => { const m = v ?? 'zeitraum'; setModus(m); setF(rechne(f, jw, m, true)); }}
          optionen={[{ key: 'zeitraum', text: 'Leistungszeitraum (je Monat 1/12)' }, { key: 'monat', text: 'einen Monat (1/12, Zeitraum = Monat)' }]} />
      </FormGrid>
      {zahl(jw) > 0 && <p className="portal-muted" style={{ fontSize: '0.8rem', margin: '0.25rem 0 0' }}>
        {modus === 'monat' ? `${zahlText(zahl(jw))} € ÷ 12 = ${zahlText(jahrAufMonat(zahl(jw)))} € für den Monat ${f.von ? dat(f.von).slice(3) : ''}.`
          : n === null ? 'Leistungszeitraum von–bis angeben, dann wird der Betrag errechnet.'
          : `${zahlText(zahl(jw))} € ÷ 12 × ${zahlText(Math.round(n * 100) / 100)} Monate = ${zahlText(jahrAufZeitraum(zahl(jw), f.von, f.bis))} € (angebrochene Monate tageweise).`}
        {' '}Der Jahreswert selbst wird nicht gespeichert – gesichert wird der Betrag.</p>}

      {!beleg && <h4 style={{ margin: '1rem 0 0.5rem' }}>Beleg in Paperless</h4>}
      {!paperless && !beleg && <MessageStrip design="Information" hideCloseButton>Paperless ist für die Vermietung noch nicht eingerichtet.</MessageStrip>}
      {paperless && !beleg && <FormGrid>
        <FieldBox label="Verknüpftes Dokument">
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {f.paperless_id ? <Link onClick={() => oeffnen(f.paperless_id!)}>Dokument {f.paperless_id}</Link> : <span className="portal-muted">keins</span>}
            <Button icon="search" onClick={() => setSuche(true)}>Suchen</Button>
            {f.paperless_id && <Button design="Transparent" icon="decline" tooltip="Verknüpfung lösen" onClick={() => setF({ ...f, paperless_id: null })} />}
          </div>
        </FieldBox>
        <FieldBox label="Neuer Beleg (wird beim Sichern hochgeladen)">
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {datei ? <><Icon name={datei.type.startsWith('image/') ? 'picture' : 'pdf-attachment'} /><span>{datei.name}</span>
              <Button design="Transparent" icon="decline" tooltip="Datei entfernen" onClick={() => setDatei(null)} /></>
              : <span className="portal-muted">keine Datei</span>}
          </div>
        </FieldBox>
      </FormGrid>}
      {paperless && !beleg && <div style={{ marginTop: '0.5rem' }}>
        <AblageFlaeche ziel={belegZiel} accept={BELEG_ACCEPT} multiple={false} groesse="Dot" deaktiviert={busy}
                       titel={datei ? 'Andere Datei hier ablegen' : 'Beleg hier ablegen'}
                       text={`PDF oder Bild hierher ziehen, klicken zum Auswählen oder Screenshot mit Strg+V einfügen – Ablage beim Sichern in Paperless${f.paperless_id ? ' (ersetzt die Verknüpfung)' : ''}.`} />
      </div>}
      {k.id && <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="MIETKOSTEN" objectKey={String(k.id)} /></div>}
      {suche && <SucheDialog onClose={() => setSuche(false)} onWahl={(d) => { setSuche(false); setF({ ...f, paperless_id: d.id, lieferant: f.lieferant || d.korrespondent, datum: k.id ? f.datum : (d.datum || f.datum) }); }} />}
    </Dialog>
  );
}

function DokListe({ docs, onWahl, knopf }: { docs: PlDok[]; onWahl: (d: PlDok) => void; knopf: string }) {
  return (
    <Tabelle<PlDok> schluessel={(d) => d.id} zeilen={docs} leer="Keine Dokumente gefunden" spalten={[
      { titel: 'Nr.', wert: (d) => <Link onClick={() => oeffnen(d.id)}>{d.id}</Link> },
      { titel: 'Datum', wert: (d) => dat(d.datum) },
      { titel: 'Titel', wert: (d) => d.titel },
      { titel: 'Korrespondent', wert: (d) => d.korrespondent },
      { titel: '', wert: (d) => <Button design="Transparent" onClick={() => onWahl(d)}>{knopf}</Button> },
    ]} />
  );
}

/** Dokument im Paperless der Vermietung suchen – dieselbe Livesuche wie überall (Volltext oder Nummer) */
function SucheDialog({ onClose, onWahl }: { onClose: () => void; onWahl: (d: PlDok) => void }) {
  return (
    <Dialog open headerText="Dokument in Paperless suchen" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
      footer={<FussLeiste endContent={<Button onClick={onClose}>Abbrechen</Button>} />}>
      <MietePaperlessSuche autoFocus leerZeigen waehlen={(t) => onWahl({ id: t.id, titel: t.titel, datum: t.datum ?? '', korrespondent: t.korrespondent, dateiname: '' })} />
    </Dialog>
  );
}

/** Belege mit dem Schlagwort des Hauses, die noch keiner Kostenposition zugeordnet sind */
function EingangDialog({ onClose, onUebernehmen }: { onClose: () => void; onUebernehmen: (d: PlDok) => void }) {
  const d = useLoad(() => api.get<{ tag: string; dokumente: PlDok[]; hinweis?: string }>(`${M}/paperless/eingang`), []);
  return (
    <Dialog open headerText="Neue Belege aus Paperless" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
      footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {d.error && <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>}
      {d.data && <p className="portal-muted" style={{ marginTop: 0 }}>
        {d.data.tag ? `Dokumente mit dem Schlagwort „${d.data.tag}“, die noch nicht zugeordnet sind. Das Schlagwort steht in den Einstellungen des Hauses (Zahnrad).` : 'In den Einstellungen des Hauses (Zahnrad) ist kein Paperless-Schlagwort eingetragen.'}
      </p>}
      {d.data?.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.data.hinweis}</MessageStrip>}
      <DokListe docs={d.data?.dokumente ?? []} onWahl={onUebernehmen} knopf="Übernehmen" />
    </Dialog>
  );
}
