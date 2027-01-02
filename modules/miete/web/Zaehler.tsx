import { useState, type ReactNode } from 'react';
import { Button, Dialog, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { CheckField, FormGrid, TextField } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { dateiAnsehen } from '@core/dateiAnsicht';
import { toast } from '@core/toast';
import { AuswahlFeld, dat, heute, JahrAuswahl, M, Tabelle, zahl, ZahlFeld, type Ablesung, type Einheit, type Zaehler } from './util';
import { HausAuswahl, mitHaus, useEigen, useHaus } from './haus';
import { ZaehlerFotos } from './ZaehlerFotos';
import { ZaehlerImportDialog } from './ZaehlerImport';
import { ShellyEinrichten, ShellyVerlauf, ShellyZeile, type ShellyKurz } from './Shelly';
import { TrendDiagramm, trendZeigen, type Trend } from '@core/components/zaehler/TrendDiagramm';
import { DIALOG_BREITE } from '@core/geraet';
import { AusgeblendeteSchalter, ZaehlerAktionen, ZaehlerLoeschen } from './ZaehlerAktionen';
import { Navigate, useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { NummerFeld, QrDialog, StandErfassenDialog } from '@core/components/zaehler/StandErfassung';
import { faelligkeit } from '@core/components/zaehler/format';
import { ADRESSEN, ARTEN as STAND_ARTEN, ERFASSEN_PFAD, QR_URL, erfassZaehler } from './ZaehlerErfassen';

/** laufender Versorgungsvertrag je Zähler (Kurzform aus /versorgung) */
interface VertragKurz { id: number; zaehler_id: number; status: string; anbieter: string; tarif: string | null; beginn: string; ende: string | null; fristen: { ampel: 'gruen' | 'gelb' | 'rot' | null; kuendigenBis: string | null; naechstesEnde: string | null } }

/** Trend je Zähler eines Jahres (GET /zaehler/trends) */
interface Trends { jahr: number; zaehler: { id: number; masseinheit: string; trend: Trend | null }[] }

const EDIT = 'miete.zaehler:edit';
/** nur Zählerstände erfassen (Hausmeister) – Pfleger haben es immer mit */
const ABLESEN = 'miete.ablesung:edit';
const ARTEN = [{ key: 'strom', text: 'Strom' }, { key: 'waerme', text: 'Wärme' }, { key: 'wasser', text: 'Wasser' }, { key: 'gas', text: 'Gas' }, { key: 'sonstig', text: 'Sonstiges' }];
/** Würde der Zähler hinter „hauptId“ einen Kreis bilden (hinter sich selbst oder einem eigenen Unterzähler)? Wie zaehlerKreis im Server. */
function zaehlerKreis(alle: Pick<Zaehler, 'id' | 'haupt_id'>[], id: number, hauptId: number | null): boolean {
  let p = hauptId;
  const gesehen = new Set<number>();
  while (p !== null && p !== undefined) {
    if (p === id || gesehen.has(p)) return true;
    gesehen.add(p);
    p = alle.find((z) => z.id === p)?.haupt_id ?? null;
  }
  return false;
}
const stand = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });

/**
 * Zähler und Ablesungen. Hauptzähler (ohne Wohnung) = Zähler des Versorgers, z. B. Heizstrom oder Hausstrom;
 * Unterzähler (mit Wohnung und Hauptzähler) messen den Verbrauch einer Partei. Gemeinschaftszähler (ohne Wohnung,
 * hinter einem Haupt- oder Unterzähler) messen gemeinsamen Verbrauch wie Waschküche, Keller oder Heizungsstrom; liegen sie
 * hinter dem Zähler einer Partei, wird ihr Verbrauch dort abgezogen. Gemeinsamer Verbrauch wird je Kostenart nach Fläche,
 * Personen oder zu gleichen Teilen geteilt.
 */
