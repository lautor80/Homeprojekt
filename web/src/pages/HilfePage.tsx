import { useMemo, useRef, useState } from 'react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as CellInstance } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, Dialog, Icon, Input, Link, MessageStrip, MultiComboBox, MultiComboBoxItem,
  ObjectStatus, Option, Select, Tab, TabContainer, Text, Title,
} from '@ui5/webcomponents-react';
import { AppPage } from '../components/AppPage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FussLeiste } from '../components/DialogFuss';
import { FieldBox, FormGrid, TextField } from '../components/FormFields';
import { AnleitungDialog, AnleitungKnopf, inhaltText, VideoDialog } from '../components/HilfeVideos';
import { ResponsiveTable } from '../components/ResponsiveTable';
import { IconAktionen, iconSpalte } from '../components/IconAktionen';
import { fmtDateTime } from '../components/ChangeHistory';
import { AblageFlaeche, type AblageZiel } from '../ablage';
import { api, qs } from '../api';
import { heute } from '../datum';
import { toast } from '../toast';
import { useHilfe } from '../hilfeKontext';
import { useCan, useSession } from '../session';
import { enabledModules } from '../modules';
import { navAufbauen } from '../shell/nav';
import { NeuigkeitZeile } from '../shell/NeuigkeitenDialog';
import { HilfeZeile, nachMonat } from '../components/HilfeListe';
import { Section } from '../components/Section';
import { datumLang } from '../versionen';
import { appsAusNav, appsVorschlagen, groesseMb, istDokument, neuigkeitenBilden, neuigkeitPdfUrl, type AppEintrag, type HilfeArt, type HilfeVideo, type Neuigkeit } from '../hilfe';
import { DIALOG_BREITE } from '../geraet';
import { handbuchPdfUrl, handbuchPfad } from '../handbuch';
import { PdfDialog } from '../components/PdfDialog';

const P_PFLEGEN = 'core.hilfe:edit';

/**
 * App „Hilfe und Videos“ (/hilfe, für jeden Angemeldeten): Erklärvideos nach App und alle Neuigkeiten.
 * Dieselbe Seite pflegt beides unter Administration → Einstellungen → Hilfe und Neuigkeiten (/admin/hilfe, core.hilfe:edit).
 * Regeln in ../hilfe.ts, Daten aus ../hilfeKontext.tsx.
 */
