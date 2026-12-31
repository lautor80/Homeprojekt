import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button, CheckBox, DateTimePicker, FlexBox, Input, Label, Link, List, ListItemStandard, MessageStrip, ObjectStatus, Option, ProgressIndicator,
  Select, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Attribute, Attributes } from '@core/components/Attributes';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { MasterDetail } from '@core/components/MasterDetail';
import { ObjectHeader } from '@core/components/ObjectHeader';
import { download, PdfDialog } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { dateiLesen, TCO } from '../util';
import { FormatEditor, FormatText, type EditorSteuerung } from '../vorstand/FormatText';
import { fotoVerkleinern } from '../instandhaltung/foto';
import { bildEntfernen, bildIds } from '../../server/vorstand/format';
import { EmpfaengerAuswahl, type Auswahl, type AuswahlWerte } from './EmpfaengerAuswahl';
import { VeranstaltungenAuswahl, type Karte } from './VeranstaltungenAuswahl';
import '../vorstand/vorstand.css';

/**
 * App „Rundschreiben“: E-Mails an alle Mitglieder oder an Mitgliedergruppen. Links die Rundschreiben (Entwürfe zuerst),
 * rechts der Entwurf (Empfänger wählen, verfassen, Anhänge, Empfänger prüfen mit Vorschau, Testmail, Senden) bzw. bei
 * gesendeten Rundschreiben das Versandprotokoll je Empfänger mit Fortschritt.
 */
const RS = `${TCO}/rundschreiben`;

type Status = 'ENTWURF' | 'VERSAND' | 'ANGEHALTEN' | 'FERTIG';
interface Zaehler { gesamt: number; offen: number; gesendet: number; fehler: number; ohne_mail: number; unzustellbar: number }
interface ListenZeile { id: number; betreff: string; status: Status; erstellt_von: string | null; geaendert_am: string; gesendet_am: string | null; gesendet_von: string | null; zaehler: Zaehler; geplant_am?: string | null; termine?: number }
/** schluessel: öffentliche Adresse eines Bildes (nur Bilder) – für Bilder im Text */
interface Anhang { id: number; dateiname: string; mime: string; groesse: number; schluessel: string | null }
interface Kopf {
  id: number; betreff: string; text: string; antwort_an: string | null; auswahl: Auswahl;
  /** eigenes HTML (ganze Mail, nur Platzhalter ersetzt); null = Editor-Text im Vereinslayout */
  html?: string | null; status: Status; hinweis: string | null; kopie_von: number | null;
  erstellt_am: string; erstellt_von: string | null; geaendert_am: string; geaendert_von: string | null; gesendet_am: string | null; gesendet_von: string | null;
  absender: string | null; fertig_am: string | null; paperless_id: number | null; anhaenge: Anhang[]; zaehler: Zaehler;
  /** nächster Sendetermin (z. B. Einladung aus den Vorstandssitzungen) */
  geplant_am?: string | null; geplant_von?: string | null;
  /** alle offenen Sendetermine, frühester zuerst */
  termine?: Termin[];
  /** von Terminen dieses Rundschreibens bereits gesendete Kopien */
  termin_kopien?: { id: number; status: Status; gesendet_am: string | null; gesendet_von: string | null }[];
  /** gesendet von einem Termin dieses Rundschreibens */
  termin_aus?: number | null;
  /** verlinkte Veranstaltungen aus dem Vereinskalender (Ids in Mail-Reihenfolge) und ihre Angaben */
  veranstaltungen?: number[]; veranstaltung_karten?: Karte[];
  /** nach dem Versand zusätzlich Push-Nachricht an die Empfänger mit Portal-Zugang */
  push?: boolean;
}
interface Termin { id: number; zeitpunkt: string; geplant_von: string | null }
interface Werte extends AuswahlWerte {
  platzhalter: Record<string, string>; anhang_max: number; anhang_anzahl: number;
  veranstaltungen?: Karte[]; veranstaltungen_max?: number; portal?: boolean;
}
interface Pruefung {
  empfaenger: { email: string; namen: string; anrede: string; personen: number; rolle: boolean; weg: string; weg_text: string }[];
  unzustellbar: { email: string; namen: string; grund: string; aufhebbar: boolean }[];
  ohne_mail: { adrnr: string; name: string; grund: string }[];
  anzahl: { personen: number; mails: number; ohne_mail: number; dubletten: number; ausgeschlossen: number; unzustellbar: number };
  beispiel: { an: string; namen: string; betreff: string; text: string; html: string } | null; mail: boolean; bilder_als_anhang?: boolean;
}
interface ProtokollZeile { id: number; email: string | null; namen: string; personen: number; weg: string; status: string; fehler: string | null; versuche: number; gesendet_am: string | null }

