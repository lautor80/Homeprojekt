import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, FlexBox, Input, List, ListItemStandard, MessageStrip, ObjectStatus, Option, Select, StepInput, Switch, Text, TextArea,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Attribute, Attributes } from '@core/components/Attributes';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { MasterDetail } from '@core/components/MasterDetail';
import { ObjectHeader } from '@core/components/ObjectHeader';
import { download } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { EmpfaengerAuswahl, type Auswahl, type AuswahlWerte } from '../rundschreiben/EmpfaengerAuswahl';
import { ErgebnisListe } from './Ausfuellen';
import { FRAGE_ART_TEXT, STATUS_TEXT, UF, dat, optionenVon, zeit, type Detail, type Frage, type FrageArt, type ListenZeile, type Status, type Umfrage } from './api';
import './umfragen.css';

/**
 * App „Umfragen“ (Mitglieder → Umfragen, Issue 686): links die Umfragen (Entwürfe zuerst), rechts der Entwurf (Allgemein,
 * Empfänger wie im Rundschreiben, Einstellungen, Fragen) bzw. bei gestarteten Umfragen Stand, Ergebnis und Teilnahme.
 */
const STATE: Record<Status, 'None' | 'Information' | 'Positive'> = { ENTWURF: 'None', LAEUFT: 'Information', BEENDET: 'Positive' };
const mehrzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