export function HilfePage() {
  const hilfe = useHilfe();
  const navigate = useNavigate();
  const [video, setVideo] = useState<{ liste: HilfeVideo[]; start?: number } | null>(null);
  const [suche, setSuche] = useState('');
  const [handbuchPdf, setHandbuchPdf] = useState(false);
  if (!hilfe) return null;
  const s = suche.trim().toLowerCase();
  const passt = (t: string) => !s || t.toLowerCase().includes(s);
  const sucheIn = (liste: HilfeVideo[]) => liste.filter((v) => passt(`${v.titel} ${v.beschreibung} ${v.pfade.map(hilfe.appText).join(' ')}`));
  const gruppen = nachApp(sucheIn(hilfe.videos), hilfe.apps, 'Allgemein');
  // Vereinsdokumente (Satzung, Ordnungen, Protokolle): eigener Bereich, gleiche Sichtbarkeit wie die Hilfe
  const dokGruppen = nachApp(sucheIn(hilfe.dokumente), hilfe.apps, 'Für alle');
  const neu = new Set(hilfe.neu.map((n) => n.schluessel));
  const neuigkeiten = hilfe.neuigkeiten.filter((n) => passt(`${n.titel} ${n.text} ${n.modul ?? ''}`)).slice(0, 60);

  return (
    <AppPage title="Hilfe und Videos" subtitle="Handbuch und Erklärvideos zu deinen Apps, Vereinsdokumente und was es Neues im Portal gibt"
             actions={<Input placeholder="Suchen" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} style={{ width: '14rem' }} />}>
      {hilfe.handbuch && (
        <Section title="Anwenderhandbuch" count={hilfe.handbuch.kapitel.length}
                 actions={<><Button icon="course-book" design="Emphasized" onClick={() => navigate(handbuchPfad())}>Handbuch öffnen</Button>
                   <Button icon="pdf-attachment" onClick={() => setHandbuchPdf(true)}>Als PDF</Button></>}>
          <div className="portal-hb__start" data-bereich="handbuch">
            <span>Schritt für Schritt durch das Portal: {hilfe.handbuch.kapitel.length === 1 ? 'ein Kapitel' : `${hilfe.handbuch.kapitel.length} Kapitel`} zu deinen Apps. In jeder App öffnet der Knopf „Hilfe“ das passende Kapitel.</span>
            {hilfe.handbuch.kapitel.filter((k) => passt(`${k.titel} ${k.abschnitte.join(' ')}`)).slice(0, s ? 12 : 0)
              .map((k) => <Button key={k.id} design="Transparent" icon="document-text" onClick={() => navigate(handbuchPfad(k.id))}>{k.titel}</Button>)}
          </div>
        </Section>
      )}
      {(hilfe.dokumente.length > 0) && (
        <div data-bereich="vereinsdokumente">
          <Title level="H4" style={{ margin: '0.5rem 0' }}>Vereinsdokumente</Title>
          {!dokGruppen.length && <MessageStrip hideCloseButton>Kein Vereinsdokument passt zur Suche.</MessageStrip>}
          <Kacheln gruppen={dokGruppen} onVideo={setVideo} />
        </div>
      )}
      <Title level="H4" style={{ margin: hilfe.dokumente.length ? '1.25rem 0 0.5rem' : '0.5rem 0' }}>Erklärvideos und Anleitungen</Title>
      {!gruppen.length && <MessageStrip hideCloseButton>{s ? 'Kein Video passt zur Suche.' : 'Zu deinen Apps gibt es noch keine Erklärvideos oder Anleitungen.'}</MessageStrip>}
      <Kacheln gruppen={gruppen} onVideo={setVideo} />
      <Title level="H4" style={{ margin: '1.25rem 0 0.5rem' }}>Neuigkeiten</Title>
      {!neuigkeiten.length && <MessageStrip hideCloseButton>Zurzeit gibt es keine Neuigkeiten.</MessageStrip>}
      {/* wie die Liste des Vereinskalenders: je Monat ein Abschnitt, neueste zuerst */}
      {nachMonat(neuigkeiten, (n) => n.datum).map(([monat, liste]) => (
        <Section key={monat} title={monat} count={liste.length} flush>
          <div className="portal-hl__liste">
            {liste.map((n) => {
              const zurApp = hilfe.videosZurSeite(n.pfad);
              return <NeuigkeitZeile key={n.schluessel} n={n} neu={neu.has(n.schluessel)} hatVideo={zurApp.length > 0}
                                     onApp={(p) => navigate(p)} onVideo={() => setVideo({ liste: zurApp })} />;
            })}
          </div>
        </Section>
      ))}
      {video && <VideoDialog videos={video.liste} start={video.start} onClose={() => setVideo(null)} />}
      {handbuchPdf && hilfe.handbuch && <PdfDialog url={handbuchPdfUrl(hilfe.handbuch.kapitel)} title="Anwenderhandbuch" filename="Anwenderhandbuch.pdf" onClose={() => setHandbuchPdf(false)} />}
    </AppPage>
  );
}

interface KachelGruppe { titel: string; pfad: string; videos: HilfeVideo[] }

/** nach App gruppiert, in der Reihenfolge des Menüs; Einträge ohne App zuerst (ohneApp = Überschrift dafür) */
function nachApp(videos: HilfeVideo[], apps: AppEintrag[], ohneApp: string): KachelGruppe[] {
  return [
    { titel: ohneApp, pfad: '', videos: videos.filter((v) => !v.pfade.length) },
    ...apps.map((a) => ({ titel: a.text, pfad: a.pfad, videos: videos.filter((v) => v.pfade.includes(a.pfad)) })),
  ].filter((g) => g.videos.length);
}

/** je App ein Abschnitt mit Zeilen im Format des Vereinskalenders: Stand (Datum), Titel, Beschreibung, Knöpfe für Video und PDF */
function Kacheln({ gruppen, onVideo }: { gruppen: KachelGruppe[]; onVideo: (v: { liste: HilfeVideo[]; start?: number }) => void }) {
  return (
    <>
      {gruppen.map((g) => (
        <Section key={g.pfad || 'allgemein'} title={g.titel} count={g.videos.length} flush>
          <div className="portal-hl__liste">
            {g.videos.map((v) => {
              const dok = istDokument(v);
              const beschreibung = v.beschreibung.split('\n')[0];
              return (
                <HilfeZeile key={v.id} id={v.id} datum={v.geaendert_am} datumTitel={v.geaendert_am ? `Stand ${fmtDateTime(v.geaendert_am)}` : undefined}
                            titel={v.titel}
                            info={<>
                              <span><Icon name={v.datei ? 'play' : dok ? 'document' : 'pdf-attachment'} className="portal-hl__ico" />{dok ? 'Dokument (PDF)' : inhaltText(v)}</span>
                              {v.datei && v.groesse > 0 && <span>{groesseMb(v.groesse)}</span>}
                            </>}
                            text={beschreibung || undefined}
                            aktionen={<>
                              {v.datei && <Button icon="play" design="Emphasized" onClick={() => onVideo({ liste: g.videos.filter((x) => x.datei), start: v.id })}>Video ansehen</Button>}
                              <AnleitungKnopf v={v} text={dok ? 'Öffnen (PDF)' : 'Anleitung (PDF)'} />
                            </>} />
              );
            })}
          </div>
        </Section>
      ))}
    </>
  );
}