const ZaehlerMitHaus = mitHaus(ZaehlerInhalt);
/** Wer nur Zählerstände erfassen darf (Hausmeister), landet über dieselbe Kachel direkt auf der Handy-Erfassung */
export function ZaehlerSeite() {
  const can = useCan();
  if (!can('miete.zaehler:display')) return <Navigate to="/miete/zaehler/erfassen" replace />;
  return <ZaehlerMitHaus />;
}

function ZaehlerInhalt() {
  const can = useCan();
  // selbst bewohnt: kein Abrechnungszeitraum, kein Mieterwechsel – Hinweis entfällt
  const eigen = useEigen();
  const zs = useLoad(() => api.get<Zaehler[]>(`${M}/zaehler`), []);
  const einheiten = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const navigate = useNavigate();
  const versorgung = useLoad(() => (can('miete.versorgung:display')
    ? api.get<{ heute: string; vertraege: VertragKurz[] }>(`${M}/versorgung`).catch(() => null) : Promise.resolve(null)), []);
  // ohne Zugriff auf das ganze Haus (Mieter) kommt keine Liste – dann entfällt die Zeile
  const shellys = useLoad(() => api.get<ShellyKurz[]>(`${M}/zaehler/shelly`).catch(() => null), []);
  const [jahr, setJahr] = useState(() => +heute().slice(0, 4));
  // Verbrauchsdiagramm je Zähler; rechnet mit den Ablesungen, deshalb nach jeder Änderung neu laden
  const trends = useLoad(() => (zs.data ? api.get<Trends>(`${M}/zaehler/trends?jahr=${jahr}`) : Promise.resolve(null)), [jahr, zs.data]);
  const [shelly, setShelly] = useState<{ z: Zaehler; ansicht: 'verlauf' | 'einrichten' } | null>(null);
  const vertragFuer = (id: number) => {
    const h = versorgung.data?.heute ?? heute();
    return versorgung.data?.vertraege.find((v) => v.zaehler_id === id && v.status !== 'angebot' && v.beginn <= h && (!v.ende || v.ende >= h)) ?? null;
  };
  const [dialog, setDialog] = useState<Partial<Zaehler> | null>(null);
  /** Erfassen (neu) oder Ändern einer Ablesung – gemeinsamer Dialog wie TCO Zählerstände */
  const [ablesen, setAblesen] = useState<{ z: Zaehler; a?: Ablesung } | null>(null);
  const [loeschenA, setLoeschenA] = useState<{ z: Zaehler; a: Ablesung } | null>(null);
  const [qr, setQr] = useState<Zaehler | null>(null);
  const { haus } = useHaus();
  const [importieren, setImportieren] = useState(false);
  const [mitAusgeblendeten, setMitAusgeblendeten] = useState(false);
  const alle = zs.data ?? [];
  const haupt = alle.filter((z) => !z.haupt_id);
  const nAus = alle.filter((z) => !z.aktiv).length;
  const vertraegeVon = (id: number) => (versorgung.data?.vertraege ?? []).filter((v) => v.zaehler_id === id).length;
  const einheit = (id: number | null) => einheiten.data?.find((e) => e.id === id)?.kuerzel ?? '';

  /** Zähler mit allen dahinter liegenden Zählern, eingerückt nach Tiefe */
  const baum = (z: Zaehler, tiefe: number, gesehen = new Set<number>()): ReactNode[] => {
    if (gesehen.has(z.id)) return [];
    gesehen.add(z.id);
    // ausgeblendet: Karte entfällt, die Zähler dahinter rücken eine Ebene auf
    const zeigen = z.aktiv || mitAusgeblendeten;
    return [zeigen && karte(z, tiefe), ...alle.filter((u) => u.haupt_id === z.id).flatMap((u) => baum(u, zeigen ? tiefe + 1 : tiefe, gesehen))];
  };

  async function entfernen(a: Ablesung, reason: string) {
    try { await api.del(`${M}/ablesungen/${a.id}`, { reason }); toast('Ablesung gelöscht'); zs.reload(); } catch (e) { toast((e as Error).message); }
    setLoeschenA(null);
  }

  const karte = (z: Zaehler, tiefe: number) => {
    const letzte = z.ablesungen[z.ablesungen.length - 1];
    return (
      <Section key={z.id} title={`${tiefe ? `${'\u00a0\u00a0'.repeat(tiefe - 1)}↳ ` : ''}${z.bezeichnung}`} count={z.ablesungen.length}
        status={<>{z.einheit_id ? <ObjectStatus state="Information">{einheit(z.einheit_id)}</ObjectStatus> : z.haupt_id ? <ObjectStatus state="Indication05">Gemeinschaft</ObjectStatus> : <ObjectStatus>Hauptzähler</ObjectStatus>}
          {!z.aktiv && <ObjectStatus state="Critical">ausgeblendet</ObjectStatus>}
          {z.aktiv && z.intervall_tage && (() => { const f = faelligkeit({ faelligAm: z.faelligAm ?? null, ueberfaellig: !!z.ueberfaellig, letzteAblesung: letzte }); return <ObjectStatus state={f.state} showDefaultIcon={f.state !== 'None'}>{f.text}</ObjectStatus>; })()}</>}
        actions={(can(EDIT) || can(ABLESEN)) && <>
          <Button icon="add" onClick={() => setAblesen({ z })}>Ablesung</Button>
          <Button design="Transparent" icon="qr-code" tooltip="QR-Code für den Zähler – öffnet am Handy die Erfassung" onClick={() => setQr(z)} />
          {can(EDIT) && z.art === 'strom' && z.aktiv && shellys.data && !shellys.data.some((s) => s.zaehler_id === z.id)
            && <Button design="Transparent" icon="connected" tooltip="Shelly-Stromzähler einrichten – liest den Verbrauch alle 15 Minuten" onClick={() => setShelly({ z, ansicht: 'einrichten' })} />}
          {can(EDIT) && <><Button design="Transparent" icon="edit" tooltip="Zähler ändern" onClick={() => setDialog(z)} />
          <ZaehlerAktionen nurSymbol z={z} ablesungen={z.ablesungen.length} vertraege={vertraegeVon(z.id)}
            unter={alle.filter((u) => u.haupt_id === z.id).map((u) => u.bezeichnung)} onGeaendert={() => { zs.reload(); versorgung.reload(); }} /></>}
        </>} flush>
        <div className="portal-muted" style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}>
          {[z.nummer && `Nr. ${z.nummer}`, ARTEN.find((a) => a.key === z.art)?.text, letzte && `zuletzt ${stand(letzte.stand)} ${z.masseinheit} am ${dat(letzte.datum)}`].filter(Boolean).join(' · ')}
        </div>
        {versorgung.data && (() => {
          const v = vertragFuer(z.id);
          return (
            <div style={{ padding: '0 0.75rem 0.25rem', fontSize: '0.85rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {v ? <>
                <span>Vertrag: <b>{v.anbieter}</b>{v.tarif ? ` · ${v.tarif}` : ''} · seit {dat(v.beginn)}{v.ende ? ` · endet ${dat(v.ende)}` : v.fristen.kuendigenBis ? ` · kündbar bis ${dat(v.fristen.kuendigenBis)}` : ''}</span>
                {v.fristen.ampel && v.fristen.ampel !== 'gruen' && <ObjectStatus state={v.fristen.ampel === 'rot' ? 'Negative' : 'Critical'} showDefaultIcon>{v.fristen.ampel === 'rot' ? 'Handeln' : 'Frist naht'}</ObjectStatus>}
              </> : <span className="portal-muted">kein Versorgungsvertrag</span>}
              <Button design="Transparent" icon="document-text" onClick={() => navigate('/miete/versorgung')}>Verträge</Button>
            </div>
          );
        })()}
        {shellys.data?.filter((s) => s.zaehler_id === z.id).map((s) => <ShellyZeile key={s.zaehler_id} s={s} onVerlauf={() => setShelly({ z, ansicht: 'verlauf' })} />)}
        {trends.data && <Verbrauchsdiagramm key={trends.data.jahr} jahr={trends.data.jahr} ablesungen={z.ablesungen.length} einspeisung={/einspeis/i.test(z.bezeichnung)} werte={trends.data.zaehler.find((t) => t.id === z.id) ?? null} />}
        <AblesungenJeJahr z={z} onAendern={can(EDIT) ? (a) => setAblesen({ z, a }) : null} onLoeschen={can(EDIT) ? (a) => setLoeschenA({ z, a }) : null} />
      </Section>
    );
  };

  return (
    <AppPage title="Zähler" subtitle={`${alle.length} Zähler`}
      actions={<><HausAuswahl />{alle.length > 0 && <JahrAuswahl jahr={jahr} onChange={setJahr} />}<AusgeblendeteSchalter anzahl={nAus} an={mitAusgeblendeten} onChange={setMitAusgeblendeten} />{can(EDIT) && <Button icon="add" design="Emphasized" onClick={() => setDialog({ art: 'strom', masseinheit: 'kWh', aktiv: true })}>Zähler anlegen</Button>}
        {(can(EDIT) || can(ABLESEN)) && <Button icon="iphone" tooltip="Rundgang am Handy: Zähler für Zähler erfassen, mit Foto" onClick={() => navigate(ERFASSEN_PFAD(alle.find((z) => z.aktiv)?.id ?? 0, haus?.id).replace(/&?zaehler=0$/, ''))}>Am Handy erfassen</Button>}
        {can(EDIT) && <Button icon="upload" onClick={() => setImportieren(true)}>Zählerstände importieren</Button>}</>}>
      {zs.error && <MessageStrip design="Negative" hideCloseButton>{zs.error}</MessageStrip>}
      {trends.error && <MessageStrip design="Negative" hideCloseButton>Verbrauchsdiagramme nicht geladen: {trends.error}</MessageStrip>}
      <ZaehlerFotos onGesichert={zs.reload} />
      {!alle.length && <Empty>Noch keine Zähler. Beispiel: Hauptzähler „Heizstrom“ (Wärmepumpe) und je Wohnung ein Unterzähler.</Empty>}
      {haupt.flatMap((h) => baum(h, 0))}
      {!eigen && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Zu Beginn und Ende jedes Abrechnungszeitraums (in der Regel zum Jahreswechsel am 31.12.) und bei jedem Mieterwechsel alle Zähler ablesen. Fehlen Stände, werden Zwischenstände linear geschätzt; ohne eingrenzende Ablesungen verteilt die Abrechnung nach Wohnfläche.
      </MessageStrip>}
      {dialog && <ZaehlerDialog z={dialog} alle={alle} einheiten={einheiten.data ?? []}
        vertraege={dialog.id ? vertraegeVon(dialog.id) : 0} onClose={(neu) => { setDialog(null); if (neu) zs.reload(); }} />}
      {shelly?.ansicht === 'verlauf' && <ShellyVerlauf z={shelly.z} pflegen={can(EDIT)} onEinrichten={() => setShelly({ ...shelly, ansicht: 'einrichten' })}
        onClose={(neu) => { setShelly(null); if (neu) shellys.reload(); }} />}
      {shelly?.ansicht === 'einrichten' && <ShellyEinrichten z={shelly.z} onClose={(neu) => { setShelly(null); if (neu) shellys.reload(); }} />}
      {importieren && <ZaehlerImportDialog onClose={(neu) => { setImportieren(false); if (neu) { zs.reload(); versorgung.reload(); } }} />}
      {ablesen && <StandErfassenDialog zaehler={alle.map((z) => erfassZaehler(z, einheiten.data ?? []))} adressen={ADRESSEN} arten={STAND_ARTEN}
        zaehlerId={ablesen.z.id} bearbeiten={ablesen.a ? { ...ablesen.a, zaehler_id: ablesen.z.id, art: ablesen.a.art ?? 'ABLESUNG', hatFoto: !!ablesen.a.hatFoto } : undefined}
        onClose={() => setAblesen(null)} onGespeichert={() => { setAblesen(null); zs.reload(); }} />}
      <ConfirmDialog open={!!loeschenA} danger askReason title="Ablesung löschen" confirmText="Löschen"
        text={loeschenA ? `Ablesung vom ${dat(loeschenA.a.datum)} (${stand(loeschenA.a.stand)} ${loeschenA.z.masseinheit}) von „${loeschenA.z.bezeichnung}“ löschen? Offene Abrechnungen rechnen danach ohne diesen Stand.` : ''}
        onConfirm={(reason) => loeschenA && entfernen(loeschenA.a, reason)} onCancel={() => setLoeschenA(null)} />
      {qr && <QrDialog qrUrl={QR_URL(qr.id)} pfad={ERFASSEN_PFAD(qr.id, haus?.id)} titel={qr.bezeichnung} untertitel={[qr.nummer && `Nr. ${qr.nummer}`, haus?.bezeichnung].filter(Boolean).join(' · ')} onClose={() => setQr(null)} />}
    </AppPage>
  );
}

