import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button, CheckBox, ComboBox, ComboBoxItem, ComboBoxItemGroup, Dialog, FlexBox, Input, Label, Link,
  List, ListItemStandard, MessageStrip, ObjectStatus, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { usePdf } from '@core/components/PdfDialog';
import { PdfAnzeige } from '@core/components/PdfAnzeige';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { useCan, useSession } from '@core/session';
import { toast } from '@core/toast';
import { SperrHinweis, useSperre } from '@core/sperre';
import { dat, eur } from '../util';
import { F, betragFarbe, type Beleg, type BelegProjekt, type BuchungRechnung, type FiProjekt, type Konto, type Zeile } from './typen';
import { rechnungZeile } from './neu/regeln';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ohneBelegte } from './belegwahl';
import { PortalTabelle } from '@core/components/ResponsiveTable';
import { DIALOG_BREITE } from '@core/geraet';
import { ScanKnopf, useAblage } from '@core/ablage';
import { fiBelegZiel } from './ablage';
import { TKontoEinbettung } from './FiTKonten';
import { auszugNr, auszugPdf, type BuchungAuszug } from './auszug';

const portal = (n: React.ReactNode) => createPortal(n, document.body);
const meldung = (r: { text?: string; warnungen?: string[] }) => {
  toast(r.text ?? 'Gespeichert');
  if (r.warnungen?.length) alertWarn(r.warnungen);
};
let warnHandler: ((w: string[]) => void) | null = null;
const alertWarn = (w: string[]) => warnHandler?.(w);
/** Paperless-Warnungen der letzten Aktion (E15: Fehler nicht verschlucken) */
export function useWarnungen() {
  const [w, setW] = useState<string[]>([]);
  useEffect(() => { warnHandler = setW; return () => { warnHandler = null; }; }, []);
  return { warnungen: w, schliessen: () => setW([]) };
}

// ---------------------------------------------------------------- Kontoauswahl
export function KontoBox({ konten, value, onChange, placeholder = 'Konto suchen …', alle, ohne, disabled, style }: {
  konten: Konto[]; value: string; onChange: (k: string) => void; placeholder?: string; alle?: boolean; ohne?: string;
  disabled?: boolean; style?: React.CSSProperties;
}) {
  const gruppen = useMemo(() => {
    const m = new Map<string, Konto[]>();
    for (const k of konten) if (k.konto !== ohne && (k.aktiv || k.konto === value)) m.set(k.gruppe, [...(m.get(k.gruppe) ?? []), k]);
    return [...m];
  }, [konten, ohne, value]);
  const text = (k: Konto) => `${k.konto} – ${k.name}`;
  const akt = konten.find((k) => k.konto === value);
  return (
    <ComboBox
      value={value ? (akt ? text(akt) : value) : alle ? '– alle Konten –' : ''}
      placeholder={placeholder}
      disabled={disabled}
      filter="Contains"
      style={style}
      // Vorgabe beim Betreten markieren: die erste Eingabe ersetzt den alten Wert, statt an ihn angehängt zu werden
      onFocus={(e) => {
        const box = e.currentTarget as unknown as HTMLElement;
        setTimeout(() => box.shadowRoot?.querySelector('input')?.select(), 0);
      }}
      onSelectionChange={(e) => {
        const t = (e.detail.item as HTMLElement & { text?: string } | null)?.text ?? '';
        onChange(t.startsWith('–') ? '' : t.split(' ')[0]);
      }}
      onChange={(e) => {
        const t = (e.target as unknown as { value: string }).value.trim();
        if (!t) onChange('');
        else {
          // getippte Nummer oder der beim Verlassen mit Tab automatisch ergänzte volle Eintrag
          const k = konten.find((x) => x.konto === t || text(x) === t);
          if (k && k.konto !== value) onChange(k.konto);
        }
      }}
    >
      {alle && <ComboBoxItem text="– alle Konten –" />}
      {gruppen.map(([g, ks]) => (
        <ComboBoxItemGroup key={g} headerText={g}>
          {ks.map((k) => <ComboBoxItem key={k.konto} text={text(k)} additionalText={k.aktiv ? '' : 'nicht in Verwendung'} />)}
        </ComboBoxItemGroup>
      ))}
    </ComboBox>
  );
}