/** Pflege (Administration → Einstellungen → Hilfe und Neuigkeiten): Videos hochladen und zuordnen, Neuigkeiten schreiben */
export function HilfePflegePage() {
  const hilfe = useHilfe();
  const { me } = useSession();
  const can = useCan();
  const [tab, setTab] = useState<'videos' | 'neuigkeiten'>('videos');
  // zur Auswahl stehen alle Apps des Portals – nicht nur die eigenen
  const alleApps = useMemo(() => appsAusNav(navAufbauen(enabledModules(me.modules), () => true)), [me.modules]);
  if (!hilfe?.daten) return null;
  const darf = can(P_PFLEGEN);
  return (
    <AppPage title="Hilfe und Neuigkeiten" subtitle="Erklärvideos den Apps zuordnen und über Neues informieren – sichtbar für alle, die die App haben">
      <TabContainer tabLayout="Inline" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key as typeof tab)} style={{ marginBottom: '1rem' }}>
        <Tab data-key="videos" text={`Erklärvideos und Dokumente (${hilfe.daten.videos.length})`} selected={tab === 'videos'} />
        <Tab data-key="neuigkeiten" text="Neuigkeiten" selected={tab === 'neuigkeiten'} />
      </TabContainer>
      {tab === 'videos' ? <VideosPflege apps={alleApps} darf={darf} /> : <NeuigkeitenPflege apps={alleApps} darf={darf} />}
    </AppPage>
  );
}

const appName = (apps: AppEintrag[], pfad: string) => {
  const a = apps.find((x) => x.pfad === pfad);
  return a ? (a.gruppe ? `${a.gruppe} › ${a.text}` : a.text) : pfad;
};

interface VideoForm { id?: number; art: HilfeArt; titel: string; beschreibung: string; pfade: string[]; reihenfolge: number; datei: File | null; pdf: File | null; pdfDa?: boolean; videoDa?: boolean }

/** Ergebnis eines Uploads (POST /api/hilfe/dateien) */
interface UploadErgebnis { id: number; titel: string; aktion: 'neu' | 'ersetzt' | 'ergaenzt'; doppelte: number; text: string }
const ARTEN: HilfeArt[] = ['hilfe', 'dokument'];
const ART_TEXT: Record<HilfeArt, string> = { hilfe: 'Hilfe zu Apps', dokument: 'Vereinsdokument' };
const ANNEHMEN = '.mp4,.m4v,.webm,.mov,.pdf,video/mp4,video/webm,video/quicktime,application/pdf';