function ZaehlerDialog({ z, alle, einheiten, vertraege, onClose }: { z: Partial<Zaehler>; alle: Zaehler[]; einheiten: Einheit[]; vertraege: number; onClose: (neu: boolean) => void }) {
  const [loeschen, setLoeschen] = useState(false);
  const unter = z.id ? alle.filter((x) => x.haupt_id === z.id) : [];
  const [f, setF] = useState({ bezeichnung: z.bezeichnung ?? '', nummer: z.nummer ?? '', art: z.art ?? 'strom', masseinheit: z.masseinheit ?? 'kWh',
    einheit_id: z.einheit_id ?? null as number | null, haupt_id: z.haupt_id ?? null as number | null, aktiv: z.aktiv ?? true,
    brennwert: z.brennwert != null ? String(z.brennwert).replace('.', ',') : '', zustandszahl: z.zustandszahl != null ? String(z.zustandszahl).replace('.', ',') : '',
    intervall_tage: z.intervall_tage ? String(z.intervall_tage) : '' });
  const gas = f.art === 'gas' || /m³|m3/i.test(f.masseinheit);
  const faktor = gas && f.brennwert && f.zustandszahl ? zahl(f.brennwert) * zahl(f.zustandszahl) : null;
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    try {
      const b = { ...f, brennwert: gas && f.brennwert ? zahl(f.brennwert) : null, zustandszahl: gas && f.zustandszahl ? zahl(f.zustandszahl) : null, intervall_tage: f.intervall_tage.trim() ? Number(f.intervall_tage) : null };
      if (z.id) await api.put(`${M}/zaehler/${z.id}`, b); else await api.post(`${M}/zaehler`, b);
      toast('Zähler gesichert'); onClose(true);
    } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText={z.id ? 'Zähler ändern' : 'Zähler anlegen'} style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(false)}
      footer={<FussLeiste startContent={z.id ? <Button design="Transparent" icon="delete" disabled={unter.length > 0}
        tooltip={unter.length ? `Zuerst die Zähler dahinter löschen oder umhängen: ${unter.map((u) => u.bezeichnung).join(', ')}` : undefined} onClick={() => setLoeschen(true)}>Löschen</Button> : undefined}
        endContent={<><Button design="Emphasized" disabled={!f.bezeichnung.trim()} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung" required value={f.bezeichnung} onChange={(v) => setF({ ...f, bezeichnung: v })} placeholder="z. B. Heizstrom Wärmepumpe" />
        <NummerFeld label="Zählernummer" value={f.nummer} onChange={(v) => setF({ ...f, nummer: v })} erkennen={ADRESSEN.erkennen} />
        <AuswahlFeld label="Art" value={f.art} optionen={ARTEN} onChange={(v) => setF({ ...f, art: v ?? 'strom' })} />
        <TextField label="Maßeinheit" value={f.masseinheit} onChange={(v) => setF({ ...f, masseinheit: v })} />
        <AuswahlFeld label="Wohnung (Unterzähler)" value={f.einheit_id} leer="(keine – Haupt- oder Gemeinschaftszähler)" onChange={(v) => setF({ ...f, einheit_id: v })}
          optionen={einheiten.map((e) => ({ key: e.id, text: `${e.kuerzel} – ${e.bezeichnung}` }))} />
        <AuswahlFeld label="Liegt hinter Zähler" value={f.haupt_id} leer="(keinem – Hauptzähler)" onChange={(v) => setF({ ...f, haupt_id: v })}
          optionen={alle.filter((x) => !z.id || !zaehlerKreis(alle, z.id, x.id)).map((x) => ({ key: x.id, text: x.haupt_id ? `↳ ${x.bezeichnung}` : x.bezeichnung }))} />
        <TextField label="Ableseintervall (Tage)" type="Number" value={f.intervall_tage} onChange={(v) => setF({ ...f, intervall_tage: v })} placeholder="z. B. 30 oder 365, leer = keine Fälligkeit" />
        <CheckField label="Eingeblendet" checked={f.aktiv} onChange={(v) => setF({ ...f, aktiv: v })} />
        {gas && <ZahlFeld label="Brennwert" einheit="kWh/m³" value={f.brennwert} onChange={(v) => setF({ ...f, brennwert: v })} />}
        {gas && <ZahlFeld label="Zustandszahl" einheit="" value={f.zustandszahl} onChange={(v) => setF({ ...f, zustandszahl: v })} />}
      </FormGrid>
      {gas && <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Gaspreise gelten je kWh, der Zähler zählt m³. Brennwert und Zustandszahl stehen auf der Gasrechnung (typisch etwa 11,2 und 0,95).
        {faktor ? ` Umrechnung: 1 m³ = ${stand(Math.round(faktor * 1000) / 1000)} kWh – damit rechnen Versorgungsvertrag, Hochrechnung und Tarifvergleich.` : ' Ohne beide Werte rechnen die Verträge mit dem Zählerstand.'}
      </MessageStrip>}
      {f.haupt_id && !f.einheit_id && <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Gemeinschaftszähler: Sein Verbrauch wird vom Zähler, hinter dem er liegt, abgezogen und als gemeinsamer Verbrauch geteilt –
        nach Fläche, Personen oder zu gleichen Teilen, wie bei der Kostenart eingestellt.
      </MessageStrip>}
      {z.id && <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="ZAEHLER" objectKey={String(z.id)} /></div>}
      {z.id && <ZaehlerLoeschen z={{ id: z.id, bezeichnung: z.bezeichnung ?? '' }} ablesungen={z.ablesungen?.length ?? 0} vertraege={vertraege} open={loeschen}
        onGeloescht={() => onClose(true)} onCancel={() => setLoeschen(false)} onFehler={setFehler} />}
    </Dialog>
  );
}

