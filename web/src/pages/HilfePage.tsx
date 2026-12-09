import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button, Card, CardHeader, CheckBox, DatePicker, Dialog, Icon, Input, Link, MessageStrip, MultiComboBox, MultiComboBoxItem,
  ObjectStatus, Option, Select, Tab, TabContainer, Text, Title,
} from '@ui5/webcomponents-react';
import { AppPage } from '../components/AppPage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FussLeiste } from '../components/DialogFuss';
import { FieldBox, FormGrid, TextField } from '../components/FormFields';
import { AnleitungKnopf, VideoDialog } from '../components/HilfeVideos';
import { api } from '../api';
import { heute } from '../datum';
import { toast } from '../toast';
import { useHilfe } from '../hilfeKontext';
import { useCan, useSession } from '../session';
import { enabledModules } from '../modules';
import { navAufbauen } from '../shell/nav';
import { NeuigkeitZeile } from '../shell/NeuigkeitenDialog';
import { datumLang } from '../versionen';
import { appsAusNav, groesseMb, neuigkeitenBilden, neuigkeitPdfUrl, type AppEintrag, type HilfeVideo, type Neuigkeit } from '../hilfe';
import { DIALOG_BREITE } from '../geraet';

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
  if (!hilfe) return null;
  const s = suche.trim().toLowerCase();
  const passt = (t: string) => !s || t.toLowerCase().includes(s);
  const videos = hilfe.videos.filter((v) => passt(`${v.titel} ${v.beschreibung} ${v.pfade.map(hilfe.appText).join(' ')}`));
  // nach App gruppiert, in der Reihenfolge des Menüs; Videos ohne App zuerst („Allgemein“)
  const gruppen = [
    { titel: 'Allgemein', pfad: '', videos: videos.filter((v) => !v.pfade.length) },
    ...hilfe.apps.map((a) => ({ titel: a.text, pfad: a.pfad, videos: videos.filter((v) => v.pfade.includes(a.pfad)) })),
  ].filter((g) => g.videos.length);
  const neu = new Set(hilfe.neu.map((n) => n.schluessel));
  const neuigkeiten = hilfe.neuigkeiten.filter((n) => passt(`${n.titel} ${n.text} ${n.modul ?? ''}`)).slice(0, 60);

  return (
    <AppPage title="Hilfe und Videos" subtitle="Erklärvideos zu deinen Apps und was es Neues im Portal gibt"
             actions={<Input placeholder="Suchen" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} style={{ width: '14rem' }} />}>
      <Title level="H4" style={{ margin: '0.5rem 0' }}>Erklärvideos und Anleitungen</Title>
      {!gruppen.length && <MessageStrip hideCloseButton>{s ? 'Kein Video passt zur Suche.' : 'Zu deinen Apps gibt es noch keine Erklärvideos oder Anleitungen.'}</MessageStrip>}
      {gruppen.map((g) => (
        <section key={g.pfad || 'allgemein'} style={{ marginBottom: '1rem' }}>
          <Title level="H5" style={{ marginBottom: '0.35rem' }}>{g.titel}</Title>
          <div className="portal-hilfe-kacheln">
            {g.videos.map((v) => (
              <Card key={v.id} onClick={() => setVideo({ liste: g.videos, start: v.id })} className="portal-hilfe-kachel"
                    header={<CardHeader titleText={v.titel} subtitleText={v.beschreibung.split('\n')[0] || (v.datei && v.pdf ? 'Video und Anleitung (PDF)' : v.datei ? 'Video' : 'Anleitung (PDF)')}
                                        avatar={<Icon name={v.datei ? 'play' : 'pdf-attachment'} />} interactive />} />
            ))}
          </div>
        </section>
      ))}
      <Title level="H4" style={{ margin: '1.25rem 0 0.5rem' }}>Neuigkeiten</Title>
      {!neuigkeiten.length && <MessageStrip hideCloseButton>Zurzeit gibt es keine Neuigkeiten.</MessageStrip>}
      <ul className="portal-neuigkeiten">
        {neuigkeiten.map((n) => {
          const zurApp = hilfe.videosZurSeite(n.pfad);
          return <NeuigkeitZeile key={n.schluessel} n={n} neu={neu.has(n.schluessel)} hatVideo={zurApp.length > 0}
                                 onApp={(p) => navigate(p)} onVideo={() => setVideo({ liste: zurApp })} />;
        })}
      </ul>
      {video && <VideoDialog videos={video.liste} start={video.start} onClose={() => setVideo(null)} />}
    </AppPage>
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
        <Tab data-key="videos" text={`Erklärvideos (${hilfe.daten.videos.length})`} selected={tab === 'videos'} />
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

interface VideoForm { id?: number; titel: string; beschreibung: string; pfade: string[]; reihenfolge: number; datei: File | null; pdf: File | null; pdfDa?: boolean; videoDa?: boolean }