export function Umfragen() {
  const [params, setParams] = useSearchParams();
  const id = Number(params.get('id')) || null;
  const setId = (n: number | null) => setParams(n ? { id: String(n) } : {});
  const [liste, setListe] = useState<ListenZeile[] | null>(null);
  const [pflege, setPflege] = useState(false);
  const [mail, setMail] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const laden = useCallback(() => api.get<{ liste: ListenZeile[]; pflege: boolean; mail: boolean }>(UF)
    .then((r) => { setListe(r.liste); setPflege(r.pflege); setMail(r.mail); }).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { laden(); }, [laden]);

  async function neu() {
    try { const r = await api.post<{ id: number }>(UF); await laden(); setId(r.id); } catch (e) { setError((e as Error).message); }
  }
  const sel = liste?.find((z) => z.id === id) ?? null;
  return (
    <AppPage title="Umfragen" subtitle="Mitglieder oder Gruppen nach ihrer Meinung fragen – auf Wunsch anonym. Einladung per E-Mail mit persönlichem Link, Antwort auch unter „Meine Umfragen“"
             actions={pflege ? <Button icon="add" design="Emphasized" onClick={neu}>Neue Umfrage</Button> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!mail && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Der Mailversand ist nicht eingerichtet (Administration → Schnittstellen → E-Mail) – Eingeladene finden Umfragen dann nur im Portal unter „Meine Umfragen“.
        </MessageStrip>
      )}
      <MasterDetail
        masterWidth="22rem"
        emptyTitle="Keine Umfrage ausgewählt"
        emptyText={pflege ? 'Links eine Umfrage wählen oder über „Neue Umfrage“ einen Entwurf anlegen.' : 'Links eine Umfrage wählen.'}
        onBack={() => setId(null)}
        master={
          <List onItemClick={(e) => setId(Number((e.detail.item as HTMLElement).dataset.id))} noDataText="Noch keine Umfragen">
            {liste?.map((z) => (
              <ListItemStandard key={z.id} data-id={z.id} type="Active" selected={z.id === id} icon={z.anonym ? 'locked' : 'survey'}
                                description={z.status === 'ENTWURF' ? `Entwurf · ${mehrzahl(z.fragen, 'Frage', 'Fragen')}` : `${z.zaehler.beantwortet} von ${z.zaehler.eingeladen} · bis ${dat(z.frist)}`}
                                additionalText={STATUS_TEXT[z.status]} additionalTextState={STATE[z.status]}>
                {z.titel || '(ohne Titel)'}
              </ListItemStandard>
            ))}
          </List>
        }
        detail={sel ? (
          sel.status === 'ENTWURF'
            ? <Entwurf key={sel.id} id={sel.id} edit={pflege} onGeaendert={laden} onWeg={() => { setId(null); laden(); }} onNeu={(n) => { laden(); setId(n); }} />
            : <Gestartet key={sel.id} id={sel.id} pflege={pflege} onGeaendert={laden} onNeu={(n) => { laden(); setId(n); }} />
        ) : null}
      />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Entwurf

const neueId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const VORLAGE: Record<FrageArt, () => Frage> = {
  EINFACH: () => ({ id: neueId(), art: 'EINFACH', text: '', optionen: ['', ''], pflicht: false }),
  MEHRFACH: () => ({ id: neueId(), art: 'MEHRFACH', text: '', optionen: ['', ''], pflicht: false }),
  SKALA: () => ({ id: neueId(), art: 'SKALA', text: '', optionen: ['gar nicht', 'sehr'], pflicht: false }),
  JANEIN: () => ({ id: neueId(), art: 'JANEIN', text: '', optionen: [], pflicht: false }),
  FREITEXT: () => ({ id: neueId(), art: 'FREITEXT', text: '', optionen: [], pflicht: false }),
};

function Entwurf({ id, edit, onGeaendert, onWeg, onNeu }: { id: number; edit: boolean; onGeaendert: () => void; onWeg: () => void; onNeu: (id: number) => void }) {
  const [u, setU] = useState<Umfrage | null>(null);
  const [startFehler, setStartFehler] = useState<string[]>([]);
  const [w, setW] = useState<AuswahlWerte | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [pruefung, setPruefung] = useState<{ personen: number; mails: number; ohne_mail: { name: string; grund: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [frage, setFrage] = useState<'starten' | 'loeschen' | null>(null);

  const holen = useCallback(() => api.get<Detail>(`${UF}/${id}`).then((d) => { setU(d.umfrage); setStartFehler(d.start_fehler); }).catch((e) => setError((e as Error).message)), [id]);
  useEffect(() => {
    holen();
    if (edit) api.get<AuswahlWerte>(`${UF}/auswahl`).then(setW).catch((e) => setError((e as Error).message));
  }, [holen, edit]);

  const setze = (x: Partial<Umfrage>) => { setU((a) => (a ? { ...a, ...x } : a)); setGeaendert(true); setPruefung(null); };
  const wahl = (x: Partial<Auswahl>) => u && setze({ auswahl: { ...u.auswahl, ...x } });
  const frageSetzen = (i: number, x: Partial<Frage>) => u && setze({ fragen: u.fragen.map((q, j) => (j === i ? { ...q, ...x } : q)) });
  const schieben = (i: number, d: -1 | 1) => {
    if (!u) return;
    const l = [...u.fragen];
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    setze({ fragen: l });
  };

  async function sichern(still = false): Promise<boolean> {
    if (!u || !edit || !geaendert) return true;
    try {
      await api.put(`${UF}/${id}`, {
        titel: u.titel, einleitung: u.einleitung, fragen: u.fragen, auswahl: u.auswahl, anonym: u.anonym, frist: u.frist, mindestzahl: u.mindestzahl,
        ergebnis_teilnehmer: u.ergebnis_teilnehmer, erinnerung: u.erinnerung, aendern: u.aendern,
      });
      setGeaendert(false);
      onGeaendert();
      await holen();
      if (!still) toast('Entwurf gesichert');
      return true;
    } catch (e) { setError((e as Error).message); return false; }
  }
  const aktion = async (f: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { if (await sichern(true)) await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const pruefen = () => aktion(async () => { setPruefung(await api.get(`${UF}/${id}/empfaenger`)); });
  const starten = () => aktion(async () => {
    setFrage(null);
    const r = await api.post<{ text: string }>(`${UF}/${id}/starten`);
    toast(r.text, 6000);
    onGeaendert();
  });
  const loeschen = () => aktion(async () => { setFrage(null); await api.del(`${UF}/${id}`); onWeg(); });
  const kopieren = () => aktion(async () => { onNeu((await api.post<{ id: number }>(`${UF}/${id}/kopieren`)).id); });

  if (!u) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  return (
    <>
      <ObjectHeader title={u.titel || 'Neue Umfrage'} icon="survey" subtitle={`Entwurf · angelegt von ${u.erstellt_von ?? '–'}${u.kopie_von ? ` · Vorlage: Umfrage ${u.kopie_von}` : ''}`}
                    status={<>{u.anonym ? <ObjectStatus state="Information">anonym</ObjectStatus> : <ObjectStatus>namentlich</ObjectStatus>}{geaendert && <ObjectStatus state="Critical">nicht gesichert</ObjectStatus>}</>} />
      {edit && (
        <FlexBox wrap="Wrap" style={{ gap: '0.5rem', margin: '0.5rem 0' }}>
          <Button design="Emphasized" icon="paper-plane" disabled={busy} onClick={() => aktion(async () => { setFrage('starten'); })}>Starten und einladen</Button>
          <Button icon="save" disabled={busy || !geaendert} onClick={() => sichern()}>Sichern</Button>
          <Button icon="copy" design="Transparent" disabled={busy} onClick={kopieren}>Kopieren</Button>
          <Button icon="delete" design="Transparent" disabled={busy} onClick={() => setFrage('loeschen')}>Entwurf löschen</Button>
        </FlexBox>
      )}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ margin: '0.5rem 0' }}>{error}</MessageStrip>}
      {!geaendert && startFehler.length > 0 && (
        <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.5rem 0' }}>Vor dem Start fehlt noch: {startFehler.join(' ')}</MessageStrip>
      )}

      <Section title="1. Allgemein">
        <FormGrid>
          <FieldBox label="Titel" required><Input style={{ width: '100%' }} value={u.titel} readonly={!edit} maxlength={200} onInput={(e) => setze({ titel: e.target.value })} /></FieldBox>
          <FieldBox label="Letzter Tag zum Antworten" required>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={u.frist ?? ''} readonly={!edit} onChange={(e) => setze({ frist: e.detail.value || null })} />
          </FieldBox>
          <FieldBox label="Einleitung (steht oben in der Umfrage und in der Einladung)" wide>
            <TextArea rows={3} growing growingMaxRows={10} value={u.einleitung} readonly={!edit} maxlength={5000} onInput={(e) => setze({ einleitung: e.target.value })} />
          </FieldBox>
        </FormGrid>
      </Section>

      <Section title="2. Empfänger" actions={edit ? <Button icon="group" design="Transparent" disabled={busy} onClick={pruefen}>Empfänger prüfen</Button> : undefined}>
        <EmpfaengerAuswahl auswahl={u.auswahl} werte={w} edit={edit} onChange={wahl} />
        {pruefung && (
          <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.5rem' }}>
            {mehrzahl(pruefung.personen, 'Person', 'Personen')} · {mehrzahl(pruefung.mails, 'E-Mail', 'E-Mails')}
            {pruefung.ohne_mail.length ? ` · ohne E-Mail-Adresse (nur im Portal erreichbar): ${pruefung.ohne_mail.map((o) => o.name).join(', ')}` : ''}
          </MessageStrip>
        )}
        <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
          Wie im Rundschreiben: aktive Mitglieder, bei Minderjährigen geht die Einladung an die Eltern (ein Link je Kind). Teilen sich mehrere Personen eine Adresse,
          kommt eine E-Mail mit einem Link je Person.
        </Text>
      </Section>

      <Section title="3. Einstellungen">
        <div className="tco-uf-fragen">
          <Einstellung an={u.anonym} edit={edit} onChange={(v) => setze({ anonym: v, aendern: v ? false : u.aendern })} titel="Anonym"
                       text="Das Portal merkt sich nur, dass jemand teilgenommen hat (gegen doppelte Antworten) – nicht, was. Antworten ohne Namen und ohne Uhrzeit. Das Ergebnis gibt es erst nach dem Ende." />
          {u.anonym && (
            <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem', paddingLeft: '3.5rem' }}>
              <Text>Ergebnis erst ab</Text>
              <StepInput min={1} max={50} value={u.mindestzahl} readonly={!edit} style={{ width: '8rem' }} onChange={(e) => setze({ mindestzahl: Number(e.target.value) || 5 })} />
              <Text>Antworten zeigen (schützt bei kleinen Gruppen)</Text>
            </FlexBox>
          )}
          <Einstellung an={u.ergebnis_teilnehmer} edit={edit} onChange={(v) => setze({ ergebnis_teilnehmer: v })} titel="Teilnehmer sehen das Ergebnis nach dem Ende"
                       text="Ohne Freitexte – die sieht nur der Vorstand." />
          <Einstellung an={u.erinnerung} edit={edit} onChange={(v) => setze({ erinnerung: v })} titel="Erinnerung 3 Tage vor dem Ende"
                       text="Nur an die, die noch nicht geantwortet haben (E-Mail und Glocke)." />
          <Einstellung an={u.aendern && !u.anonym} edit={edit && !u.anonym} onChange={(v) => setze({ aendern: v })} titel="Antwort bis zum Ende änderbar"
                       text={u.anonym ? 'Nur bei namentlichen Umfragen möglich.' : 'Teilnehmer sehen ihre Antwort und können sie ändern.'} />
        </div>
      </Section>

      <Section title={`4. Fragen (${u.fragen.length})`}>
        <div className="tco-uf-fragen">
          {!u.fragen.length && <Empty>Noch keine Fragen – unten eine Frageart wählen.</Empty>}
          {u.fragen.map((q, i) => (
            <div key={q.id} className="tco-uf-fragen__frage">
              <div className="tco-uf-fragen__kopf">
                <span className="tco-uf-fragen__nr">{i + 1}</span>
                <Select disabled={!edit} style={{ width: '11rem' }} accessibleName="Frageart"
                        onChange={(e) => { const art = (e.detail.selectedOption as HTMLElement).dataset.k as FrageArt; frageSetzen(i, { art, optionen: VORLAGE[art]().optionen.map((o, j) => q.optionen[j] || o) }); }}>
                  {(Object.keys(FRAGE_ART_TEXT) as FrageArt[]).map((a) => <Option key={a} data-k={a} selected={q.art === a}>{FRAGE_ART_TEXT[a]}</Option>)}
                </Select>
                <CheckBox text="Pflicht" checked={q.pflicht} disabled={!edit} onChange={(e) => frageSetzen(i, { pflicht: e.target.checked })} />
                <span style={{ flex: 1 }} />
                {edit && <>
                  <Button icon="navigation-up-arrow" design="Transparent" tooltip="nach oben" disabled={i === 0} onClick={() => schieben(i, -1)} />
                  <Button icon="navigation-down-arrow" design="Transparent" tooltip="nach unten" disabled={i === u.fragen.length - 1} onClick={() => schieben(i, 1)} />
                  <Button icon="delete" design="Transparent" tooltip="Frage löschen" onClick={() => setze({ fragen: u.fragen.filter((_, j) => j !== i) })} />
                </>}
              </div>
              <Input style={{ width: '100%' }} value={q.text} readonly={!edit} maxlength={500} placeholder="Fragetext" onInput={(e) => frageSetzen(i, { text: e.target.value })} />
              {(q.art === 'EINFACH' || q.art === 'MEHRFACH') && (
                <TextArea rows={3} growing growingMaxRows={12} readonly={!edit} value={q.optionen.join('\n')} placeholder="Antwortmöglichkeiten – eine je Zeile"
                          onInput={(e) => frageSetzen(i, { optionen: e.target.value.split('\n').slice(0, 20) })} />
              )}
              {q.art === 'SKALA' && (
                <FlexBox wrap="Wrap" style={{ gap: '0.5rem' }}>
                  <Input value={q.optionen[0] ?? ''} readonly={!edit} maxlength={200} placeholder="1 bedeutet …" onInput={(e) => frageSetzen(i, { optionen: [e.target.value, q.optionen[1] ?? ''] })} />
                  <Input value={q.optionen[1] ?? ''} readonly={!edit} maxlength={200} placeholder="5 bedeutet …" onInput={(e) => frageSetzen(i, { optionen: [q.optionen[0] ?? '', e.target.value] })} />
                </FlexBox>
              )}
              {q.art === 'FREITEXT' && u.anonym && (
                <MessageStrip design="Critical" hideCloseButton>Freitext in anonymer Umfrage: Wer seinen Namen oder Details schreibt, ist erkennbar. Die Umfrage zeigt dazu den Hinweis „Bitte keine Namen nennen“.</MessageStrip>
              )}
              {q.art !== 'FREITEXT' && q.art !== 'EINFACH' && q.art !== 'MEHRFACH' && (
                <Text className="portal-muted portal-small">Antworten: {optionenVon(q).join(' · ')}</Text>
              )}
            </div>
          ))}
          {edit && (
            <div className="tco-uf-fragen__neu">
              {(Object.keys(FRAGE_ART_TEXT) as FrageArt[]).map((a) => (
                <Button key={a} icon="add" disabled={u.fragen.length >= 40} onClick={() => setze({ fragen: [...u.fragen, VORLAGE[a]()] })}>{FRAGE_ART_TEXT[a]}</Button>
              ))}
            </div>
          )}
        </div>
      </Section>

      <ConfirmDialog open={frage === 'starten'} title="Umfrage starten?" confirmText="Starten und einladen" onCancel={() => setFrage(null)} onConfirm={starten}
                     text={`Die Eingeladenen bekommen eine E-Mail mit ihrem persönlichen Link${u.anonym ? '. Die Umfrage ist anonym – das lässt sich danach nicht mehr ändern' : ''}. Fragen und Empfänger sind danach fest.`} />
      <ConfirmDialog open={frage === 'loeschen'} title="Entwurf löschen?" confirmText="Löschen" danger onCancel={() => setFrage(null)} onConfirm={loeschen}
                     text="Der Entwurf wird gelöscht." />
    </>
  );
}

function Einstellung({ an, edit, onChange, titel, text }: { an: boolean; edit: boolean; onChange: (v: boolean) => void; titel: string; text: string }) {
  return (
    <FlexBox alignItems="Start" style={{ gap: '0.75rem' }}>
      <Switch checked={an} disabled={!edit} accessibleName={titel} onChange={(e) => onChange(e.target.checked)} />
      <div><b>{titel}</b><Text className="portal-muted portal-small" style={{ display: 'block' }}>{text}</Text></div>
    </FlexBox>
  );
}

// ---------------------------------------------------------------- gestartet

function Gestartet({ id, pflege, onGeaendert, onNeu }: { id: number; pflege: boolean; onGeaendert: () => void; onNeu: (id: number) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [frage, setFrage] = useState<'beenden' | null>(null);
  const holen = useCallback(() => api.get<Detail>(`${UF}/${id}`).then(setD).catch((e) => setError((e as Error).message)), [id]);
  useEffect(() => { holen(); }, [holen]);
  const aktion = async (f: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const spalten = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    { Header: 'Name', accessor: 'name' },
    { Header: 'E-Mail', accessor: 'email', Cell: ({ value }: Cell) => (value as string | null) ?? '–' },
    { Header: 'Einladung', accessor: 'eingeladen_am', Cell: ({ row }: Cell) => { const t = row.original as Detail['teilnehmer'][number]; return t.fehler
      ? <ObjectStatus state="Critical"><span title={t.fehler}>{t.email ? 'nicht gesendet' : 'nur im Portal'}</span></ObjectStatus>
      : zeit(t.eingeladen_am) || 'wird gesendet'; } },
    ...(d?.umfrage.anonym ? [] : [{ Header: 'Antwort', accessor: 'beantwortet', Cell: ({ row }: Cell) => { const t = row.original as Detail['teilnehmer'][number]; return t.beantwortet
      ? <ObjectStatus state="Positive">{zeit(t.beantwortet_am)}</ObjectStatus> : <ObjectStatus state="None">offen</ObjectStatus>; } }]),
  ], [d?.umfrage.anonym]);

  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const u = d.umfrage, z = d.zaehler, e = d.ergebnis;
  const quote = z.eingeladen ? Math.round((z.beantwortet / z.eingeladen) * 100) : 0;
  return (
    <>
      <ObjectHeader title={u.titel} icon="survey" subtitle={`gestartet ${zeit(u.gestartet_am)} von ${u.gestartet_von ?? '–'}`}
                    status={<><ObjectStatus state={STATE[u.status]}>{STATUS_TEXT[u.status]}</ObjectStatus>{u.anonym ? <ObjectStatus state="Information">anonym</ObjectStatus> : <ObjectStatus>namentlich</ObjectStatus>}</>}>
        <Attributes>
          <Attribute label="Antworten">{z.beantwortet} von {z.eingeladen} ({quote} %)</Attribute>
          <Attribute label={u.status === 'LAEUFT' ? 'Läuft bis' : 'Frist war'}>{dat(u.frist)}</Attribute>
          {z.ohne_mail > 0 && <Attribute label="Ohne E-Mail">{z.ohne_mail} (nur im Portal)</Attribute>}
          {z.fehler > 0 && <Attribute label="Einladung fehlgeschlagen">{z.fehler}</Attribute>}
          {u.erinnert_am && <Attribute label="Erinnert">{zeit(u.erinnert_am)}</Attribute>}
        </Attributes>
      </ObjectHeader>
      <FlexBox wrap="Wrap" style={{ gap: '0.5rem', margin: '0.5rem 0' }}>
        {pflege && u.status === 'LAEUFT' && <Button icon="bell" disabled={busy} onClick={() => aktion(async () => { const r = await api.post<{ text: string; hinweise: string[] }>(`${UF}/${id}/erinnern`); toast([r.text, ...r.hinweise].join(' '), 6000); await holen(); })}>Erinnern</Button>}
        {e?.sicht.sichtbar && <Button icon="excel-attachment" disabled={busy} onClick={() => aktion(() => download(`${UF}/${id}/export`, `Umfrage-${id}.csv`))}>Export für Excel</Button>}
        {pflege && <Button icon="copy" design="Transparent" disabled={busy} onClick={() => aktion(async () => { onNeu((await api.post<{ id: number }>(`${UF}/${id}/kopieren`)).id); })}>Als Vorlage verwenden</Button>}
        {pflege && u.status === 'LAEUFT' && <Button icon="stop" design="Transparent" disabled={busy} onClick={() => setFrage('beenden')}>Vorzeitig beenden</Button>}
      </FlexBox>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ margin: '0.5rem 0' }}>{error}</MessageStrip>}

      <Section title="Ergebnis">
        {!e?.sicht.sichtbar
          ? <MessageStrip design="Information" hideCloseButton>{e?.sicht.grund}</MessageStrip>
          : <ErgebnisListe fragen={e.fragen} />}
      </Section>
      {e && e.einzeln.length > 0 && (
        <Section title="Antworten mit Namen" count={e.einzeln.length} einklappbar>
          <ResponsiveTable data={e.einzeln.map((a) => ({ name: a.name, ...Object.fromEntries(u.fragen.map((q) => [q.id, antwortText(q, a.werte[q.id])])) }))}
                           columns={[{ Header: 'Name', accessor: 'name' }, ...u.fragen.map((q, i) => ({ Header: `${i + 1}. ${q.text}`, accessor: q.id }))]}
                           visibleRows={Math.min(e.einzeln.length, 15)} filterable sortable />
        </Section>
      )}
      <Section title="Teilnahme" count={d.teilnehmer.length} einklappbar>
        {u.anonym && <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>Anonym: Wer schon geantwortet hat, zeigt die Liste bewusst nicht – nur die Zahl oben.</Text>}
        <ResponsiveTable columns={spalten} data={d.teilnehmer} visibleRows={Math.min(Math.max(d.teilnehmer.length, 1), 15)} filterable sortable noDataText="Niemand eingeladen" />
      </Section>
      <ConfirmDialog open={frage === 'beenden'} title="Umfrage vorzeitig beenden?" confirmText="Beenden" danger onCancel={() => setFrage(null)}
                     onConfirm={() => aktion(async () => { setFrage(null); await api.post(`${UF}/${id}/beenden`); onGeaendert(); await holen(); })}
                     text="Danach kann niemand mehr antworten. Das Ergebnis ist dann sichtbar (bei anonymen Umfragen ab der Mindestzahl)." />
    </>
  );
}

function antwortText(q: Frage, v: unknown): string {
  if (v == null) return '';
  if (q.art === 'FREITEXT' || q.art === 'SKALA') return String(v);
  const o = optionenVon(q);
  return (Array.isArray(v) ? v : [v]).map((x) => o[Number(x)] ?? '').join(', ');
}