function VideosPflege({ apps, darf }: { apps: AppEintrag[]; darf: boolean }) {
  const hilfe = useHilfe()!;
  const [form, setForm] = useState<VideoForm | null>(null);
  const [loeschen, setLoeschen] = useState<HilfeVideo | null>(null);
  const [abspielen, setAbspielen] = useState<HilfeVideo | null>(null);
  const [pdfWeg, setPdfWeg] = useState<HilfeVideo | null>(null);
  const [pdfZeigen, setPdfZeigen] = useState<HilfeVideo | null>(null);
  const [busy, setBusy] = useState(false);
  const [fortschritt, setFortschritt] = useState<string | null>(null);
  const [protokoll, setProtokoll] = useState<{ text: string; fehler?: boolean }[]>([]);
  const zuordnung = useRef(Promise.resolve());
  // Massenupload: neue Einträge als Hilfe oder als Vereinsdokument anlegen
  const [uploadArt, setUploadArt] = useState<HilfeArt>('hilfe');
  const videos = hilfe.daten!.videos;

  async function sichern() {
    if (!form) return;
    setBusy(true);
    try {
      const daten = { titel: form.titel, beschreibung: form.beschreibung, pfade: form.pfade, reihenfolge: form.reihenfolge, art: form.art };
      const id = form.id ?? (await api.post<{ id: number }>('/api/hilfe/videos', daten)).id;
      if (form.id) await api.put(`/api/hilfe/videos/${id}`, daten);
      if (form.datei) await api.datei(`/api/hilfe/videos/${id}/datei`, form.datei, 'PUT');
      if (form.pdf) await api.datei(`/api/hilfe/videos/${id}/anleitung`, form.pdf, 'PUT');
      toast(form.datei || form.pdf ? 'Hochgeladen.' : 'Gesichert.');
      setForm(null);
      await hilfe.neuLaden();
    } catch (e) { toast((e as Error).message, 6000); } finally { setBusy(false); }
  }

  /** Massenupload: Datei für Datei; der Server ordnet über den Dateinamen zu (neue Version, Video + PDF, neu) */
  async function hochladen(files: File[]): Promise<string> {
    const liste: { text: string; fehler?: boolean }[] = [];
    let ok = 0;
    try {
      for (const [i, f] of files.entries()) {
        setFortschritt(`Lädt hoch: ${i + 1} von ${files.length} – ${f.name} (${groesseMb(f.size)})`);
        try {
          const pfade = appsVorschlagen(f.name, apps).join(',');
          const r = await api.datei<UploadErgebnis>(`/api/hilfe/dateien${qs({ pfade, art: uploadArt })}`, f);
          liste.push({ text: r.text }); ok++;
        } catch (e) { liste.push({ text: `${f.name}: ${(e as Error).message}`, fehler: true }); }
        setProtokoll([...liste]);
      }
    } finally {
      setFortschritt(null);
      await hilfe.neuLaden();
    }
    return `${ok} von ${files.length} Dateien hochgeladen${ok < files.length ? ' – Fehler siehe Liste' : ''}. Apps jetzt in der Tabelle zuordnen.`;
  }

  /** Apps direkt in der Tabelle zuordnen – nacheinander gesichert, damit schnelle Klicks sich nicht überholen */
  function appsSetzen(v: HilfeVideo, pfade: string[]) {
    zuordnung.current = zuordnung.current.then(async () => {
      try {
        await api.put(`/api/hilfe/videos/${v.id}`, { titel: v.titel, beschreibung: v.beschreibung, pfade, reihenfolge: v.reihenfolge, art: v.art ?? 'hilfe' });
        await hilfe.neuLaden();
      } catch (e) { toast((e as Error).message, 6000); }
    });
  }

  /** Bereich umstellen: Hilfe zu Apps oder Vereinsdokument (eigener Bereich in „Hilfe und Videos“) */
  function artSetzen(v: HilfeVideo, art: HilfeArt) {
    zuordnung.current = zuordnung.current.then(async () => {
      try {
        await api.put(`/api/hilfe/videos/${v.id}`, { titel: v.titel, beschreibung: v.beschreibung, pfade: v.pfade, reihenfolge: v.reihenfolge, art });
        await hilfe.neuLaden();
      } catch (e) { toast((e as Error).message, 6000); }
    });
  }

  /** einzelnen Eintrag aus- oder einblenden – ohne zu löschen; ausgeblendet sieht ihn nur noch die Pflege */
  function ausblenden(v: HilfeVideo, aus: boolean) {
    zuordnung.current = zuordnung.current.then(async () => {
      try {
        const r = await api.put<{ text: string }>(`/api/hilfe/videos/${v.id}/ausgeblendet`, { ausgeblendet: aus });
        toast(r.text);
        await hilfe.neuLaden();
      } catch (e) { toast((e as Error).message, 6000); }
    });
  }

  const ziel: AblageZiel = { titel: 'Hilfe und Neuigkeiten', annehmen: hochladen };
  const spalten = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    {
      Header: 'Titel', accessor: 'titel', id: 'titel', minWidth: 170,
      Cell: ({ row }: CellInstance) => (
        <span style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={row.original.ausgeblendet ? { opacity: 0.6 } : undefined}>{row.original.titel}</span>
          {row.original.ausgeblendet && <ObjectStatus state="Critical">ausgeblendet</ObjectStatus>}
          {!row.original.datei && !row.original.pdf && <ObjectStatus state="Critical">ohne Datei</ObjectStatus>}
        </span>
      ),
    },
    {
      Header: 'Bereich', id: 'art', minWidth: 170,
      accessor: (v: Record<string, any>) => ART_TEXT[(v.art as HilfeArt) ?? 'hilfe'],
      Cell: ({ row }: CellInstance) => {
        const v = row.original as HilfeVideo;
        if (!darf) return ART_TEXT[v.art ?? 'hilfe'];
        return (
          <Select style={{ width: '100%' }} accessibleName={`Bereich von ${v.titel}`}
                  onChange={(e) => artSetzen(v, e.detail.selectedOption.dataset.art as HilfeArt)}>
            {ARTEN.map((a) => <Option key={a} data-art={a} selected={(v.art ?? 'hilfe') === a}>{ART_TEXT[a]}</Option>)}
          </Select>
        );
      },
    },
    {
      Header: 'Apps (leer = für alle)', id: 'apps', minWidth: 230,
      accessor: (v: Record<string, any>) => (v.pfade.length ? (v.pfade as string[]).map((p) => appName(apps, p)).join(', ') : 'für alle'),
      Cell: ({ row }: CellInstance) => {
        const v = row.original as HilfeVideo;
        if (!darf) return v.pfade.length ? v.pfade.map((p) => appName(apps, p)).join(', ') : 'für alle';
        return (
          <MultiComboBox data-kein-autofill style={{ width: '100%' }} filter="Contains" placeholder="für alle" accessibleName={`Apps zu ${v.titel}`}
                         onSelectionChange={(e) => appsSetzen(v, e.detail.items.map((i) => i.dataset.pfad!))}>
            {apps.map((a) => <MultiComboBoxItem key={a.pfad} data-pfad={a.pfad} text={a.text} additionalText={a.gruppe} selected={v.pfade.includes(a.pfad)} />)}
          </MultiComboBox>
        );
      },
    },
    { Header: 'Video', id: 'video', minWidth: 140, accessor: (v: Record<string, any>) => (v.datei ? `${v.dateiname} · ${groesseMb(v.groesse)}` : '') },
    { Header: 'Anleitung (PDF)', id: 'pdf', minWidth: 140, accessor: (v: Record<string, any>) => (v.pdf ? `${v.anleitung_name || 'Anleitung.pdf'} · ${groesseMb(v.anleitung_groesse ?? 0)}` : '') },
    { Header: 'Geändert', id: 'geaendert', width: 150, accessor: (v: Record<string, any>) => (v.geaendert_am ? fmtDateTime(v.geaendert_am) : '') },
    {
      Header: '', id: 'aktionen', width: iconSpalte(darf ? 6 : 2), minWidth: iconSpalte(darf ? 6 : 2), disableSortBy: true, disableFilters: true,
      Cell: ({ row }: CellInstance) => {
        const v = row.original as HilfeVideo;
        return (
          <IconAktionen items={[
            { icon: 'play', text: 'Video ansehen', hidden: !v.datei, onClick: () => setAbspielen(v) },
            { icon: 'pdf-attachment', text: 'Anleitung öffnen', hidden: !v.pdf, onClick: () => setPdfZeigen(v) },
            { icon: 'edit', text: 'Bearbeiten (Titel, Beschreibung, Dateien)', hidden: !darf,
              onClick: () => setForm({ id: v.id, art: v.art ?? 'hilfe', titel: v.titel, beschreibung: v.beschreibung, pfade: v.pfade, reihenfolge: v.reihenfolge, datei: null, pdf: null, pdfDa: v.pdf, videoDa: v.datei }) },
            { icon: v.ausgeblendet ? 'show' : 'hide', text: v.ausgeblendet ? 'Wieder einblenden' : 'Ausblenden (nur noch hier sichtbar)', hidden: !darf,
              onClick: () => ausblenden(v, !v.ausgeblendet) },
            { icon: 'decline', text: 'Anleitung entfernen (Video bleibt)', hidden: !darf || !v.pdf, onClick: () => setPdfWeg(v) },
            { icon: 'delete', text: 'Löschen', hidden: !darf, onClick: () => setLoeschen(v) },
          ]} />
        );
      },
    },
  ], [apps, darf]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Mehrere Videos und PDF-Anleitungen auf einmal hierher ziehen. Gleicher Dateiname = neue Version (die alte wird ersetzt),
        gleicher Name als Video und PDF = ein Eintrag mit Video und Anleitung. Apps danach direkt in der Tabelle zuordnen – ohne App sehen alle
        den Eintrag, sonst alle mit einer dieser Apps (Knopf „Hilfe“ in der App). Satzung, Ordnungen und Protokolle als „Vereinsdokument“ – sie stehen
        in „Hilfe und Videos“ in einem eigenen Bereich (gleiche Sichtbarkeit) und nicht am Knopf „Hilfe“ der Apps. Videos am besten als MP4 (höchstens 200 MB), PDFs höchstens 30 MB.
      </MessageStrip>
      {darf && (
        <div style={{ marginBottom: '0.75rem' }}>
          <AblageFlaeche ziel={ziel} accept={ANNEHMEN} deaktiviert={!!fortschritt} groesse="Dot" titel="Videos und PDFs hier ablegen"
                         text="Mehrere Dateien hierher ziehen oder klicken zum Auswählen (MP4, WebM, MOV, PDF)" />
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <Button icon="add" onClick={() => setForm({ art: uploadArt, titel: '', beschreibung: '', pfade: [], reihenfolge: 0, datei: null, pdf: null })}>Einzeln hinzufügen</Button>
            <Select accessibleName="Neue Einträge anlegen als" style={{ width: '16rem' }} data-upload-art
                    onChange={(e) => setUploadArt(e.detail.selectedOption.dataset.art as HilfeArt)}>
              {ARTEN.map((a) => <Option key={a} data-art={a} selected={uploadArt === a}>Neu als: {ART_TEXT[a]}</Option>)}
            </Select>
          </div>
        </div>
      )}
      {fortschritt && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fortschritt}</MessageStrip>}
      {protokoll.length > 0 && !fortschritt && (
        <MessageStrip design={protokoll.some((p) => p.fehler) ? 'Critical' : 'Positive'} style={{ marginBottom: '0.75rem' }} onClose={() => setProtokoll([])}>
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>{protokoll.map((p, i) => <li key={i} style={p.fehler ? { fontWeight: 'bold' } : undefined}>{p.text}</li>)}</ul>
        </MessageStrip>
      )}
      <ResponsiveTable columns={spalten} data={videos} noDataText="Noch keine Erklärvideos oder Anleitungen." ansichtId="hilfe-eintraege" />
      {form && (
        <Dialog open headerText={form.id ? 'Eintrag bearbeiten' : 'Video oder PDF hinzufügen'} onClose={() => setForm(null)} style={{ width: DIALOG_BREITE.M }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || !form.titel.trim() || (!form.id && !form.datei && !form.pdf)} onClick={sichern}>{busy ? 'Lädt hoch …' : 'Sichern'}</Button>
                  <Button onClick={() => setForm(null)}>Abbrechen</Button>
                </>} />}>
          <FormGrid columns={1}>
            <TextField label="Titel" required value={form.titel} onChange={(titel) => setForm({ ...form, titel })} placeholder="z. B. Platz buchen in 1 Minute" />
            <TextField label="Beschreibung" multiline value={form.beschreibung} onChange={(beschreibung) => setForm({ ...form, beschreibung })} />
            <FieldBox label="Bereich">
              <Select style={{ width: '100%' }} onChange={(e) => setForm({ ...form, art: e.detail.selectedOption.dataset.art as HilfeArt })}>
                {ARTEN.map((a) => <Option key={a} data-art={a} selected={form.art === a}>{ART_TEXT[a]}</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Apps (leer = für alle)">
              <MultiComboBox data-kein-autofill style={{ width: '100%' }} filter="Contains"
                             onSelectionChange={(e) => setForm({ ...form, pfade: e.detail.items.map((i) => i.dataset.pfad!) })}>
                {apps.map((a) => <MultiComboBoxItem key={a.pfad} data-pfad={a.pfad} text={a.text} additionalText={a.gruppe} selected={form.pfade.includes(a.pfad)} />)}
              </MultiComboBox>
            </FieldBox>
            <FieldBox label="Reihenfolge (kleinere zuerst)">
              <Input type="Number" value={String(form.reihenfolge)} onInput={(e) => setForm({ ...form, reihenfolge: Number(e.target.value) || 0 })} style={{ width: '8rem' }} />
            </FieldBox>
            <FieldBox label={form.videoDa ? 'Neues Video (leer = bisheriges behalten)' : 'Videodatei'}>
              <DateiFeld datei={form.datei} accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov" text="Video hierher ziehen oder klicken"
                         onDatei={(datei) => setForm((f) => (f ? { ...f, datei, titel: f.titel || titelAusDatei(datei.name) } : f))} />
            </FieldBox>
            <FieldBox label={form.pdfDa ? 'Neue Anleitung als PDF (leer = bisherige behalten)' : 'Anleitung als PDF (optional)'}>
              <DateiFeld datei={form.pdf} accept="application/pdf,.pdf" text="PDF hierher ziehen oder klicken"
                         onDatei={(pdf) => setForm((f) => (f ? { ...f, pdf, titel: f.titel || titelAusDatei(pdf.name) } : f))} />
            </FieldBox>
            {!form.id && <Text className="portal-muted">Video oder PDF – mindestens eins von beiden.</Text>}
          </FormGrid>
        </Dialog>
      )}
      <ConfirmDialog open={!!loeschen} title="Eintrag löschen" danger confirmText="Löschen" text={`„${loeschen?.titel}“ wird mit Video und Anleitung gelöscht.`}
                     onCancel={() => setLoeschen(null)}
                     onConfirm={async () => {
                       const v = loeschen!; setLoeschen(null);
                       try { toast((await api.del<{ text: string }>(`/api/hilfe/videos/${v.id}`)).text); await hilfe.neuLaden(); } catch (e) { toast((e as Error).message, 6000); }
                     }} />
      {pdfZeigen && <AnleitungDialog v={pdfZeigen} onClose={() => setPdfZeigen(null)} />}
      <ConfirmDialog open={!!pdfWeg} title="Anleitung entfernen" danger confirmText="Entfernen" text={`Die Anleitung (PDF) zu „${pdfWeg?.titel}“ wird entfernt, das Video bleibt.`}
                     onCancel={() => setPdfWeg(null)}
                     onConfirm={async () => {
                       const v = pdfWeg!; setPdfWeg(null);
                       try { toast((await api.del<{ text: string }>(`/api/hilfe/videos/${v.id}/anleitung`)).text); await hilfe.neuLaden(); } catch (e) { toast((e as Error).message, 6000); }
                     }} />
      {abspielen && <VideoDialog videos={[abspielen]} onClose={() => setAbspielen(null)} />}
    </>
  );
}