function VideosPflege({ apps, darf }: { apps: AppEintrag[]; darf: boolean }) {
  const hilfe = useHilfe()!;
  const [form, setForm] = useState<VideoForm | null>(null);
  const [loeschen, setLoeschen] = useState<HilfeVideo | null>(null);
  const [abspielen, setAbspielen] = useState<HilfeVideo | null>(null);
  const [pdfWeg, setPdfWeg] = useState<HilfeVideo | null>(null);
  const [busy, setBusy] = useState(false);
  const videos = hilfe.daten!.videos;

  async function sichern() {
    if (!form) return;
    setBusy(true);
    try {
      const daten = { titel: form.titel, beschreibung: form.beschreibung, pfade: form.pfade, reihenfolge: form.reihenfolge };
      const id = form.id ?? (await api.post<{ id: number }>('/api/hilfe/videos', daten)).id;
      if (form.id) await api.put(`/api/hilfe/videos/${id}`, daten);
      if (form.datei) await api.datei(`/api/hilfe/videos/${id}/datei`, form.datei, 'PUT');
      if (form.pdf) await api.datei(`/api/hilfe/videos/${id}/anleitung`, form.pdf, 'PUT');
      toast(form.datei || form.pdf ? 'Hochgeladen.' : 'Gesichert.');
      setForm(null);
      await hilfe.neuLaden();
    } catch (e) { toast((e as Error).message, 6000); } finally { setBusy(false); }
  }

  return (
    <>
      <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Ein Video ohne App sehen alle. Ein Video zu Apps sehen alle, die eine dieser Apps im Menü haben – in der App selbst über den Knopf „Hilfe“.
        Am besten MP4 (H.264), höchstens 200 MB. Dazu kann eine Anleitung als PDF gehören (Schulungsunterlage, höchstens 30 MB) – oder nur ein PDF ohne Video.
      </MessageStrip>
      {darf && <Button icon="add" design="Emphasized" style={{ marginBottom: '0.75rem' }}
                       onClick={() => setForm({ titel: '', beschreibung: '', pfade: [], reihenfolge: 0, datei: null, pdf: null })}>Video oder PDF hinzufügen</Button>}
      {!videos.length && <Text style={{ display: 'block' }}>Noch keine Erklärvideos.</Text>}
      <ul className="portal-neuigkeiten">
        {videos.map((v) => (
          <li key={v.id}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
              <Title level="H6">{v.titel}</Title>
              {!v.datei && !v.pdf && <ObjectStatus state="Critical">ohne Datei</ObjectStatus>}
              {v.pdf && <ObjectStatus state="Information" icon={<Icon name="pdf-attachment" />}>Anleitung</ObjectStatus>}
              <Text className="portal-muted">{v.pfade.length ? v.pfade.map((p) => appName(apps, p)).join(', ') : 'für alle'}{v.datei ? ` · ${groesseMb(v.groesse)}` : ''}{v.pdf ? ` · PDF ${groesseMb(v.anleitung_groesse ?? 0)}` : ''}</Text>
            </div>
            {v.beschreibung && <Text style={{ display: 'block', whiteSpace: 'pre-line' }}>{v.beschreibung}</Text>}
            <div style={{ display: 'flex', gap: '0.25rem', marginTop: '0.25rem' }}>
              {v.datei && <Button icon="play" design="Transparent" onClick={() => setAbspielen(v)}>Ansehen</Button>}
              <AnleitungKnopf v={v} design="Transparent" />
              {darf && v.pdf && <Button icon="decline" design="Transparent" onClick={() => setPdfWeg(v)}>Anleitung entfernen</Button>}
              {darf && <Button icon="edit" design="Transparent"
                               onClick={() => setForm({ id: v.id, titel: v.titel, beschreibung: v.beschreibung, pfade: v.pfade, reihenfolge: v.reihenfolge, datei: null, pdf: null, pdfDa: v.pdf, videoDa: v.datei })}>Bearbeiten</Button>}
              {darf && <Button icon="delete" design="Transparent" onClick={() => setLoeschen(v)}>Löschen</Button>}
            </div>
          </li>
        ))}
      </ul>
      {form && (
        <Dialog open headerText={form.id ? 'Video bearbeiten' : 'Video hinzufügen'} onClose={() => setForm(null)} style={{ width: DIALOG_BREITE.M }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || !form.titel.trim() || (!form.id && !form.datei && !form.pdf)} onClick={sichern}>{busy ? 'Lädt hoch …' : 'Sichern'}</Button>
                  <Button onClick={() => setForm(null)}>Abbrechen</Button>
                </>} />}>
          <FormGrid columns={1}>
            <TextField label="Titel" required value={form.titel} onChange={(titel) => setForm({ ...form, titel })} placeholder="z. B. Platz buchen in 1 Minute" />
            <TextField label="Beschreibung" multiline value={form.beschreibung} onChange={(beschreibung) => setForm({ ...form, beschreibung })} />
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
              <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => setForm({ ...form, datei: e.target.files?.[0] ?? null })} />
              {form.datei && <Text className="portal-muted">{form.datei.name} · {groesseMb(form.datei.size)}</Text>}
            </FieldBox>
            <FieldBox label={form.pdfDa ? 'Neue Anleitung als PDF (leer = bisherige behalten)' : 'Anleitung als PDF (optional)'}>
              <input type="file" accept="application/pdf" onChange={(e) => setForm({ ...form, pdf: e.target.files?.[0] ?? null })} />
              {form.pdf && <Text className="portal-muted">{form.pdf.name} · {groesseMb(form.pdf.size)}</Text>}
            </FieldBox>
            {!form.id && <Text className="portal-muted">Video oder PDF – mindestens eins von beiden.</Text>}
          </FormGrid>
        </Dialog>
      )}
      <ConfirmDialog open={!!loeschen} title="Video löschen" danger confirmText="Löschen" text={`„${loeschen?.titel}“ wird gelöscht.`}
                     onCancel={() => setLoeschen(null)}
                     onConfirm={async () => {
                       const v = loeschen!; setLoeschen(null);
                       try { toast((await api.del<{ text: string }>(`/api/hilfe/videos/${v.id}`)).text); await hilfe.neuLaden(); } catch (e) { toast((e as Error).message, 6000); }
                     }} />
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
              <input type="file" accept="application/pdf" onChange={(e) => setForm({ ...form, pdf: e.target.files?.[0] ?? null })} />
              {form.pdf && <Text className="portal-muted">{form.pdf.name} · {groesseMb(form.pdf.size)}</Text>}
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