// ---------------------------------------------------------------- PDF-Vorschau eines Paperless-Belegs
export function BelegVorschau({ id, rgnr, hoehe = '60vh' }: { id: number | null; /** Rechnung, die noch nicht in Paperless liegt */ rgnr?: string; hoehe?: string }) {
  const { blobUrl, error } = usePdf(rgnr ? `${F}/belege/rechnung/${encodeURIComponent(rgnr)}/pdf` : id ? `${F}/belege/${id}/pdf` : null);
  if (!id) return <FlexBox alignItems="Center" justifyContent="Center" style={{ height: hoehe, color: 'var(--sapContent_LabelColor)' }}>Keine Vorschau</FlexBox>;
  if (error) return <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>;
  return blobUrl
    ? <PdfAnzeige title={rgnr ? `Rechnung ${rgnr}` : `Beleg ${id}`} src={blobUrl} style={{ width: '100%', height: hoehe, border: '1px solid var(--sapList_BorderColor)' }} />
    : <FlexBox alignItems="Center" justifyContent="Center" style={{ height: hoehe }}>Beleg wird geladen …</FlexBox>;
}

// ---------------------------------------------------------------- Belege zuordnen (offene Paperless-Belege, per ID)
const suchform = (s: string) => s.toLowerCase().trim().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');