/** Titelvorschlag aus dem Dateinamen (wie der Server beim Massenupload) */
const titelAusDatei = (name: string) => name.replace(/\.[^.]*$/, '').replace(/[_\s]+/g, ' ').trim().replace(/^TCO\s+/i, '').replace(/Erklaer/g, 'Erklär');

/** Eine Datei für ein Formularfeld: hineinziehen oder klicken (gemeinsames Ablagefeld, ../ablage.tsx) */
function DateiFeld({ datei, accept, text, onDatei }: { datei: File | null; accept: string; text: string; onDatei: (f: File) => void }) {
  return (
    <>
      <AblageFlaeche kompakt multiple={false} accept={accept} text={text}
                     ziel={{ titel: 'diesem Feld', annehmen: (f) => { onDatei(f[0]); return `${f[0].name} übernommen – mit „Sichern“ hochladen.`; } }} />
      {datei && <Text className="portal-muted">{datei.name} · {groesseMb(datei.size)}</Text>}
    </>
  );
}

interface NeuForm { id?: number; titel: string; text: string; pfad: string; datum: string; ausgeblendet: boolean; pdf: File | null; pdfDa?: boolean }

function NeuigkeitenPflege({ apps, darf }: { apps: AppEintrag[]; darf: boolean }) {
  const hilfe = useHilfe()!;
  const [form, setForm] = useState<NeuForm | null>(null);
  const [appText, setAppText] = useState<Neuigkeit | null>(null);
  const [text, setText] = useState('');
  // alle Neuigkeiten des Portals, auch ausgeblendete – nicht nur die der eigenen Apps
  const liste = neuigkeitenBilden(hilfe.versionen, hilfe.daten!.neuigkeiten, null, true).slice(0, 80);

  async function ausfuehren(f: () => Promise<{ text: string }>) {
    try { toast((await f()).text); await hilfe.neuLaden(); return true; } catch (e) { toast((e as Error).message, 6000); return false; }
  }
  const appNeuigkeit = (n: Neuigkeit, b: { text: string; ausgeblendet: boolean }) =>
    ausfuehren(() => api.put('/api/hilfe/neuigkeiten-app', { pfad: n.pfad, ...b }));

  return (
    <>
      <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Neue Apps erscheinen hier von selbst, sobald sie im Portal sind. Jeder sieht nur Neuigkeiten zu Apps, die er hat, und bekommt sie
        nach der Anmeldung einmal angezeigt (Glocke oben rechts). Für neue Funktionen in bestehenden Apps eine eigene Neuigkeit schreiben.
      </MessageStrip>
      {darf && <Button icon="add" design="Emphasized" style={{ marginBottom: '0.75rem' }}
                       onClick={() => setForm({ titel: '', text: '', pfad: '', datum: heute(), ausgeblendet: false, pdf: null })}>Neuigkeit schreiben</Button>}
      <ul className="portal-neuigkeiten">
        {liste.map((n) => (
          <li key={n.schluessel} style={n.ausgeblendet ? { opacity: 0.6 } : undefined}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
              <Title level="H6">{n.titel}</Title>
              <ObjectStatus state={n.art === 'app' ? 'Information' : 'None'}>{n.art === 'app' ? 'automatisch' : 'eigene'}</ObjectStatus>
              {n.ausgeblendet && <ObjectStatus state="Critical">ausgeblendet</ObjectStatus>}
              {n.pdf && n.id && <Link href={neuigkeitPdfUrl(n.id)} target="_blank"><ObjectStatus state="Information" icon={<Icon name="pdf-attachment" />}>PDF</ObjectStatus></Link>}
              <Text className="portal-muted">{datumLang(n.datum)} · {n.pfad ? appName(apps, n.pfad) : 'für alle'}</Text>
            </div>
            {n.text && <Text style={{ display: 'block', whiteSpace: 'pre-line' }}>{n.text}</Text>}
            {darf && (
              <div style={{ display: 'flex', gap: '0.25rem', marginTop: '0.25rem' }}>
                {n.art === 'app' ? (
                  <>
                    <Button icon="edit" design="Transparent" onClick={() => { setAppText(n); setText(n.eigenerText ?? ''); }}>Text</Button>
                    <Button icon={n.ausgeblendet ? 'show' : 'hide'} design="Transparent"
                            onClick={() => void appNeuigkeit(n, { text: n.eigenerText ?? '', ausgeblendet: !n.ausgeblendet })}>{n.ausgeblendet ? 'Einblenden' : 'Ausblenden'}</Button>
                  </>
                ) : (
                  <>
                    <Button icon="edit" design="Transparent" onClick={() => setForm({ id: n.id, titel: n.titel, text: n.text, pfad: n.pfad, datum: n.datum, ausgeblendet: n.ausgeblendet, pdf: null, pdfDa: n.pdf })}>Bearbeiten</Button>
                    {n.pdf && <Button icon="decline" design="Transparent" onClick={() => void ausfuehren(() => api.del(`/api/hilfe/neuigkeiten/${n.id}/pdf`))}>PDF entfernen</Button>}
                    <Button icon="delete" design="Transparent" onClick={() => void ausfuehren(() => api.del(`/api/hilfe/neuigkeiten/${n.id}`))}>Löschen</Button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {form && (
        <Dialog open headerText={form.id ? 'Neuigkeit bearbeiten' : 'Neuigkeit schreiben'} onClose={() => setForm(null)} style={{ width: DIALOG_BREITE.M }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={!form.titel.trim()}
                          onClick={async () => {
                            const { id, pdf, pdfDa: _da, ...b } = form;
                            if (await ausfuehren(async () => {
                              const nid = id ?? (await api.post<{ id: number }>('/api/hilfe/neuigkeiten', b)).id;
                              if (id) await api.put(`/api/hilfe/neuigkeiten/${id}`, b);
                              if (pdf) await api.datei(`/api/hilfe/neuigkeiten/${nid}/pdf`, pdf, 'PUT');
                              return { text: pdf ? 'Gesichert, PDF hochgeladen.' : 'Gesichert.' };
                            })) setForm(null);
                          }}>Sichern</Button>
                  <Button onClick={() => setForm(null)}>Abbrechen</Button>
                </>} />}>
          <FormGrid columns={1}>
            <TextField label="Titel" required value={form.titel} onChange={(titel) => setForm({ ...form, titel })} placeholder="z. B. Gutscheine jetzt per GiroCode bezahlen" />
            <TextField label="Text" multiline value={form.text} onChange={(t) => setForm({ ...form, text: t })} />
            <FieldBox label="App (nur wer sie hat, sieht die Neuigkeit)">
              <Select onChange={(e) => setForm({ ...form, pfad: (e.detail.selectedOption as HTMLElement).dataset.pfad ?? '' })} style={{ width: '100%' }}>
                <Option data-pfad="" selected={!form.pfad}>für alle</Option>
                {apps.map((a) => <Option key={a.pfad} data-pfad={a.pfad} additionalText={a.gruppe} selected={form.pfad === a.pfad}>{a.text}</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Datum">
              <DatePicker value={form.datum} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" onChange={(e) => setForm({ ...form, datum: e.detail.value || heute() })} />
            </FieldBox>
            <FieldBox label={form.pdfDa ? 'Neues PDF (leer = bisheriges behalten)' : 'PDF anhängen (optional, höchstens 30 MB)'}>
              <DateiFeld datei={form.pdf} accept="application/pdf,.pdf" text="PDF hierher ziehen oder klicken"
                         onDatei={(pdf) => setForm((f) => (f ? { ...f, pdf } : f))} />
            </FieldBox>
            <FieldBox label="Ausgeblendet">
              <CheckBox checked={form.ausgeblendet} onChange={(e) => setForm({ ...form, ausgeblendet: e.target.checked })} />
            </FieldBox>
          </FormGrid>
        </Dialog>
      )}
      {appText && (
        <Dialog open headerText={appText.titel} onClose={() => setAppText(null)} style={{ width: DIALOG_BREITE.M }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" onClick={async () => { if (await appNeuigkeit(appText, { text: text.trim(), ausgeblendet: appText.ausgeblendet })) setAppText(null); }}>Sichern</Button>
                  <Button onClick={() => setAppText(null)}>Abbrechen</Button>
                </>} />}>
          <TextField label="Text in Alltagssprache (leer = Standardtext)" multiline value={text} onChange={setText}
                     placeholder={`Neu in ${appText.modul}. Zu finden im Menü unter „${appText.titel.replace(/^Neue App: /, '')}“.`} />
        </Dialog>
      )}
    </>
  );
}