/** Diagramm auf der Zählerkarte: errechnete Kurve, Balken aus Ablesungen, um die Abweichung aktualisierte Kurve – oder was dafür fehlt */
function Verbrauchsdiagramm({ jahr, ablesungen, einspeisung, werte }: { jahr: number; ablesungen: number; /** mehr ist hier besser – keine Ampel */ einspeisung: boolean; werte: { masseinheit: string; trend: Trend | null } | null }) {
  const t = werte?.trend ?? null;
  return (
    <div style={{ padding: '0 0.75rem 0.75rem' }}>
      {t && trendZeigen(t) ? <TrendDiagramm trend={t} einheit={werte!.masseinheit} mitSchaetzung ampel={!einspeisung} />
        : <p className="portal-muted" style={{ fontSize: '0.85rem', margin: '0.5rem 0' }}>
          {ablesungen < 2
            ? `Verbrauchsdiagramm: Es ${ablesungen ? 'fehlt noch eine zweite Ablesung' : 'fehlen noch zwei Ablesungen'}. Die errechnete Kurve kommt dazu, sobald Stände über einige Monate des Vorjahres oder ein geplanter Jahresverbrauch im Versorgungsvertrag vorliegen.`
            : `Verbrauchsdiagramm: Für ${jahr} gibt es keine Ablesungen und keine Werte des Vorjahres.`}
        </p>}
    </div>
  );
}