export function ZuordnenDialog({ open, ziele, titel, vorauswahl = [], belegt = [], onPick, onClose, onDone }: {
  open: boolean; ziele: string[]; titel: string; vorauswahl?: number[];
  /** Bankimport: Belege, die andere Umsätze des Imports schon gewählt haben – nicht mehr anbieten */
  belegt?: number[];
  /** Bankimport: Auswahl nur übernehmen, gebucht wird später */
  onPick?: (ids: number[], belege: Beleg[]) => void;
  onClose: () => void; onDone?: () => void;
}) {
  const [belege, setBelege] = useState<Beleg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [vorschau, setVorschau] = useState<number | null>(null);
  const [suche, setSuche] = useState('');
  const [idEingabe, setIdEingabe] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBelege(null); setError(null); setHinweis(null); setSuche(''); setIdEingabe('');
    setSel(new Set(vorauswahl)); setVorschau(vorauswahl[0] ?? null);
    api.get<Beleg[]>(`${F}/belege/offen`)
      .then(async (alle) => {
        const l = ohneBelegte(alle, belegt, vorauswahl);
        // vorausgewählte, nicht offene Belege (Dauerbeleg) ergänzen
        const fehlend = vorauswahl.filter((id) => !l.some((b) => b.id === id));
        const extra = await Promise.all(fehlend.map((id) => api.get<Beleg>(`${F}/belege/${id}`).catch(() => null)));
        // Vorschläge oben, damit sie nicht in der alphabetischen Liste untergehen
        const vor = new Set(vorauswahl);
        setBelege([...(extra.filter(Boolean) as Beleg[]), ...l.filter((b) => vor.has(b.id)), ...l.filter((b) => !vor.has(b.id))]);
      })
      .catch((e) => { setError(e.message); setBelege([]); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function perId(): Promise<Beleg | null> {
    const id = Number(idEingabe.replace(/\D/g, ''));
    if (!id || idEingabe.replace(/\D/g, '').length > 6) { setHinweis('Bitte eine Paperless-ID (bis 6 Ziffern) eingeben'); return null; }
    setHinweis(null);
    try {
      const b = belege?.find((x) => x.id === id) ?? await api.get<Beleg>(`${F}/belege/${id}`);
      setBelege((l) => (l?.some((x) => x.id === id) ? l : [b, ...(l ?? [])]));
      setSel((s) => new Set(s).add(id));
      setVorschau(id);
      setIdEingabe('');
      if (belegt.includes(id) && !vorauswahl.includes(id)) setHinweis(`Dokument ${id} ist in diesem Import schon bei einem anderen Umsatz gewählt`);
      else if (b.zugeordnet?.length) setHinweis(`Dokument ${id} ist bereits zugeordnet zu ${b.zugeordnet.join(', ')}`);
      return b;
    } catch (e) {
      setHinweis((e as Error).message);
      return null;
    }
  }

  async function zuordnen() {
    const wahl = new Map((belege ?? []).filter((b) => sel.has(b.id)).map((b) => [b.id, b]));
    // eine eingetippte, noch nicht hinzugefügte ID zählt mit
    if (idEingabe.trim()) { const b = await perId(); if (!b) return; wahl.set(b.id, b); }
    const ids = [...new Set([...sel, ...wahl.keys()])];
    if (onPick) { onPick(ids, [...wahl.values()]); onClose(); return; }
    setBusy(true);
    try {
      meldung(await api.post(`${F}/belege/zuordnen`, { internenr: ziele, doks: ids }));
      onDone?.();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // jedes Suchwort für sich, damit „Vorname Nachname“ auch „Nachname Vorname“ findet; ß = ss, ä = ae …
  const gefiltert = (belege ?? []).filter((b) => {
    const t = suchform(`${b.titel} ${b.korrespondent} ${b.id}`);
    return suchform(suche).split(/\s+/).every((w) => t.includes(w));
  });
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: '', id: 'sel', width: 50, disableSortBy: true,
      Cell: ({ row }: Cell) => <CheckBox checked={sel.has(row.original.id)} onChange={(e) => {
        const s = new Set(sel);
        if (e.target.checked) s.add(row.original.id); else s.delete(row.original.id);
        setSel(s);
      }} /> },
    { Header: 'Korrespondent', accessor: 'korrespondent', width: 150 },
    { Header: 'Titel', accessor: 'titel', minWidth: 160 },
    { Header: 'Datum', accessor: 'datum', width: 95, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'ID', accessor: 'id', width: 65 },
    { Header: 'Betrag', accessor: 'betrag', width: 95, hAlign: 'End', Cell: ({ value }: Cell) => (value === null ? '' : eur(value)) },
  ];

  return portal(
    <Dialog open={open} headerText={titel} onClose={onClose} resizable style={{ width: DIALOG_BREITE.XXL, height: '90vh' }}
            footer={<FussLeiste startContent={<Text>{sel.size} Dokument(e) ausgewählt</Text>} endContent={<>
              <Button design="Emphasized" disabled={!sel.size && !idEingabe.trim() && !onPick} loading={busy} onClick={() => void zuordnen()}>{onPick ? 'Übernehmen' : 'Zuordnen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <FlexBox className="portal-teilung" style={{ gap: '1rem', height: '100%' }}>
        <div style={{ flex: '1 1 55%', minWidth: 0 }}>
          <FlexBox style={{ gap: '0.5rem', marginBottom: '0.5rem' }} wrap="Wrap" alignItems="Center">
            <Input placeholder="Titel oder Korrespondent suchen …" value={suche} onInput={(e) => setSuche(e.target.value)} style={{ width: '16rem' }} icon={null as never} />
            <Input placeholder="Paperless-Dokument-ID" value={idEingabe} style={{ width: '12rem' }}
                   onInput={(e) => setIdEingabe(e.target.value)} onChange={() => idEingabe && perId()} />
            <Button icon="add" onClick={perId}>Per ID hinzufügen</Button>
          </FlexBox>
          {hinweis && <MessageStrip design="Information" onClose={() => setHinweis(null)} style={{ marginBottom: '0.5rem' }}>{hinweis}</MessageStrip>}
          <PortalTabelle minRows={1}
            columns={columns} data={gefiltert} loading={!belege} sortable
            visibleRows={Math.max(gefiltert.length, 1)}
            noDataText="Keine nicht zugeordneten Dokumente vorhanden – Beleg per ID hinzufügen"
            onRowClick={(e) => setVorschau(e.detail.row.original.id)}
            markNavigatedRow={(r) => r.original.id === vorschau}
          />
        </div>
        <div style={{ flex: '1 1 45%', minWidth: 0 }}>
          <BelegVorschau id={vorschau} hoehe="calc(90vh - 9rem)" />
        </div>
      </FlexBox>
    </Dialog>,
  );
}

// ---------------------------------------------------------------- Belege einer Buchung (Vorschau, Notizen, entfernen)
export interface BuchungInfo {
  internenr: string; belege: number[]; storniertDurch: string | null;
  /** alle Rechnungen der Buchung mit Konto, Betrag und Stand */ rechnungen?: BuchungRechnung[];
  zeilen: { konto: string; konto_name: string; posnr: number; datum: string; text: string; betrag: number; gkonto: string; belnr: string; rgnr_txt: string | null }[];
  notizen: { id: string; notiz: string; erstellt_von: string; erstellt_am: string }[];
  /** über dieselben Paperless-Dokumente verknüpfte Objekte (z. B. Schadensmeldung) */
  objekte?: { art: string; nummer: string; text: string; doc_id: number; pfad: string }[];
  projekt?: BelegProjekt | null;
  keinBeleg?: { grund: string; von: string; am: string } | null;
  /** Kontoauszüge, auf denen die Buchung steht */
  auszuege?: BuchungAuszug[];
}

/** Beleg, der zuerst erscheint: die Rechnung der Zeile, aus der geöffnet wurde (null, wenn sie in Paperless fehlt), sonst der erste */
export function belegDerZeile(b: Pick<BuchungInfo, 'belege' | 'rechnungen'>, rgnr: string | null | undefined): number | null {
  const r = rgnr ? b.rechnungen?.find((x) => x.rgnr === rgnr) : undefined;
  return r ? r.dok : b.belege[0] ?? null;
}

/** Die Rechnung der Zeile liegt noch nicht in Paperless: Hinweis, Vorschau aus dem Portal und Ablegen */
export function RechnungFehltHinweis({ rgnr, hoehe, onAblegen }: { rgnr: string; hoehe: string; onAblegen?: () => void }) {
  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      <MessageStrip design="Critical" hideCloseButton>Rechnung {rgnr} liegt noch nicht in Paperless. Die Vorschau kommt aus dem Portal.</MessageStrip>
      {onAblegen && <div><Button icon="add-document" onClick={onAblegen}>In Paperless ablegen</Button></div>}
      <BelegVorschau id={-1} rgnr={rgnr} hoehe={hoehe} />
    </div>
  );
}

/** „3/2026, Blatt 1“ – öffnet das PDF auf dem richtigen Blatt */
export function AuszugLinks({ auszuege }: { auszuege: BuchungAuszug[] }) {
  return <>{auszuege.map((a) => <div key={`${a.id}|${a.konto}`}>{a.doc_id ? <Link href={auszugPdf(F, a.doc_id, a.seite)} target="_blank">{auszugNr(a)}, Blatt {a.blatt}</Link> : `${auszugNr(a)}, Blatt ${a.blatt}`}</div>)}</>;
}

export function BelegeDialog({ internenr, rgnr, edit: darf, onClose, onChanged }: {
  internenr: string | null; /** Rechnung der Zeile, aus der geöffnet wurde – sie erscheint zuerst */ rgnr?: string | null; edit: boolean; onClose: () => void; onChanged: () => void;
}) {
  const sperre = useSperre('FIBELEG', internenr, darf, { bezeichnung: `FI-Buchung ${internenr ?? ''}` });
  const edit = darf && sperre.eigen;
  /** #644: Verknüpfung zu Paperless lösen nur mit eigenem Recht (Kassenwart) */
  const loesen = useCan()('tco.fi:beleg_loesen');
  const [b, setB] = useState<BuchungInfo | null>(null);
  const [akt, setAkt] = useState<number | null>(null);
  const [notizen, setNotizen] = useState<{ notizen: { id: number; note: string; created: string; user?: any }[]; url: string } | null>(null);
  const [zuordnen, setZuordnen] = useState(false);
  const [entfernen, setEntfernen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ablegen } = useAblage();

  const laden = () => internenr && api.get<BuchungInfo>(`${F}/buchung/${internenr}`).then((r) => {
    setB(r);
    setAkt((a) => (a && r.belege.includes(a) ? a : belegDerZeile(r, rgnr)));
  }).catch((e) => setError(e.message));
  useEffect(() => { setB(null); setError(null); setAkt(null); if (internenr) laden(); }, [internenr]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setNotizen(null);
    if (akt) api.get<typeof notizen>(`${F}/belege/${akt}/notizen`).then(setNotizen).catch(() => setNotizen(null));
  }, [akt]);

  const k = b?.zeilen[0];
  const rgFehlt = !akt ? b?.rechnungen?.find((r) => r.rgnr === rgnr && !r.dok) : undefined;
  async function rechnungAblegen() {
    try { meldung(await api.post(`${F}/belege/rechnung`, { internenr })); laden(); onChanged(); } catch (e) { setError((e as Error).message); }
  }
  return portal(<>
    <Dialog open={!!internenr} headerText={`Belege zu Buchung ${internenr ?? ''} (${b?.belege.length ?? 0})`} onClose={onClose} resizable
            style={{ width: DIALOG_BREITE.XXL, height: '90vh' }}
            footer={<FussLeiste endContent={<>
              {/* Handy: Beleg direkt fotografieren (Benutzer, 21.12.2026: FI-Belege mobil) – derselbe Scan wie überall, Ablage über fiBelegZiel */}
              {edit && internenr && <ScanKnopf titel={`Buchung ${internenr}`} onAblegen={(files) => ablegen(files, fiBelegZiel([internenr], `Buchung ${internenr}`, () => { laden(); onChanged(); }))} />}
              {edit && <Button icon="attachment" onClick={() => setZuordnen(true)}>Beleg zuordnen</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      <SperrHinweis s={sperre} />
      <FlexBox className="portal-teilung" style={{ gap: '1rem', height: '100%' }}>
        <div style={{ flex: '0 0 20rem' }}>
          {k && (
            <div style={{ marginBottom: '1rem', lineHeight: 1.6 }}>
              <Title level="H6">{k.text}</Title>
              <Text>{dat(k.datum)} · Beleg {k.belnr || '–'} · Konto {k.konto} {k.konto_name}</Text><br />
              <ObjectStatus state={betragFarbe(k.konto, k.betrag)}>{eur(k.betrag)}</ObjectStatus>
              {!!b?.auszuege?.length && <div>Kontoauszug <AuszugLinks auszuege={b.auszuege} /></div>}
              {b?.rechnungen?.map((r) => { const t = rechnungZeile(r, eur); return <div key={`${r.rgnr}|${r.erstattung}`}>{t.nr} · {t.rest}</div>; })}
              {b?.storniertDurch && <><br /><ObjectStatus state="Negative">storniert durch {b.storniertDurch}</ObjectStatus></>}
              {b?.keinBeleg && <><br /><Label wrappingType="Normal">Kein Beleg nötig: {b.keinBeleg.grund} ({b.keinBeleg.von}, {dat(b.keinBeleg.am.slice(0, 10))})</Label></>}
              {b?.projekt && <><br /><Label>Projekt: </Label>{b.projekt.id ? <Link href={`/tco/projekte?id=${b.projekt.id}`}>{b.projekt.bezeichnung}</Link> : <Text>{b.projekt.projektnr}</Text>}</>}
            </div>
          )}
          {k && internenr && <TKontoEinbettung internenr={internenr} buchungstext={k.text} />}
          <List headerText="Paperless-Dokumente" noDataText="Keine Belege zugeordnet" selectionMode="Single"
                onItemClick={(e) => setAkt(Number((e.detail.item as HTMLElement).dataset.id))}>
            {(b?.belege ?? []).map((id) => (
              <ListItemStandard key={id} data-id={id} selected={id === akt} text={`Dokument ${id}`} description={b?.rechnungen?.filter((r) => r.dok === id).map((r) => `Rechnung ${r.rgnr}`)[0]}
                                additionalText={edit ? 'entfernen' : ''} />
            ))}
          </List>
          {edit && loesen && akt && <Button design="Transparent" icon="delete" style={{ marginTop: '0.5rem' }} onClick={() => setEntfernen(akt)}>Beleg {akt} von der Buchung entfernen</Button>}
          {!!b?.objekte?.length && (
            <div style={{ marginTop: '1rem' }}>
              <Title level="H6">Verknüpfte Objekte</Title>
              {b.objekte.map((o) => (
                <div key={`${o.nummer}-${o.doc_id}`} style={{ padding: '0.25rem 0' }}>
                  <Link href={o.pfad}>{o.art} {o.nummer}</Link><br />
                  <Label>{o.text} · über Dokument {o.doc_id}</Label>
                </div>
              ))}
            </div>
          )}
          {notizen && (
            <div style={{ marginTop: '1rem' }}>
              <FlexBox justifyContent="SpaceBetween" alignItems="Center">
                <Title level="H6">Notizen zu Dokument {akt} ({notizen.notizen.length})</Title>
                <Link href={notizen.url} target="_blank">In Paperless öffnen</Link>
              </FlexBox>
              {notizen.notizen.map((n) => (
                <div key={n.id} style={{ borderBottom: '1px solid var(--sapList_BorderColor)', padding: '0.4rem 0' }}>
                  <Text>{n.note}</Text><br />
                  <Label>{new Date(n.created).toLocaleString('de-DE')}{typeof n.user === 'object' && n.user?.username ? ` · ${n.user.username}` : ''}</Label>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>{rgFehlt
          ? <RechnungFehltHinweis rgnr={rgFehlt.rgnr} hoehe="calc(90vh - 12rem)" onAblegen={edit ? () => void rechnungAblegen() : undefined} />
          : <BelegVorschau id={akt} hoehe="calc(90vh - 7rem)" />}</div>
      </FlexBox>
    </Dialog>
    <ZuordnenDialog open={zuordnen} ziele={internenr ? [internenr] : []} titel={`Dokumente zuordnen – Buchung ${internenr}`}
                    onClose={() => setZuordnen(false)} onDone={() => { laden(); onChanged(); }} />
    <ConfirmDialog open={!!entfernen} danger askReason title={`Beleg ${entfernen} entfernen`}
                   text={`Die Zuordnung von Dokument ${entfernen} zu Buchung ${internenr} wird aufgehoben. Die Begründung wird als Notiz an der Buchung gespeichert.`}
                   confirmText="Entfernen" onCancel={() => setEntfernen(null)}
                   onConfirm={async (grund) => {
                     const d = entfernen;
                     setEntfernen(null);
                     try { meldung(await api.post(`${F}/belege/entfernen`, { internenr, dok: d, grund })); laden(); onChanged(); } catch (e) { setError((e as Error).message); }
                   }} />
  </>);
}

// ---------------------------------------------------------------- Storno
export function StornoDialog({ zeile, onClose, onDone }: { zeile: Zeile | null; onClose: () => void; onDone: (text: string) => void }) {
  const [grund, setGrund] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sperre = useSperre('FIBELEG', zeile?.internenr, true, { bezeichnung: `FI-Buchung ${zeile?.internenr ?? ''}` });
  useEffect(() => { setGrund(''); setError(null); }, [zeile]);
  async function ok() {
    setBusy(true);
    try {
      const r = await api.post<{ text: string }>(`${F}/storno`, { internenr: zeile!.internenr, grund });
      onDone(r.text);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return portal(
    <Dialog open={!!zeile} headerText={`Buchung ${zeile?.internenr ?? ''} stornieren`} state="Negative" onClose={onClose}
            style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Negative" disabled={!grund.trim() || !sperre.eigen} loading={busy} onClick={ok}>Stornieren</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {zeile && <>
        {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
        <SperrHinweis s={sperre} />
        <Text>{dat(zeile.datum)} · {eur(zeile.betrag)} · {zeile.text}</Text><br />
        <Text>Gegenkonto: {zeile.gkonto} {zeile.gkontoName}</Text>
        <MessageStrip hideCloseButton style={{ margin: '0.75rem 0' }}>
          Es wird eine Gegenbuchung mit identischem Datum und Betrag erzeugt (alle Positionen der Buchung, Soll/Haben vertauscht).
          {zeile.rgnr_txt ? ` Die Zahlung zu Rechnung ${zeile.rgnr_txt} wird zurückgenommen.` : ''}
        </MessageStrip>
        <Label required>Stornogrund (wird an beiden Buchungen als Notiz gespeichert)</Label>
        <TextArea rows={3} value={grund} placeholder="z. B. Doppelbuchung, falsches Gegenkonto …" maxlength={200}
                  onInput={(e) => setGrund(e.target.value)} style={{ width: '100%' }} />
      </>}
    </Dialog>,
  );
}

// ---------------------------------------------------------------- Notizen zur Buchung
export function NotizenDialog({ zeile, onClose, onChanged }: { zeile: Zeile | null; onClose: () => void; onChanged: () => void }) {
  const { me } = useSession();
  const ich = me.user.displayName || me.user.username;
  const [b, setB] = useState<BuchungInfo | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const sperre = useSperre('FIBELEG', zeile?.internenr, true, { bezeichnung: `FI-Buchung ${zeile?.internenr ?? ''}` });
  const laden = () => zeile?.internenr && api.get<BuchungInfo>(`${F}/buchung/${zeile.internenr}`).then(setB).catch((e) => setError(e.message));
  useEffect(() => { setB(null); setText(''); setError(null); laden(); }, [zeile]); // eslint-disable-line react-hooks/exhaustive-deps
  async function speichern() {
    try {
      await api.post(`${F}/notiz`, { internenr: zeile!.internenr, text });
      setText('');
      laden(); onChanged();
    } catch (e) { setError((e as Error).message); }
  }
  async function loeschen(id: string) {
    try { await api.del(`${F}/notiz`, { internenr: zeile!.internenr, id }); laden(); onChanged(); } catch (e) { setError((e as Error).message); }
  }
  return portal(
    <Dialog open={!!zeile} headerText={`Notizen zur Buchung ${zeile?.internenr ?? ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {zeile && <Text>{dat(zeile.datum)} · {eur(zeile.betrag)} · {zeile.text}</Text>}
      {error && <MessageStrip design="Negative" hideCloseButton style={{ margin: '0.5rem 0' }}>{error}</MessageStrip>}
      <SperrHinweis s={sperre} style={{ marginTop: '0.5rem' }} />
      <FlexBox style={{ gap: '0.5rem', margin: '0.75rem 0' }}>
        <Input value={text} maxlength={255} placeholder="Kurze Notiz zur Buchung …" style={{ flex: 1 }} readonly={!sperre.eigen}
               onInput={(e) => setText(e.target.value)} onChange={() => text.trim() && sperre.eigen && speichern()} />
        <Button design="Emphasized" disabled={!text.trim() || !sperre.eigen} onClick={speichern}>Speichern</Button>
      </FlexBox>
      {(b?.notizen ?? []).map((n) => (
        <FlexBox key={n.id} justifyContent="SpaceBetween" alignItems="Start" style={{ borderBottom: '1px solid var(--sapList_BorderColor)', padding: '0.5rem 0' }}>
          <div><Text style={{ whiteSpace: 'pre-line' }}>{n.notiz}</Text><br /><Label>{n.erstellt_von} · {new Date(n.erstellt_am).toLocaleString('de-DE')}</Label></div>
          {n.erstellt_von === ich && sperre.eigen && <Button design="Transparent" icon="delete" onClick={() => loeschen(n.id)}>Löschen</Button>}
        </FlexBox>
      ))}
      {b && !b.notizen.length && <Text>Noch keine Notizen</Text>}
    </Dialog>,
  );
}

// ---------------------------------------------------------------- Beleg mit einem Projekt verknüpfen
/**
 * Beleg einem Projekt des Haushaltsplans zuordnen: Die Zahlung erscheint damit im Projekt (Zahlungen und Rechnungen,
 * Projektbericht) und zählt in dessen Soll-Ist. Die Verknüpfung gilt für den ganzen Beleg.
 */
export function FiProjektDialog({ zeile, projekte, onClose, onDone }: { zeile: Zeile | null; projekte: FiProjekt[]; onClose: () => void; onDone: (text: string) => void }) {
  const [wahl, setWahl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const sperre = useSperre('FIBELEG', zeile?.internenr, true, { bezeichnung: `FI-Buchung ${zeile?.internenr ?? ''}` });
  useEffect(() => { setWahl(zeile?.projekt?.id ? String(zeile.projekt.id) : ''); setError(null); }, [zeile]);
  const eintraege = useMemo(() => projekte.map((p) => ({ key: String(p.id), text: p.bezeichnung, zusatz: [p.projektnr, p.status_text].filter(Boolean).join(' · ') })), [projekte]);
  const senden = async (projekt_id: number | null) => {
    try { const r = await api.post<{ text: string }>(`${F}/projekt`, { internenr: zeile!.internenr, projekt_id }); onDone(r.text); onClose(); } catch (e) { setError((e as Error).message); }
  };
  const bisher = zeile?.projekt ?? null;
  return portal(
    <Dialog open={!!zeile} headerText={`Projekt zur Buchung ${zeile?.internenr ?? ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!wahl || !sperre.eigen || wahl === String(bisher?.id ?? '')} onClick={() => senden(Number(wahl))}>Verknüpfen</Button>
              {bisher && <Button design="Transparent" icon="broken-link" disabled={!sperre.eigen} onClick={() => senden(null)}>Verknüpfung lösen</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {zeile && <Text>{dat(zeile.datum)} · {eur(zeile.betrag)} · {zeile.text}</Text>}
      {error && <MessageStrip design="Negative" hideCloseButton style={{ margin: '0.5rem 0' }}>{error}</MessageStrip>}
      <SperrHinweis s={sperre} style={{ marginTop: '0.5rem' }} />
      {bisher && <Text style={{ display: 'block', marginTop: '0.75rem' }}>Bisher: {bisher.bezeichnung ?? `Projektnummer ${bisher.projektnr} (kein Projekt im Haushaltsplan)`}</Text>}
      <div style={{ margin: '0.75rem 0' }}>
        <Label>Projekt</Label>
        <AuswahlBox eintraege={eintraege} wert={wahl} leerErlaubt={false} readonly={!sperre.eigen} placeholder="Projekt suchen" style={{ width: '100%' }}
                    onWaehle={(k) => setWahl(k ?? '')} />
      </div>
      <Text className="portal-muted portal-small">Die Zahlung erscheint im Projekt unter „Zahlungen und Rechnungen“ und im Projektbericht. Sie gilt für den ganzen Beleg; gezählt werden die Zeilen auf Einnahme- und Ausgabekonten.</Text>
    </Dialog>,
  );
}

// ---------------------------------------------------------------- Teilzahlungen
interface RgZahlung { rgnr_txt: string; kunde: string; betrag: number; gezahlt: number; offen: number; zahlungen: { beleg: string; datum: string | null; text: string; betrag: number }[] }
export function ZahlungenDialog({ rgnr, open, onClose }: { rgnr: string | null; open: boolean; onClose: () => void }) {
  const [l, setL] = useState<RgZahlung[] | null>(null);
  useEffect(() => { if (open) { setL(null); api.get<RgZahlung[]>(`${F}/zahlungen${qs({ rgnr })}`).then(setL); } }, [open, rgnr]);
  return portal(
    <Dialog open={open} headerText={rgnr ? `Zahlungen zu Rechnung ${rgnr}` : 'Teilzahlungen offener Hallenrechnungen'} onClose={onClose}
            style={{ width: DIALOG_BREITE.L }} footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {l && !l.length && <Text>Keine Teilzahlungen vorhanden</Text>}
      {(l ?? []).map((r) => (
        <div key={r.rgnr_txt} style={{ marginBottom: '1rem' }}>
          <Title level="H6">{r.rgnr_txt} – {r.kunde} · Gesamt {eur(r.betrag)} · gezahlt {eur(r.gezahlt)} · {r.offen >= 0 ? `offen ${eur(r.offen)}` : `Überzahlung ${eur(-r.offen)}`}</Title>
          {r.zahlungen.map((z) => (
            <FlexBox key={z.beleg} justifyContent="SpaceBetween" style={{ padding: '0.25rem 0', borderBottom: '1px solid var(--sapList_BorderColor)' }}>
              <Text>{z.beleg} · {dat(z.datum)} · {z.text}</Text><Text>{eur(z.betrag)}</Text>
            </FlexBox>
          ))}
        </div>
      ))}
    </Dialog>,
  );
}

// ---------------------------------------------------------------- Gegenkonto-Historie: Beleg einer früheren Zahlung übernehmen
interface Hist { internenr: string; konto: string; datum: string; text: string; belnr: string; betrag: number; belege: string }
export function GegenkontoDialog({ zeile, onClose, onDone }: { zeile: Zeile | null; onClose: () => void; onDone: () => void }) {
  const [l, setL] = useState<Hist[] | null>(null);
  const [nurBeleg, setNurBeleg] = useState(true);
  const [gleich, setGleich] = useState(true);
  const [wahl, setWahl] = useState<Hist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sperre = useSperre('FIBELEG', zeile?.internenr, true, { bezeichnung: `FI-Buchung ${zeile?.internenr ?? ''}` });
  useEffect(() => {
    setL(null); setWahl(null); setError(null);
    if (zeile?.gkonto && zeile.internenr) {
      api.get<Hist[]>(`${F}/gegenkonto${qs({ gkonto: zeile.gkonto, internenr: zeile.internenr })}`).then((h) => {
        setL(h);
        // ohne Treffer mit gleichem Betrag: Betragsfilter aus
        setGleich(h.some((x) => x.belege && Math.abs(x.betrag) === Math.abs(zeile.betrag)));
      }).catch((e) => setError(e.message));
    }
  }, [zeile]);
  const gefiltert = (l ?? []).filter((h) => (!nurBeleg || h.belege) && (!gleich || Math.abs(h.betrag) === Math.abs(zeile?.betrag ?? 0)));
  const ersterBeleg = wahl?.belege ? Number(wahl.belege.split(',')[0]) : null;
  async function verknuepfen() {
    try {
      meldung(await api.post(`${F}/belege/uebernehmen`, { internenr: zeile!.internenr, von: wahl!.internenr }));
      onDone(); onClose();
    } catch (e) { setError((e as Error).message); }
  }
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'interne Nr.', accessor: 'internenr', width: 110 },
    { Header: 'Beleg', accessor: 'belnr', width: 70 },
    { Header: 'Datum', accessor: 'datum', width: 95, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Beschreibung', accessor: 'text', minWidth: 160 },
    { Header: 'Konto', accessor: 'konto', width: 70 },
    { Header: 'Betrag', accessor: 'betrag', width: 100, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Paperless', accessor: 'belege', width: 110 },
  ];
  return portal(
    <Dialog open={!!zeile} resizable style={{ width: DIALOG_BREITE.XXL, height: '88vh' }} onClose={onClose}
            headerText={`${zeile?.gkonto ?? ''} ${zeile?.gkontoName ?? ''} – letzte 12 Monate, Referenzbetrag ${eur(Math.abs(zeile?.betrag ?? 0))}`}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!wahl?.belege || !sperre.eigen} onClick={verknuepfen}>Beleg verknüpfen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      <SperrHinweis s={sperre} />
      <MessageStrip hideCloseButton style={{ marginBottom: '0.5rem' }}>
        Die Belege der gewählten Buchung werden zusätzlich mit Buchung {zeile?.internenr} verknüpft (z. B. Vertrag einer wiederkehrenden Zahlung).
      </MessageStrip>
      <FlexBox style={{ gap: '1rem', marginBottom: '0.5rem' }}>
        <CheckBox text="Nur Buchungen mit Paperless-Beleg" checked={nurBeleg} onChange={(e) => setNurBeleg(e.target.checked)} />
        <CheckBox text="Nur Buchungen mit identischem Betrag" checked={gleich} onChange={(e) => setGleich(e.target.checked)} />
      </FlexBox>
      <FlexBox className="portal-teilung" style={{ gap: '1rem' }}>
        <div style={{ flex: '1 1 55%', minWidth: 0 }}>
          <PortalTabelle minRows={1} columns={columns} data={gefiltert} loading={!l} visibleRows={Math.max(gefiltert.length, 1)}
                           noDataText="Keine passenden Buchungen" onRowClick={(e) => setWahl(e.detail.row.original as Hist)}
                           markNavigatedRow={(r) => r.original.internenr === wahl?.internenr} />
        </div>
        <div style={{ flex: '1 1 45%', minWidth: 0 }}><BelegVorschau id={ersterBeleg} hoehe="calc(88vh - 12rem)" /></div>
      </FlexBox>
    </Dialog>,
  );
}