const STATUS: Record<Status, { text: string; state: 'None' | 'Information' | 'Positive' | 'Critical' }> = {
  ENTWURF: { text: 'Entwurf', state: 'None' }, VERSAND: { text: 'Versand läuft', state: 'Information' },
  ANGEHALTEN: { text: 'Versand angehalten', state: 'Critical' }, FERTIG: { text: 'Gesendet', state: 'Positive' },
};
const ZEILE: Record<string, { text: string; state: 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative' }> = {
  OFFEN: { text: 'offen', state: 'None' }, SENDET: { text: 'wird gesendet', state: 'Information' }, GESENDET: { text: 'gesendet', state: 'Positive' },
  FEHLER: { text: 'Fehler', state: 'Negative' }, UNZUSTELLBAR: { text: 'unzustellbar', state: 'Critical' }, OHNE_MAIL: { text: 'ohne E-Mail-Adresse', state: 'Critical' },
};
const zeit = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const mb = (n: number) => (n < 1024 * 1024 ? `${n ? Math.max(1, Math.round(n / 1024)) : 0} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const mehrzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
/** Adresse eines Bildes im Text (öffentlich über den Schlüssel, wie in der Mail) */
const bildQuelle = (anhaenge: Anhang[]) => (id: number) => {
  const a = anhaenge.find((x) => x.id === id && x.schluessel);
  return a ? `${RS}/bild/${a.schluessel}` : null;
};

export function Rundschreiben() {
  const can = useCan();
  const darf = { edit: can('tco.rundschreiben:edit'), senden: can('tco.rundschreiben:execute') };
  const [liste, setListe] = useState<ListenZeile[] | null>(null);
  const [paperless, setPaperless] = useState(false);
  const [mail, setMail] = useState(true);
  // Direktlink ?id=<Nr.> (z. B. Einladung aus den Vorstandssitzungen)
  const [params] = useSearchParams();
  const [id, setId] = useState<number | null>(() => Number(params.get('id')) || null);
  const [error, setError] = useState<string | null>(null);

  const laden = useCallback(() => api.get<{ liste: ListenZeile[]; mail: boolean; paperless: boolean }>(RS)
    .then((r) => { setListe(r.liste); setPaperless(r.paperless); setMail(r.mail); }).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { laden(); }, [laden]);

  async function neu() {
    setError(null);
    try {
      const r = await api.post<{ id: number }>(RS);
      await laden();
      setId(r.id);
    } catch (e) { setError((e as Error).message); }
  }

  const sel = liste?.find((z) => z.id === id) ?? null;
  return (
    <AppPage title="Rundschreiben" subtitle="Vereinsinformation per E-Mail an alle Mitglieder, an Mitgliedergruppen oder an Benutzerrollen (z. B. Hallennutzer) – jede Person erhält ihre eigene E-Mail"
             actions={darf.edit ? <Button icon="add" design="Emphasized" onClick={neu}>Neues Rundschreiben</Button> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!mail && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Der Mailversand ist nicht eingerichtet (Administration → Schnittstellen → E-Mail) – Entwürfe lassen sich vorbereiten, aber nicht senden.
        </MessageStrip>
      )}
      <MasterDetail
        masterWidth="22rem"
        emptyTitle="Kein Rundschreiben ausgewählt"
        emptyText={darf.edit ? 'Links ein Rundschreiben wählen oder über „Neues Rundschreiben“ einen Entwurf anlegen.' : 'Links ein Rundschreiben wählen.'}
        onBack={() => setId(null)}
        master={
          <List onItemClick={(e) => setId(Number((e.detail.item as HTMLElement).dataset.id))} noDataText="Noch keine Rundschreiben">
            {liste?.map((z) => (
              <ListItemStandard key={z.id} data-id={z.id} type="Active" selected={z.id === id}
                                icon={z.status === 'ENTWURF' ? 'edit' : z.status === 'FERTIG' ? 'email' : 'paper-plane'}
                                description={z.status === 'ENTWURF' ? (z.geplant_am ? `Entwurf · terminiert für ${zeit(z.geplant_am)}${(z.termine ?? 0) > 1 ? ` (+${(z.termine ?? 0) - 1} weitere)` : ''}` : `Entwurf · geändert ${zeit(z.geaendert_am)}`) : `${zeit(z.gesendet_am)} · ${z.gesendet_von ?? ''}`}
                                additionalText={z.status === 'ENTWURF' ? '' : z.status === 'FERTIG' ? (z.zaehler.fehler ? mehrzahl(z.zaehler.fehler, 'Fehler', 'Fehler') : `${z.zaehler.gesendet} gesendet`) : STATUS[z.status].text}
                                additionalTextState={z.status === 'ENTWURF' ? 'None' : z.zaehler.fehler || z.status === 'ANGEHALTEN' ? 'Critical' : z.status === 'FERTIG' ? 'Positive' : 'Information'}>
                {z.betreff || '(ohne Betreff)'}
              </ListItemStandard>
            ))}
          </List>
        }
        detail={sel ? (
          sel.status === 'ENTWURF'
            ? <Entwurf key={sel.id} id={sel.id} darf={darf} onGeaendert={laden} onWeg={() => { setId(null); laden(); }} onKopie={(n) => { laden(); setId(n); }} />
            : <Protokoll key={sel.id} id={sel.id} darf={darf} paperless={paperless} onGeaendert={laden} onKopie={(n) => { laden(); setId(n); }} />
        ) : null}
      />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Entwurf
function Entwurf({ id, darf, onGeaendert, onWeg, onKopie }: {
  id: number; darf: { edit: boolean; senden: boolean }; onGeaendert: () => void; onWeg: () => void; onKopie: (id: number) => void;
}) {
  const [k, setK] = useState<Kopf | null>(null);
  const [w, setW] = useState<Werte | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [p, setP] = useState<Pruefung | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [frage, setFrage] = useState<'senden' | 'loeschen' | null>(null);
  /** unzustellbare Adresse, deren Sperre aufgehoben werden soll */
  const [sperre, setSperre] = useState<string | null>(null);
  const datei = useRef<HTMLInputElement>(null);
  const bildDatei = useRef<HTMLInputElement>(null);
  const htmlDatei = useRef<HTMLInputElement>(null);
  const [htmlHinweis, setHtmlHinweis] = useState<string | null>(null);
  const [sendeZeit, setSendeZeit] = useState('');
  const [aushang, setAushang] = useState(false);
  const editor = useRef<EditorSteuerung | null>(null);
  const edit = darf.edit;

  useEffect(() => {
    api.get<Kopf>(`${RS}/${id}`).then(setK).catch((e) => setError((e as Error).message));
    if (edit) api.get<Werte>(`${RS}/auswahl`).then(setW).catch((e) => setError((e as Error).message));
  }, [id, edit]);

  // als Funktion: der Editor meldet Änderungen auch gleich nach einem Hochladen (Anhänge im selben Zug neu)
  const setze = (x: Partial<Kopf>) => { if (k) { setK((alt) => (alt ? { ...alt, ...x } : alt)); setGeaendert(true); setP(null); } };
  const wahl = (x: Partial<Auswahl>) => k && setze({ auswahl: { ...k.auswahl, ...x } });

  /** Entwurf sichern (nur wenn geändert) – vor jeder Aktion, die den gesicherten Stand braucht */
  async function sichern(still = false): Promise<boolean> {
    if (!k) return false;
    if (!edit || !geaendert) return true;
    try {
      await api.put(`${RS}/${id}`, { betreff: k.betreff, text: k.text, antwort_an: k.antwort_an, auswahl: k.auswahl, veranstaltungen: k.veranstaltungen ?? [], push: k.push !== false });
      setGeaendert(false);
      onGeaendert();
      if (!still) toast('Entwurf gesichert');
      return true;
    } catch (e) { setError((e as Error).message); return false; }
  }
  const aktion = async (f: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { if (await sichern(true)) await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const pruefen = (fuer?: string) => aktion(async () => {
    setP(await api.get<Pruefung>(`${RS}/${id}/empfaenger${fuer ? `?fuer=${encodeURIComponent(fuer)}` : ''}`));
  });
  const testmail = () => aktion(async () => { toast((await api.post<{ text: string }>(`${RS}/${id}/test`)).text, 6000); });
  const kopieren = () => aktion(async () => { onKopie((await api.post<{ id: number }>(`${RS}/${id}/kopieren`)).id); });
  const senden = () => aktion(async () => {
    if (!p) return;
    toast((await api.post<{ text: string }>(`${RS}/${id}/senden`, { mails: p.anzahl.mails })).text, 6000);
    onGeaendert();
  });
  const loeschen = () => aktion(async () => { await api.del(`${RS}/${id}`); onWeg(); });
  /** Sendetermine: weiteren Termin hinzufügen (lokale Zeit aus dem Picker), einen entfernen, alle aufheben */
  const termin = (f: () => Promise<{ text: string }>) => aktion(async () => {
    toast((await f()).text, 6000);
    setK(await api.get<Kopf>(`${RS}/${id}`));
    setSendeZeit('');
    onGeaendert();
  });
  const terminHinzu = (lokal: string) => termin(() => api.post(`${RS}/${id}/termine`, { zeitpunkt: new Date(lokal).toISOString() }));
  const terminWeg = (tid: number) => termin(() => api.del(`${RS}/${id}/termine/${tid}`));
  const termineAufheben = () => termin(() => api.post(`${RS}/${id}/planen`, { zeitpunkt: null }));

  async function hochladen(files: FileList | null) {
    if (!files?.length || !k) return;
    setBusy(true); setError(null);
    try {
      let anhaenge = k.anhaenge;
      for (const f of Array.from(files)) {
        anhaenge = (await api.post<{ anhaenge: Anhang[] }>(`${RS}/${id}/anhaenge`, { dateiname: f.name, data: await dateiLesen(f) })).anhaenge;
      }
      setK((alt) => (alt ? { ...alt, anhaenge } : alt));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); if (datei.current) datei.current.value = ''; }
  }
  /** Bild für den Text: im Browser verkleinern (längste Kante 1600 px, JPEG), hochladen und an der Schreibmarke einfügen */
  async function bildHochladen(files: FileList | null) {
    const f = files?.[0];
    if (!f || !k) return;
    setBusy(true); setError(null);
    try {
      const foto = await fotoVerkleinern(f);
      const anhaenge = (await api.post<{ anhaenge: Anhang[] }>(`${RS}/${id}/anhaenge`, { dateiname: foto.name, data: foto.data })).anhaenge;
      const neu = anhaenge.reduce<Anhang | null>((m, a) => (!m || a.id > m.id ? a : m), null);
      setK((alt) => (alt ? { ...alt, anhaenge } : alt));
      if (neu?.schluessel) editor.current?.bildEinfuegen(neu.id, `${RS}/bild/${neu.schluessel}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); if (bildDatei.current) bildDatei.current.value = ''; }
  }
  /** unzustellbare Adresse ohne Mitglied wieder freigeben, danach neu prüfen */
  async function sperreAufheben(adresse: string, grund: string) {
    setError(null);
    try {
      toast((await api.post<{ text: string }>(`${RS}/sperre-aufheben`, { adresse, grund })).text);
      await pruefen();
    } catch (e) { setError((e as Error).message); }
  }
  /** eigenes HTML setzen (bereinigt gespeichert) bzw. mit null entfernen */
  async function htmlSetzen(html: string | null) {
    setBusy(true); setError(null); setHtmlHinweis(null);
    try {
      const r = await api.put<{ html: string | null; entfernt: string[] }>(`${RS}/${id}/html`, { html });
      setK((alt) => (alt ? { ...alt, html: r.html } : alt));
      setP(null);
      onGeaendert();
      if (r.entfernt.length) setHtmlHinweis(`Beim Hochladen entfernt (in E-Mails nicht erlaubt oder unsicher): ${r.entfernt.join(', ')}.`);
      toast(html == null ? 'Eigenes HTML entfernt – der Editor-Text gilt wieder' : 'Eigenes HTML übernommen');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function htmlHochladen(files: FileList | null) {
    const f = files?.[0];
    if (htmlDatei.current) htmlDatei.current.value = '';
    if (f) await htmlSetzen(await f.text());
  }
  async function anhangWeg(a: Anhang) {
    setError(null);
    try {
      const r = await api.del<{ anhaenge: Anhang[] }>(`${RS}/${id}/anhaenge/${a.id}`);
      setK((alt) => (alt ? { ...alt, anhaenge: r.anhaenge } : alt));
      // stand das Bild im Text, kommt es dort heraus
      if (k && bildIds(k.text).includes(a.id)) setze({ text: bildEntfernen(k.text, a.id) });
    } catch (e) { setError((e as Error).message); }
  }

  const spalten: AnalyticalTableColumnDefinition[] = useMemo(() => [
    { Header: 'Empfänger', accessor: 'namen', minWidth: 180 },
    { Header: 'E-Mail-Adresse', accessor: 'email', minWidth: 200 },
    { Header: 'Anrede', accessor: 'anrede', minWidth: 160 },
    {
      Header: 'Hinweis', id: 'hinweis', minWidth: 180,
      accessor: (r: Record<string, unknown>) => {
        const e = r as unknown as Pruefung['empfaenger'][number];
        return [e.personen > 1 ? `${e.personen} Personen, eine E-Mail` : '', e.weg !== 'EIGEN' ? e.weg_text : ''].filter(Boolean).join(' · ');
      },
      Cell: ({ value }: Cell) => <span title={value}>{value}</span>,
    },
    {
      Header: 'Vorschau', id: 'vorschau', width: 110, disableSortBy: true, disableFilters: true,
      Cell: ({ row }: Cell) => <Link onClick={() => pruefen((row.original as Pruefung['empfaenger'][number]).email)}>anzeigen</Link>,
    },
  ], [k, geaendert]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!k) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const groesse = k.anhaenge.reduce((s, a) => s + a.groesse, 0);
  const imText = new Set(k.html ? [] : bildIds(k.text));
  const termine: Termin[] = k.termine ?? [];

  return (
    <>
      <ObjectHeader title={k.betreff || 'Neues Rundschreiben'} icon="edit"
                    subtitle={`Entwurf · angelegt von ${k.erstellt_von ?? '–'}${k.kopie_von ? ` · Vorlage: Rundschreiben ${k.kopie_von}` : ''}`}
                    status={<><ObjectStatus state="None">Entwurf</ObjectStatus>{k.geplant_am && <ObjectStatus state="Information">terminiert für {zeit(k.geplant_am)}{k.geplant_von ? ` (${k.geplant_von})` : ''}{termine.length > 1 ? ` · ${termine.length} Termine` : ''}</ObjectStatus>}{geaendert && <ObjectStatus state="Critical">nicht gesichert</ObjectStatus>}</>}
                    actions={<ChangeHistoryButton objectType="RUNDSCHREIBEN" objectKey={String(id)} />} />
      <FlexBox wrap="Wrap" style={{ gap: '0.5rem', margin: '0.5rem 0' }}>
        {edit && <>
          <Button design="Emphasized" icon="save" disabled={busy || !geaendert} onClick={() => sichern()}>Sichern</Button>
          <Button icon="email" disabled={busy} onClick={testmail} tooltip="Sendet das Rundschreiben mit den Anhängen nur an deine eigene E-Mail-Adresse">Testmail an mich</Button>
        </>}
        <Button icon="print" disabled={busy} onClick={() => aktion(async () => setAushang(true))} tooltip={AUSHANG_TIPP}>Aushang mit Anmeldeliste</Button>
        {edit && <>
          <Button icon="copy" design="Transparent" disabled={busy} onClick={kopieren}>Kopieren</Button>
          <Button icon="delete" design="Transparent" disabled={busy} onClick={() => setFrage('loeschen')}>Entwurf löschen</Button>
        </>}
      </FlexBox>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ margin: '0.5rem 0' }}>{error}</MessageStrip>}
      {k.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.5rem 0' }}>{k.hinweis}</MessageStrip>}

      <Section title="1. Empfänger wählen">
        <EmpfaengerAuswahl auswahl={k.auswahl} werte={w} edit={edit} onChange={wahl} />
        <CheckBox wrappingType="Normal" disabled={!edit} checked={k.push !== false} onChange={(e) => setze({ push: e.target.checked })}
                  text="Zusätzlich als Push-Nachricht aufs Handy – nach dem Versand an alle erreichten Empfänger mit Portal-Zugang (bei Kindern auch an die Eltern); jeder kann das unter „Benachrichtigungen“ abschalten" />
        <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
          Empfänger sind aktive Mitglieder wie in der Mitgliederliste – Gekündigte (auch vor dem Austrittstag), Ausgetretene und Schnupper-Kontakte nie. Bei Minderjährigen geht die E-Mail an die Eltern
          (Zahler bzw. Kontoinhaber). Über Rollen kommen aktive Benutzer dazu, z. B. externe Hallennutzer: Ist ein Benutzer einem Mitglied
          zugeordnet, zählt er als Mitglied, sonst gilt die Adresse aus seinem Kundenstamm bzw. Benutzerkonto; gesperrte Benutzer nie.
          Rollen sind für Informationen zum Hallen- und Vereinsbetrieb gedacht, nicht für Werbung. Teilen sich mehrere Personen eine Adresse, kommt dort nur eine E-Mail an.
        </Text>
      </Section>

      <Section title="2. Verfassen">
        <FormGrid>
          <FieldBox label="Betreff" required>
            <Input style={{ width: '100%' }} value={k.betreff} readonly={!edit} maxlength={200} onInput={(e) => setze({ betreff: e.target.value })} />
          </FieldBox>
          <FieldBox label="Antworten gehen an (leer = an mich als Absender)">
            <Input style={{ width: '100%' }} type="Email" value={k.antwort_an ?? ''} readonly={!edit} placeholder="z. B. vorstand@…" onInput={(e) => setze({ antwort_an: e.target.value || null })} />
          </FieldBox>
          {!k.html && (
            <FieldBox label="Text" required wide>
              {edit
                ? <FormatEditor label="Text des Rundschreibens" value={k.text} rows={14} onChange={(t) => setze({ text: t })} bilder={bildQuelle(k.anhaenge)} steuerung={editor} />
                : <FormatText text={k.text} bilder={bildQuelle(k.anhaenge)} />}
            </FieldBox>
          )}
        </FormGrid>
        <input ref={htmlDatei} type="file" accept=".html,.htm,text/html" style={{ display: 'none' }} onChange={(e) => htmlHochladen(e.target.files)} />
        {k.html && (
          <>
            <MessageStrip design="Information" hideCloseButton style={{ margin: '0.5rem 0' }}>
              Eigenes HTML ({mb(k.html.length)}): Die E-Mail besteht nur aus diesem HTML, ersetzt werden nur die Platzhalter
              {' '}{Object.keys(w?.platzhalter ?? { Anrede: '', Vorname: '', Nachname: '', Verein: '' }).map((x) => `{${x}}`).join(', ')}.
              {' '}Bilder brauchen eine öffentliche Adresse (https://…); Anhänge gehen als Anhang mit. Vorschau und Testmail zeigen die fertige E-Mail.
            </MessageStrip>
            {htmlHinweis && <MessageStrip design="Critical" onClose={() => setHtmlHinweis(null)} style={{ marginBottom: '0.5rem' }}>{htmlHinweis}</MessageStrip>}
            {/* abgeschottet: keine Skripte, Verknüpfungen öffnen in einem neuen Tab */}
            <iframe title="Eigenes HTML" srcDoc={k.html} sandbox="allow-popups allow-popups-to-escape-sandbox"
                    style={{ width: '100%', height: '28rem', border: '1px solid var(--sapList_BorderColor, #e5e5e5)', borderRadius: '0.25rem', background: '#fff' }} />
            {edit && (
              <FlexBox wrap="Wrap" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
                <Button icon="upload" disabled={busy} onClick={() => htmlDatei.current?.click()}>Anderes HTML hochladen</Button>
                <Button icon="decline" design="Transparent" disabled={busy} onClick={() => htmlSetzen(null)}
                        tooltip="Zurück zum Editor – der Text im Editor ist noch da">Eigenes HTML entfernen</Button>
              </FlexBox>
            )}
          </>
        )}
        {edit && w && !k.html && (
          <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.25rem 0.5rem', marginTop: '0.5rem' }}>
            <Button icon="picture" disabled={busy} onClick={() => bildDatei.current?.click()}
                    tooltip="Bild hochladen und an der Schreibmarke in den Text setzen – wird für die E-Mail verkleinert">Bild einfügen</Button>
            <input ref={bildDatei} type="file" accept="image/jpeg,image/png,image/webp,image/heic,.jpg,.jpeg,.png,.webp" style={{ display: 'none' }} onChange={(e) => bildHochladen(e.target.files)} />
            <Label style={{ marginLeft: '0.5rem' }}>Platzhalter einfügen:</Label>
            {Object.entries(w.platzhalter).map(([name, text]) => (
              <Button key={name} design="Transparent" tooltip={text} onClick={() => editor.current?.einfuegen(`{${name}}`)}>{`{${name}}`}</Button>
            ))}
            <Button icon="upload" design="Transparent" disabled={busy} style={{ marginLeft: 'auto' }} onClick={() => htmlDatei.current?.click()}
                    tooltip="Fertiges HTML (z. B. aus einem Newsletter-Tool) als ganze E-Mail verwenden – Platzhalter wie {Anrede} werden ersetzt">Eigenes HTML hochladen</Button>
          </FlexBox>
        )}
      </Section>

      <Section title="3. Veranstaltungen verlinken" count={(k.veranstaltungen ?? []).length}>
        <VeranstaltungenAuswahl ids={k.veranstaltungen ?? []} karten={k.veranstaltung_karten ?? []} waehlbar={w?.veranstaltungen ?? null}
                                max={w?.veranstaltungen_max ?? 5} portal={w?.portal ?? true} edit={edit} onChange={(ids) => setze({ veranstaltungen: ids })} />
      </Section>

      <Section title="4. Anhänge" count={k.anhaenge.length}
               actions={edit ? <Button icon="attachment" disabled={busy} onClick={() => datei.current?.click()}>Datei anhängen</Button> : undefined}>
        <input ref={datei} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" style={{ display: 'none' }} onChange={(e) => hochladen(e.target.files)} />
        {k.anhaenge.length === 0 ? <Empty>Keine Anhänge</Empty> : k.anhaenge.map((a) => (
          <FlexBox key={a.id} alignItems="Center" style={{ gap: '0.5rem' }}>
            <Link onClick={() => download(`${RS}/${id}/anhaenge/${a.id}`, a.dateiname).catch((e) => setError((e as Error).message))}>{a.dateiname}</Link>
            <Text className="portal-muted portal-small">{mb(a.groesse)}</Text>
            {imText.has(a.id)
              ? <ObjectStatus state="Information">im Text</ObjectStatus>
              : edit && a.schluessel && <Button design="Transparent" icon="picture" tooltip="Bild an der Schreibmarke in den Text setzen statt anhängen" onClick={() => editor.current?.bildEinfuegen(a.id)}>In den Text</Button>}
            {edit && <Button icon="decline" design="Transparent" tooltip={imText.has(a.id) ? 'Bild entfernen (auch aus dem Text)' : 'Anhang entfernen'} onClick={() => anhangWeg(a)} />}
          </FlexBox>
        ))}
        <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
          PDF und Bilder (JPG, PNG), höchstens {w?.anhang_anzahl ?? 10} Dateien und zusammen {mb(w?.anhang_max ?? 5 * 1024 * 1024)} – jetzt {mb(groesse)}. Große Dateien besser verlinken.
          {' '}Bilder „im Text“ erscheinen in der E-Mail an ihrer Stelle und gehen nicht zusätzlich als Anhang mit.
        </Text>
      </Section>

      <Section title="5. Empfänger prüfen und senden"
               actions={<Button icon="group" disabled={busy} onClick={() => pruefen()}>{p ? 'Neu prüfen' : 'Empfänger prüfen'}</Button>}>
        {!p && <Empty>Vor dem Senden die Empfängerliste prüfen: Anzahl, Personen ohne E-Mail-Adresse, gemeinsame Adressen und die Vorschau mit echten Werten.</Empty>}
        {p && (
          <>
            <MessageStrip design={p.anzahl.mails ? 'Information' : 'Critical'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
              <b>{mehrzahl(p.anzahl.mails, 'E-Mail', 'E-Mails')}</b> für {mehrzahl(p.empfaenger.reduce((n, e) => n + e.personen, 0), 'Person', 'Personen')}
              {' · '}{mehrzahl(p.anzahl.ohne_mail, 'Person', 'Personen')} ohne E-Mail-Adresse
              {p.anzahl.unzustellbar ? ` · ${mehrzahl(p.anzahl.unzustellbar, 'unzustellbare Adresse', 'unzustellbare Adressen')} übersprungen` : ''}
              {p.anzahl.dubletten ? ` · ${mehrzahl(p.anzahl.dubletten, 'E-Mail', 'E-Mails')} weniger durch gemeinsame Adressen` : ''}
              {p.anzahl.ausgeschlossen ? ` · ${p.anzahl.ausgeschlossen} ausgeschlossen` : ''}
            </MessageStrip>
            <ResponsiveTable columns={spalten} data={p.empfaenger} visibleRows={Math.min(Math.max(p.empfaenger.length, 1), 12)} filterable sortable
                             noDataText="Kein Empfänger mit E-Mail-Adresse" />
            {p.ohne_mail.length > 0 && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.75rem' }}>
                Ohne E-Mail-Adresse – diese Personen erreicht das Rundschreiben nicht (nach dem Versand als Liste für Brief oder Aushang):
                {' '}{p.ohne_mail.map((o) => `${o.name}${o.grund === 'keine E-Mail-Adresse' ? '' : ` (${o.grund})`}`).join(', ')}
              </MessageStrip>
            )}
            {p.unzustellbar.length > 0 && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.75rem' }}>
                <b>{mehrzahl(p.unzustellbar.length, 'unzustellbare Adresse wird', 'unzustellbare Adressen werden')} übersprungen</b>, bis die E-Mail-Adresse geändert ist:
                <ul style={{ margin: '0.25rem 0 0', paddingLeft: '1.25rem' }}>
                  {p.unzustellbar.map((u) => (
                    <li key={u.email}>
                      {u.namen} ({u.email}) – {u.grund}
                      {u.aufhebbar && darf.senden && <>{' '}<Link onClick={() => setSperre(u.email)}>Sperre aufheben</Link></>}
                    </li>
                  ))}
                </ul>
              </MessageStrip>
            )}
            {p.beispiel && (
              <div style={{ marginTop: '0.75rem' }}>
                <Label>Vorschau für {p.beispiel.namen} ({p.beispiel.an})</Label>
                <div className="portal-section" style={{ padding: '0.75rem 1rem', marginTop: '0.25rem' }}>
                  <Text style={{ display: 'block', fontWeight: 'bold', marginBottom: '0.5rem' }}>Betreff: {p.beispiel.betreff || '(ohne Betreff)'}</Text>
                  {/* die fertige E-Mail, wie sie ankommt (ohne Skripte; Verknüpfungen öffnen in einem neuen Tab) */}
                  <iframe title="Vorschau der E-Mail" srcDoc={p.beispiel.html} sandbox="allow-popups allow-popups-to-escape-sandbox"
                          style={{ width: '100%', height: '32rem', border: '1px solid var(--sapList_BorderColor, #e5e5e5)', borderRadius: '0.25rem', background: '#eef0f2' }} />
                </div>
                {p.bilder_als_anhang && (
                  <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
                    Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – die Mailprogramme der Empfänger können die Bilder im Text
                    {' '}nicht laden. Sie gehen deshalb als Anhang mit; im Text steht ein Hinweis.
                  </MessageStrip>
                )}
              </div>
            )}
            {darf.senden && (
              <FlexBox justifyContent="End" style={{ marginTop: '0.75rem' }}>
                <Button design="Emphasized" icon="paper-plane" disabled={busy || !p.anzahl.mails || !p.mail || !k.betreff.trim() || !(k.html || k.text.trim())} onClick={() => setFrage('senden')}>
                  {`An ${mehrzahl(p.anzahl.mails, 'Adresse', 'Adressen')} senden`}
                </Button>
              </FlexBox>
            )}
            {!darf.senden && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>Senden darf, wer die Berechtigung „Rundschreiben senden“ hat.</Text>}
          </>
        )}
        {darf.senden && (
          <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--sapList_BorderColor, #e5e5e5)' }}>
            {termine.length > 0 && (
              <>
                <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
                  {termine.length === 1
                    ? <>Terminiert: Versand am <b>{zeit(termine[0].zeitpunkt)} Uhr</b>{termine[0].geplant_von ? ` (geplant von ${termine[0].geplant_von})` : ''} – er startet von selbst, spätestens
                      {' '}5 Minuten danach, mit den Empfängern dieses Augenblicks. Bis dahin lässt sich alles ändern.</>
                    : <>{termine.length} Sendetermine: Zu jedem Termin geht das Rundschreiben mit dem Stand und den Empfängern dieses Augenblicks hinaus
                      {' '}(spätestens 5 Minuten danach), jeweils als eigenes Rundschreiben mit Protokoll. Der Entwurf bleibt bis zum letzten Termin änderbar und
                      {' '}wird mit diesem gesendet.</>}
                </MessageStrip>
                <ul style={{ margin: '0 0 0.5rem', paddingLeft: '1.25rem' }}>
                  {termine.map((t, i) => (
                    <li key={t.id}>
                      <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
                        <Text><b>{zeit(t.zeitpunkt)} Uhr</b>{t.geplant_von ? ` · ${t.geplant_von}` : ''}{termine.length > 1 && i === termine.length - 1 ? ' · letzter Termin' : ''}</Text>
                        <Button icon="decline" design="Transparent" disabled={busy} tooltip="Diesen Sendetermin entfernen" accessibleName={`Sendetermin ${zeit(t.zeitpunkt)} entfernen`}
                                onClick={() => terminWeg(t.id)} />
                      </FlexBox>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {(k.termin_kopien?.length ?? 0) > 0 && (
              <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
                Bereits zu Terminen gesendet: {k.termin_kopien!.map((c) => `${zeit(c.gesendet_am)} (Rundschreiben ${c.id})`).join(', ')}
              </Text>
            )}
            <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem' }}>
              <Label>{termine.length ? 'Weiterer Sendetermin:' : 'Oder später senden – Sendedatum:'}</Label>
              <DateTimePicker value={sendeZeit} valueFormat="yyyy-MM-dd'T'HH:mm" displayFormat="dd.MM.yyyy HH:mm" placeholder="TT.MM.JJJJ hh:mm"
                              accessibleName="Sendedatum" onChange={(e) => setSendeZeit(e.detail.value)} />
              <Button icon="date-time" disabled={busy || !sendeZeit || !k.betreff.trim() || !(k.html || k.text.trim())} onClick={() => terminHinzu(sendeZeit)}>
                {termine.length ? 'Termin hinzufügen' : 'Terminieren'}
              </Button>
              {termine.length > 0 && (
                <Button icon="decline" design="Transparent" disabled={busy} onClick={termineAufheben}>
                  {termine.length > 1 ? 'Alle Termine aufheben' : 'Terminierung aufheben'}
                </Button>
              )}
            </FlexBox>
          </div>
        )}
      </Section>

      <ConfirmDialog open={frage === 'senden'} title="Rundschreiben jetzt senden?" confirmText={`An ${mehrzahl(p?.anzahl.mails ?? 0, 'Adresse', 'Adressen')} senden`}
                     text={`„${k.betreff}“ geht an ${mehrzahl(p?.anzahl.mails ?? 0, 'E-Mail-Adresse', 'E-Mail-Adressen')} – jede Person erhält ihre eigene E-Mail.`
                       + `${p?.anzahl.ohne_mail ? ` ${mehrzahl(p.anzahl.ohne_mail, 'Person hat', 'Personen haben')} keine E-Mail-Adresse und wird bzw. werden nicht erreicht.` : ''}`
                       + `${p?.anzahl.unzustellbar ? ` ${mehrzahl(p.anzahl.unzustellbar, 'unzustellbare Adresse wird', 'unzustellbare Adressen werden')} übersprungen.` : ''}`
                       + '\n\nDer Versand läuft im Hintergrund und lässt sich nicht zurückholen. Danach ist das Rundschreiben nicht mehr änderbar.'}
                     onCancel={() => setFrage(null)} onConfirm={() => { setFrage(null); senden(); }} />
      <ConfirmDialog open={sperre !== null} askReason title="Sperre aufheben?" confirmText="Aufheben"
                     text={`An ${sperre ?? ''} gehen wieder Rundschreiben. Bitte kurz begründen (z. B. „Postfach geht wieder“).`}
                     onCancel={() => setSperre(null)} onConfirm={(grund) => { const adresse = sperre!; setSperre(null); sperreAufheben(adresse, grund); }} />
      <ConfirmDialog open={frage === 'loeschen'} danger title="Entwurf löschen?" confirmText="Löschen" text="Der Entwurf wird mit seinen Anhängen gelöscht."
                     onCancel={() => setFrage(null)} onConfirm={() => { setFrage(null); loeschen(); }} />
      {aushang && <AushangDialog id={id} betreff={k.betreff} karten={k.veranstaltung_karten ?? []} onClose={() => setAushang(false)} />}
    </>
  );
}

// ---------------------------------------------------------------- Protokoll eines gesendeten Rundschreibens
function Protokoll({ id, darf, paperless, onGeaendert, onKopie }: {
  id: number; darf: { edit: boolean; senden: boolean }; paperless: boolean; onGeaendert: () => void; onKopie: (id: number) => void;
}) {
  const [k, setK] = useState<Kopf | null>(null);
  const [zeilen, setZeilen] = useState<ProtokollZeile[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [aushang, setAushang] = useState(false);
  const [erneut, setErneut] = useState(false);

  const laden = useCallback(async () => {
    try {
      const [kopf, p] = await Promise.all([api.get<Kopf>(`${RS}/${id}`), api.get<{ zeilen: ProtokollZeile[] }>(`${RS}/${id}/protokoll`)]);
      setK(kopf); setZeilen(p.zeilen);
      return kopf.status;
    } catch (e) { setError((e as Error).message); return null; }
  }, [id]);
  useEffect(() => { laden(); }, [laden]);
  // Fortschritt: solange der Versand läuft, alle zwei Sekunden nachsehen
  const laeuft = k?.status === 'VERSAND';
  useEffect(() => {
    if (!laeuft) return;
    const t = setInterval(async () => { if ((await laden()) !== 'VERSAND') onGeaendert(); }, 2000);
    return () => clearInterval(t);
  }, [laeuft, laden, onGeaendert]);

  const aktion = async (pfad: string, body?: unknown) => {
    setBusy(true); setError(null); setInfo(null);
    try {
      const r = await api.post<{ text: string; warnungen?: string[]; id?: number }>(`${RS}/${id}/${pfad}`, body);
      if (pfad === 'kopieren' && r.id) { onKopie(r.id); return; }
      toast(r.text, 6000);
      if (r.warnungen?.length) setInfo(r.warnungen.join(' · '));
      await laden();
      onGeaendert();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const spalten: AnalyticalTableColumnDefinition[] = useMemo(() => [
    { Header: 'Empfänger', accessor: 'namen', minWidth: 180 },
    { Header: 'E-Mail-Adresse', accessor: 'email', minWidth: 200, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Status', accessor: 'status', width: 170, Cell: ({ value }: Cell) => <ObjectStatus state={ZEILE[value]?.state ?? 'None'}>{ZEILE[value]?.text ?? value}</ObjectStatus> },
    { Header: 'Grund', accessor: 'fehler', minWidth: 180, Cell: ({ value }: Cell) => <span title={value ?? ''}>{value ?? ''}</span> },
    { Header: 'Gesendet', accessor: 'gesendet_am', width: 150, Cell: ({ value }: Cell) => zeit(value) },
    { Header: 'Versuche', accessor: 'versuche', width: 100, hAlign: 'End' },
  ], []);

  if (!k) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const z = k.zaehler;
  const erledigt = z.gesendet + z.fehler;
  const nichtErreicht = z.fehler + z.ohne_mail + z.unzustellbar;
  const ruht = k.status === 'FERTIG' || k.status === 'ANGEHALTEN';
  const sicht = filter ? zeilen.filter((x) => (filter === 'OFFEN' ? x.status === 'OFFEN' || x.status === 'SENDET' : x.status === filter)) : zeilen;

  return (
    <>
      <ObjectHeader title={k.betreff} icon="email" subtitle={`Rundschreiben ${k.id} · gesendet von ${k.gesendet_von ?? '–'}${k.termin_aus ? ` · Sendetermin von Rundschreiben ${k.termin_aus}` : ''}`}
                    status={<ObjectStatus state={z.fehler && k.status === 'FERTIG' ? 'Critical' : STATUS[k.status].state}>{STATUS[k.status].text}{z.fehler && k.status === 'FERTIG' ? ` – ${mehrzahl(z.fehler, 'Fehler', 'Fehler')}` : ''}</ObjectStatus>}
                    actions={<ChangeHistoryButton objectType="RUNDSCHREIBEN" objectKey={String(id)} />}>
        <Attributes>
          <Attribute label="Gesendet am">{zeit(k.gesendet_am)}</Attribute>
          <Attribute label="E-Mails gesendet" strong>{`${z.gesendet} von ${z.gesamt}`}</Attribute>
          <Attribute label="Fehler">{z.fehler ? <ObjectStatus state="Negative">{z.fehler}</ObjectStatus> : '0'}</Attribute>
          <Attribute label="Unzustellbar (übersprungen)">{z.unzustellbar ? <ObjectStatus state="Critical">{z.unzustellbar}</ObjectStatus> : '0'}</Attribute>
          <Attribute label="Ohne E-Mail-Adresse">{z.ohne_mail ? <ObjectStatus state="Critical">{z.ohne_mail}</ObjectStatus> : '0'}</Attribute>
          <Attribute label="Absender">{k.absender ?? 'Absender der Anwendung'}</Attribute>
          <Attribute label="Antworten an">{k.antwort_an ?? k.absender ?? ''}</Attribute>
          <Attribute label="Push-Nachricht">{k.push === false ? 'nein' : 'ja'}</Attribute>
          <Attribute label="Paperless">{k.paperless_id ? `DOKID ${String(k.paperless_id).padStart(6, '0')}` : ''}</Attribute>
        </Attributes>
      </ObjectHeader>
      <FlexBox wrap="Wrap" style={{ gap: '0.5rem', margin: '0.5rem 0' }}>
        {darf.senden && k.status === 'VERSAND' && <Button icon="media-pause" disabled={busy} onClick={() => aktion('anhalten')}>Anhalten</Button>}
        {darf.senden && k.status === 'ANGEHALTEN' && <Button design="Emphasized" icon="media-play" disabled={busy} onClick={() => aktion('fortsetzen')}>Versand fortsetzen</Button>}
        {darf.senden && ruht && nichtErreicht > 0 && <Button icon="synchronize" disabled={busy} onClick={() => setErneut(true)}>Fehlgeschlagene erneut senden</Button>}
        <Button icon="pdf-attachment" onClick={() => setPdf(true)} tooltip="Rundschreiben mit Versandzahlen und Versandprotokoll – als Beleg">Ausdruck</Button>
        <Button icon="print" onClick={() => setAushang(true)} tooltip={AUSHANG_TIPP}>Aushang mit Anmeldeliste</Button>
        {nichtErreicht > 0 && (
          <Button icon="download" tooltip="Nicht per E-Mail Erreichte mit Anschrift – für Brief oder Aushang"
                  onClick={() => download(`${RS}/${id}/nicht-erreicht.csv`, `Rundschreiben_${id}_nicht_erreicht.csv`).catch((e) => setError((e as Error).message))}>Nicht erreicht (CSV)</Button>
        )}
        {darf.senden && paperless && k.status === 'FERTIG' && !k.paperless_id && <Button icon="upload-to-cloud" disabled={busy} onClick={() => aktion('paperless')}>In Paperless ablegen</Button>}
        {darf.edit && <Button icon="copy" design="Transparent" disabled={busy} onClick={() => aktion('kopieren')} tooltip="Als Vorlage für ein neues Rundschreiben kopieren">Als Vorlage</Button>}
      </FlexBox>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ margin: '0.5rem 0' }}>{error}</MessageStrip>}
      {info && <MessageStrip design="Information" onClose={() => setInfo(null)} style={{ margin: '0.5rem 0' }}>{info}</MessageStrip>}
      {k.status === 'ANGEHALTEN' && k.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.5rem 0' }}>{k.hinweis}</MessageStrip>}
      {k.status === 'VERSAND' && (
        <Section title="Versand läuft im Hintergrund">
          <ProgressIndicator value={z.gesamt ? Math.round((erledigt / z.gesamt) * 100) : 0} displayValue={`${erledigt} von ${z.gesamt}`} valueState={z.fehler ? 'Critical' : 'Information'} />
          <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
            Die Seite kann geschlossen werden – der Versand läuft weiter, auch nach einem Neustart des Portals.
          </Text>
        </Section>
      )}

      {(k.veranstaltung_karten ?? []).length > 0 && (
        <Section title="Verlinkte Veranstaltungen" count={(k.veranstaltung_karten ?? []).length}>
          <VeranstaltungenAuswahl ids={k.veranstaltungen ?? []} karten={k.veranstaltung_karten ?? []} waehlbar={null} max={5} portal edit={false} onChange={() => undefined} />
        </Section>
      )}

      <Section title="Versandprotokoll" count={sicht.length} flush
               actions={
                 <Select onChange={(e) => setFilter((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
                   <Option data-k="" selected={filter === ''}>Alle ({zeilen.length})</Option>
                   <Option data-k="GESENDET" selected={filter === 'GESENDET'}>Gesendet ({z.gesendet})</Option>
                   <Option data-k="FEHLER" selected={filter === 'FEHLER'}>Fehler ({z.fehler})</Option>
                   <Option data-k="UNZUSTELLBAR" selected={filter === 'UNZUSTELLBAR'}>Unzustellbar ({z.unzustellbar})</Option>
                   <Option data-k="OHNE_MAIL" selected={filter === 'OHNE_MAIL'}>Ohne E-Mail-Adresse ({z.ohne_mail})</Option>
                   <Option data-k="OFFEN" selected={filter === 'OFFEN'}>Offen ({z.offen})</Option>
                 </Select>
               }>
        <ResponsiveTable columns={spalten} data={sicht} visibleRows={Math.min(Math.max(sicht.length, 1), 15)} filterable sortable noDataText="Keine Einträge" />
      </Section>

      <Section title="Nachricht">
        {k.html
          ? <iframe title="Eigenes HTML" srcDoc={k.html} sandbox="allow-popups allow-popups-to-escape-sandbox"
                    style={{ width: '100%', height: '28rem', border: '1px solid var(--sapList_BorderColor, #e5e5e5)', borderRadius: '0.25rem', background: '#fff' }} />
          : <FormatText text={k.text} bilder={bildQuelle(k.anhaenge)} />}
        {k.anhaenge.some((a) => k.html || !bildIds(k.text).includes(a.id)) && (
          <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.25rem 1rem', marginTop: '0.75rem' }}>
            <Label>Anhänge:</Label>
            {k.anhaenge.filter((a) => k.html || !bildIds(k.text).includes(a.id)).map((a) => <Link key={a.id} onClick={() => download(`${RS}/${id}/anhaenge/${a.id}`, a.dateiname).catch((e) => setError((e as Error).message))}>{a.dateiname}</Link>)}
          </FlexBox>
        )}
      </Section>

      <ConfirmDialog open={erneut} title="Fehlgeschlagene erneut senden?" confirmText="Erneut senden"
                     text={`${mehrzahl(nichtErreicht, 'Person wurde', 'Empfänger wurden')} nicht erreicht (${z.fehler} Fehler, ${z.unzustellbar} unzustellbar, ${z.ohne_mail} ohne E-Mail-Adresse). `
                       + 'Gesendet wird nur an sie – mit der Adresse, die jetzt im Mitgliederstamm steht (berichtigte oder nachgetragene Adressen gelten). Wer das Rundschreiben schon bekommen hat, bekommt es nicht noch einmal; weiterhin unzustellbare Adressen werden übersprungen.'}
                     onCancel={() => setErneut(false)} onConfirm={() => { setErneut(false); aktion('erneut', {}); }} />
      {pdf && <PdfDialog url={`${RS}/${id}/pdf`} title={`Rundschreiben ${id}`} filename={`Rundschreiben_${id}.pdf`} onClose={() => setPdf(false)} />}
      {aushang && <AushangDialog id={id} betreff={k.betreff} karten={k.veranstaltung_karten ?? []} onClose={() => setAushang(false)} />}
    </>
  );
}

// ---------------------------------------------------------------- Aushang mit Anmeldeliste
const AUSHANG_TIPP = 'Inhalt der E-Mail im Vereinslayout mit einer Seite Anmeldeliste je verlinkter Veranstaltung – zum Ausdrucken, Aushängen oder Herunterladen';

/** PDF-Vorschau des Aushangs; mit Veranstaltung mit Anmeldung lassen sich die Online-Zusagen vordrucken */
function AushangDialog({ id, betreff, karten, onClose }: { id: number; betreff: string; karten: Karte[]; onClose: () => void }) {
  const [angemeldete, setAngemeldete] = useState(false);
  const mitAnmeldung = karten.some((k) => !k.abgesagt && k.anmeldung);
  const name = `Aushang_${(betreff || `Rundschreiben_${id}`).replace(/[^\wäöüÄÖÜß-]+/g, '_').slice(0, 60)}.pdf`;
  return (
    <PdfDialog url={`${RS}/${id}/aushang${angemeldete ? '?angemeldete=1' : ''}`} title="Aushang mit Anmeldeliste" filename={name} onClose={onClose}
               actions={mitAnmeldung ? <CheckBox text="Online Angemeldete vordrucken" checked={angemeldete} onChange={(e) => setAngemeldete(e.target.checked)} /> : undefined} />
  );
}