/**
 * Ablesungen eines Zählers je Jahr getrennt und zusammenklappbar (20.12.2026), neuestes Jahr oben, alle zunächst zu (26.12.2026).
 * Der Verbrauch je Zeile zählt seit der Vorablesung – auch über den Jahreswechsel; die Jahressumme ist die Summe dieser Zeilen.
 * Ø je Tag (02.01.2027, Torsten) = dieser Verbrauch durch die Tage seit der Vorablesung; leer bei der ersten Ablesung und am selben Tag.
 */
function AblesungenJeJahr({ z, onAendern, onLoeschen }: { z: Zaehler; onAendern: ((a: Ablesung) => void) | null; onLoeschen: ((a: Ablesung) => void) | null }) {
  const zeilen = [...z.ablesungen].reverse().map((a, i, l) => ({ ...a, verbrauch: l[i + 1] ? a.stand - l[i + 1].stand : null,
    tage: l[i + 1] ? Math.round((Date.parse(a.datum) - Date.parse(l[i + 1].datum)) / 86_400_000) : 0 }));
  if (!zeilen.length) return <Empty>Noch keine Ablesung</Empty>;
  const faktor = z.brennwert && z.zustandszahl ? z.brennwert * z.zustandszahl : null;
  const jahre = [...new Set(zeilen.map((a) => a.datum.slice(0, 4)))];
  return (
    <div style={{ padding: '0 0.75rem 0.5rem' }}>
      {jahre.map((j) => {
        const imJahr = zeilen.filter((a) => a.datum.startsWith(j));
        const summe = imJahr.reduce((s, a) => s + (a.verbrauch ?? 0), 0);
        // Zeitraum ab der Vorablesung (meist im Vorjahr), damit Verbrauch und Zeitraum zusammenpassen
        const vor = zeilen[zeilen.indexOf(imJahr[imJahr.length - 1]) + 1] ?? imJahr[imJahr.length - 1];
        return (
          <Section key={j} plain einklappbar title={j} count={imJahr.length}
            status={<span className="portal-muted" style={{ fontSize: '0.85rem' }}>Verbrauch {stand(summe)} {z.masseinheit}{faktor ? ` ≈ ${stand(Math.round(summe * faktor))} kWh` : ''} · {dat(vor.datum)} – {dat(imJahr[0].datum)}</span>}>
            <Tabelle<Ablesung & { verbrauch: number | null; tage: number }> schluessel={(a) => a.id} zeilen={imJahr} spalten={[
              { titel: 'Datum', wert: (a) => dat(a.datum) },
              { titel: `Stand (${z.masseinheit})`, rechts: true, wert: (a) => stand(a.stand) },
              { titel: 'Verbrauch seit Vorablesung', rechts: true, wert: (a) => (a.verbrauch === null ? '' : stand(a.verbrauch)) },
              { titel: `Ø je Tag (${z.masseinheit})`, rechts: true, wert: (a) => (a.verbrauch === null || a.tage <= 0 ? '' : (a.verbrauch / a.tage).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) },
              { titel: 'Notiz', wert: (a) => <>{a.art === 'SCHAETZUNG' && <ObjectStatus state="Critical">Schätzung</ObjectStatus>}{a.art === 'SCHAETZUNG' && a.notiz ? ' ' : ''}{a.notiz ?? ''}</> },
              { titel: 'Erfasst von', wert: (a) => a.erfasstVon ?? '' },
              { titel: 'Foto', fest: true, wert: (a) => (a.hatFoto ? <Button design="Transparent" icon="camera" tooltip="Foto vom Zählwerk ansehen" onClick={() => dateiAnsehen(ADRESSEN.foto(a.id), `Zählerfoto vom ${dat(a.datum)}`)} /> : '') },
              ...(onAendern || onLoeschen ? [{ titel: '', fest: true, wert: (a: Ablesung) => <>
                {onAendern && <Button design="Transparent" icon="edit" tooltip="Ändern" onClick={() => onAendern(a)} />}
                {onLoeschen && <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => onLoeschen(a)} />}
              </> }] : []),
            ]} />
          </Section>
        );
      })}
    </div>
  );
}
