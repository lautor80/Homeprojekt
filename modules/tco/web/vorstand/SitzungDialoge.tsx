import type { Dispatch, SetStateAction } from 'react';
import { ProjektFeld } from './ProjektFeld';
import { useState } from 'react';
import { Button, DatePicker, Dialog, Icon, Input, Label, MessageStrip, Option, RadioButton, Select, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { dat } from '../util';
import { ART_TEXT, tagIso, uhrzeit, VS, type Art, type Eintrag, type EventWahl, type ProjektKurz, type SitzungDetail, type Top } from './typen';
import { FormatEditor } from './FormatText';
import { NamenFeld } from './NamenFeld';
import { DIALOG_BREITE } from '@core/geraet';
import { qrMoeglich, QrAbstimmungBereich, useQrAbstimmung } from './BeschlussQr';
import { FormatText } from './FormatText';
import { useCan } from '@core/session';
import { PaperlessSuche } from '../dokumentsuche/PaperlessSuche';
import { dokumentUrl, P_DS_SUCHEN } from '../dokumentsuche/api';

/** Bearbeitungsdialoge einer Vorstandssitzung (Kopfdaten, Tagesordnungspunkt, Beschluss/Aufgabe/Info, Gast, Link, Veranstaltung) */
export type KopfForm = { titel: string; art: Art; datum: string; beginn: string; ende: string; ort: string; leitung: string; protokoll_von: string; bemerkung: string; online_link: string };
export type TopForm = { id?: number; titel: string; verantwortlich: string; text: string; status: Top['status']; /** Minuten, leer = keine */ dauer_min: string;
  /** Projekt am Thema des Punkts (Issue 692) – projekt_alt: Stand beim Öffnen */ projekt_id: number | null; projekt_alt: number | null; projekt: ProjektKurz | null };
export type EintragForm = { id?: number; top_id: number; art: Eintrag['art']; text: string; ja: string; nein: string; enthaltung: string; ergebnis: '' | 'ANGENOMMEN' | 'ABGELEHNT'; verantwortlich: string; faellig: string };
const zahlOderNull = (s: string) => (s.trim() === '' ? null : Number(s));
export type GastForm = { name: string; rolle: string };
/** Verknüpfung (URL) als Anlage: zur Sitzung (top_id null) oder zum Tagesordnungspunkt */
export type LinkForm = { top_id: number | null; url: string; bezeichnung: string };

/** gemeinsame Props: Formularstand, Sitzung (Teilnehmer für die Namensfelder); sichern() zeigt Fehler, lädt neu und liefert true bei Erfolg */
interface DialogProps<F> {
  f: F;
  setzen: Dispatch<SetStateAction<F | null>>;
  s: SitzungDetail;
  busy: boolean;
  sichern: (fn: () => Promise<unknown>) => Promise<boolean>;
  onClose: () => void;
}

export function KopfDialog({ f, setzen, s, busy, sichern, onClose }: DialogProps<KopfForm>) {
  return (
    <Dialog open headerText="Kopfdaten" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.titel.trim() || busy} onClick={async () => { if (await sichern(() => api.put(`${VS}/sitzungen/${s.id}`, f))) onClose(); }}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FormGrid>
        <FieldBox label="Titel" required><Input value={f.titel} onInput={(e) => setzen({ ...f, titel: e.target.value })} /></FieldBox>
        <FieldBox label="Art">
          <Select onChange={(e) => setzen({ ...f, art: (e.detail.selectedOption as HTMLElement).dataset.a as KopfForm['art'] })}>
            {(Object.keys(ART_TEXT) as Art[]).map((a) => <Option key={a} data-a={a} selected={f.art === a}>{ART_TEXT[a]}</Option>)}
          </Select>
        </FieldBox>
        {s.event && <MessageStrip design="Information" hideCloseButton style={{ gridColumn: '1 / -1' }}>Datum, Zeit und Ort kommen aus der verknüpften Veranstaltung – im Vereinskalender ändern.</MessageStrip>}
        <FieldBox label="Datum"><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} readonly={!!s.event} onChange={(e) => setzen({ ...f, datum: e.detail.value })} /></FieldBox>
        <FieldBox label="Ort"><Input value={f.ort} readonly={!!s.event} onInput={(e) => setzen({ ...f, ort: e.target.value })} /></FieldBox>
        <FieldBox label="Beginn (HH:MM)"><Input value={f.beginn} maxlength={5} readonly={!!s.event} onInput={(e) => setzen({ ...f, beginn: e.target.value })} /></FieldBox>
        <FieldBox label="Ende (HH:MM)"><Input value={f.ende} maxlength={5} onInput={(e) => setzen({ ...f, ende: e.target.value })} /></FieldBox>
        <FieldBox label={s.event ? 'Online-Teilnahme (Link, gilt auch für die Veranstaltung im Kalender)' : 'Online-Teilnahme (Link, z. B. Teams-Meeting)'} wide>
          <Input value={f.online_link} type="URL" icon={<Icon name="video" />} placeholder="https://teams.microsoft.com/…" style={{ width: '100%' }}
                 onInput={(e) => setzen({ ...f, online_link: e.target.value })} />
        </FieldBox>
        <FieldBox label="Sitzungsleitung"><NamenFeld value={f.leitung} teilnehmer={s.teilnehmer} accessibleName="Sitzungsleitung" onChange={(v) => setzen({ ...f, leitung: v })} /></FieldBox>
        <FieldBox label="Protokoll"><NamenFeld value={f.protokoll_von} teilnehmer={s.teilnehmer} accessibleName="Protokoll" onChange={(v) => setzen({ ...f, protokoll_von: v })} /></FieldBox>
        <FieldBox label="Vorbemerkung" wide><FormatEditor label="Vorbemerkung" rows={3} value={f.bemerkung} onChange={(v) => setzen({ ...f, bemerkung: v })} /></FieldBox>
      </FormGrid>
    </Dialog>
  );
}

export function TopDialog({ f, setzen, s, busy, sichern, onClose }: DialogProps<TopForm>) {
  return (
    <Dialog open headerText={f.id ? 'Tagesordnungspunkt' : 'Neuer Tagesordnungspunkt'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.titel.trim() || busy} onClick={async () => {
              const ok = await sichern(async () => {
                const r = f.id ? await api.put(`${VS}/tops/${f.id}`, f) : await api.post<{ id: number }>(`${VS}/sitzungen/${s.id}/tops`, f);
                const id = f.id ?? (r as { id: number }).id;
                if (f.projekt_id !== f.projekt_alt) await api.put(`${VS}/tops/${id}/projekt`, { projekt_id: f.projekt_id });
                return r;
              });
              if (ok) onClose();
            }}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FormGrid>
        <FieldBox label="Titel" required><Input value={f.titel} onInput={(e) => setzen({ ...f, titel: e.target.value })} /></FieldBox>
        <FieldBox label="Bericht / verantwortlich"><NamenFeld value={f.verantwortlich} teilnehmer={s.teilnehmer} accessibleName="Bericht / verantwortlich" onChange={(v) => setzen({ ...f, verantwortlich: v })} /></FieldBox>
        <FieldBox label="Geplante Dauer (Minuten)">
          <Input type="Number" value={f.dauer_min} icon={<Icon name="time-entry-request" />} placeholder="z. B. 15" accessibleName="Geplante Dauer in Minuten"
                 valueState={f.dauer_min && !(Number(f.dauer_min) >= 1 && Number(f.dauer_min) <= 600) ? 'Negative' : 'None'}
                 onInput={(e) => setzen({ ...f, dauer_min: e.target.value })} />
        </FieldBox>
        <FieldBox label="Projekt (gilt für das Thema und seine Aufgaben)">
          <ProjektFeld value={f.projekt_id} projekt={f.projekt} onChange={(id) => setzen({ ...f, projekt_id: id })} />
        </FieldBox>
        <FieldBox label="Protokolltext" wide><FormatEditor label="Protokolltext" rows={12} value={f.text} onChange={(v) => setzen({ ...f, text: v })} placeholder="Was wurde besprochen? Beschlüsse und Aufgaben werden darunter einzeln erfasst." /></FieldBox>
      </FormGrid>
    </Dialog>
  );
}

export function EintragDialog({ f, setzen, s, busy, sichern, onClose }: DialogProps<EintragForm>) {
  const beschluss = f.art === 'BESCHLUSS';
  // Abstimmung per QR-Code: beim neuen Beschluss gleich beim Öffnen, beim bestehenden auf Knopfdruck (BeschlussQr.tsx)
  const q = useQrAbstimmung({ topId: f.top_id, eintragId: f.id, text: f.text, auto: beschluss && !f.id && s.pflege && qrMoeglich(s.status) });
  const [verwerfenFrage, setVerwerfenFrage] = useState(false);
  const st = beschluss ? q.stand : null;
  // liegen Stimmen vor, kommen die Zahlen aus der Abstimmung
  const zahl = (k: 'ja' | 'nein' | 'enthaltung') => (st && q.gesperrt ? String(st[k]) : f[k]);
  const abbrechen = () => { if (q.gesperrt) setVerwerfenFrage(true); else { void q.verwerfen(); onClose(); } };
  return (
    <Dialog open headerText={f.id ? (beschluss ? 'Beschluss' : f.art === 'AUFGABE' ? 'Aufgabe' : 'Info') : beschluss ? 'Neuer Beschluss' : f.art === 'AUFGABE' ? 'Neue Aufgabe' : 'Neue Info'}
            // mit Stimmen nicht einfach per Esc schließen – erst fragen (abbrechen)
            onBeforeClose={(e) => { if (q.gesperrt) { e.preventDefault(); setVerwerfenFrage(true); } }}
            onClose={abbrechen} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.text.trim() || busy} onClick={async () => {
              const body = { art: f.art, text: f.text, ja: zahlOderNull(zahl('ja')), nein: zahlOderNull(zahl('nein')), enthaltung: zahlOderNull(zahl('enthaltung')),
                ergebnis: f.ergebnis || null, verantwortlich: f.verantwortlich, faellig: f.faellig || null, abstimmung: beschluss ? q.code : null };
              const ok = await sichern(() => (f.id ? api.put(`${VS}/eintraege/${f.id}`, body) : api.post(`${VS}/tops/${f.top_id}/eintraege`, body)));
              if (ok) onClose();
            }}>Sichern</Button><Button onClick={abbrechen}>Abbrechen</Button></>} />}>
      <FormGrid>
        <FieldBox label={beschluss ? 'Wortlaut des Beschlusses' : f.art === 'AUFGABE' ? 'Was ist zu tun?' : 'Text'} required wide>
          {beschluss && q.gesperrt ? (<>
            <div className="portal-bqr__gesperrt"><FormatText text={f.text} /></div>
            <Text className="portal-muted portal-small">Es wurde bereits abgestimmt – der Wortlaut ist gesperrt. Zum Ändern „Abbrechen“ (verwirft die Stimmen) und neu beginnen.</Text>
          </>) : (
            <FormatEditor label={beschluss ? 'Wortlaut des Beschlusses' : 'Text'} rows={4} value={f.text} onChange={(v) => setzen({ ...f, text: v })} />
          )}
        </FieldBox>
        {beschluss && (<>
          <FieldBox label="Ja"><Input type="Number" value={zahl('ja')} readonly={q.gesperrt} onInput={(e) => setzen({ ...f, ja: e.target.value })} /></FieldBox>
          <FieldBox label="Nein"><Input type="Number" value={zahl('nein')} readonly={q.gesperrt} onInput={(e) => setzen({ ...f, nein: e.target.value })} /></FieldBox>
          <FieldBox label="Enthaltung"><Input type="Number" value={zahl('enthaltung')} readonly={q.gesperrt} onInput={(e) => setzen({ ...f, enthaltung: e.target.value })} /></FieldBox>
          <FieldBox label="Ergebnis">
            <Select onChange={(e) => setzen({ ...f, ergebnis: (e.detail.selectedOption as HTMLElement).dataset.r as EintragForm['ergebnis'] })}>
              <Option data-r="" selected={!f.ergebnis}>aus den Stimmen</Option>
              <Option data-r="ANGENOMMEN" selected={f.ergebnis === 'ANGENOMMEN'}>angenommen</Option>
              <Option data-r="ABGELEHNT" selected={f.ergebnis === 'ABGELEHNT'}>abgelehnt</Option>
            </Select>
          </FieldBox>
          {!f.id && <Text className="portal-muted" style={{ gridColumn: '1 / -1' }}>Die Beschlussnummer wird beim Sichern fortlaufend je Jahr vergeben.{q.code ? ' Sichern beendet die Abstimmung per QR-Code.' : ''}</Text>}
          {s.pflege && <QrAbstimmungBereich q={q} status={s.status} />}
        </>)}
        {f.art === 'AUFGABE' && (<>
          <FieldBox label="Verantwortlich"><NamenFeld value={f.verantwortlich} teilnehmer={s.teilnehmer} accessibleName="Verantwortlich" onChange={(v) => setzen({ ...f, verantwortlich: v })} /></FieldBox>
          <FieldBox label="Fällig bis"><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.faellig} onChange={(e) => setzen({ ...f, faellig: e.detail.value })} /></FieldBox>
        </>)}
      </FormGrid>
      {verwerfenFrage && (
        <Dialog open headerText="Abstimmung verwerfen?" onClose={() => setVerwerfenFrage(false)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Negative" onClick={async () => { setVerwerfenFrage(false); await q.verwerfen(); onClose(); }}>Verwerfen</Button>
                  <Button onClick={() => setVerwerfenFrage(false)}>Zurück</Button>
                </>} />}>
          <Text>Es liegen schon {q.stand?.abgegeben ?? 0} Stimmen vor. Ohne Sichern werden der Beschluss und alle Stimmen verworfen.</Text>
        </Dialog>
      )}
    </Dialog>
  );
}

export function GastDialog({ f, setzen, s, busy, sichern, onClose }: DialogProps<GastForm>) {
  return (
    <Dialog open headerText="Gast" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.name.trim() || busy} onClick={async () => { if (await sichern(() => api.post(`${VS}/sitzungen/${s.id}/gaeste`, f))) onClose(); }}>Eintragen</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FormGrid columns={1}>
        <FieldBox label="Name" required><NamenFeld value={f.name} teilnehmer={[]} placeholder="Mitglied suchen oder Namen eingeben" accessibleName="Name des Gasts" onChange={(v) => setzen({ ...f, name: v })} /></FieldBox>
        <FieldBox label="Funktion / Anlass"><Input value={f.rolle} placeholder="z. B. Jugendtrainer, zu TOP 4" onInput={(e) => setzen({ ...f, rolle: e.target.value })} /></FieldBox>
      </FormGrid>
    </Dialog>
  );
}

export function LinkDialog({ f, setzen, s, busy, sichern, onClose }: DialogProps<LinkForm>) {
  const can = useCan();
  return (
    <Dialog open headerText={`Link hinzufügen${f.top_id ? ` – TOP ${s.tops.find((t) => t.id === f.top_id)?.nr ?? ''}` : ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.url.trim() || busy} onClick={async () => {
              const ok = await sichern(() => api.post(`${VS}/sitzungen/${s.id}/links`, f));
              if (ok) onClose();
            }}>Hinzufügen</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FormGrid>
        <FieldBox label="Adresse (URL)" required wide><Input value={f.url} placeholder="https://…" onInput={(e) => setzen({ ...f, url: e.target.value })} /></FieldBox>
        <FieldBox label="Bezeichnung" wide><Input value={f.bezeichnung} maxlength={200} placeholder="leer = Name der Website" onInput={(e) => setzen({ ...f, bezeichnung: e.target.value })} /></FieldBox>
      </FormGrid>
      {/* wie im Anlagen-Rahmen: vorhandenes Paperless-Dokument suchen und als Link verknüpfen (Dokumentensuche, Rechte der Suchbereiche) */}
      {can(P_DS_SUCHEN) && (
        <div style={{ marginTop: '1rem' }}>
          <Label showColon style={{ display: 'block', marginBottom: '0.25rem' }}>oder Paperless-Dokument verknüpfen</Label>
          <PaperlessSuche kompakt waehlen={async (t) => {
            const ok = await sichern(() => api.post(`${VS}/sitzungen/${s.id}/links`, { top_id: f.top_id, url: dokumentUrl(t.id), bezeichnung: t.titel || `Paperless-Dokument ${t.id}` }));
            if (ok) onClose();
          }} />
        </div>
      )}
    </Dialog>
  );
}

export function VeranstaltungDialog({ s, events, onClose, onSetzen }: { s: SitzungDetail; events: EventWahl[]; onClose: () => void; onSetzen: (b: { event_id?: number | null; anlegen?: boolean }) => void }) {
  const frei = events.filter((e) => !e.sitzung_id || e.sitzung_id === s.id);
  const [wahl, setWahl] = useState<'VORHANDEN' | 'NEU' | 'LOESEN'>(frei.length ? 'VORHANDEN' : 'NEU');
  const [id, setId] = useState<number | null>(s.event?.id ?? frei.find((e) => tagIso(e.beginn) === s.datum)?.id ?? frei[0]?.id ?? null);
  return (
    <Dialog open headerText="Veranstaltung" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={wahl === 'VORHANDEN' && !id} onClick={() => onSetzen(wahl === 'VORHANDEN' ? { event_id: id } : wahl === 'NEU' ? { anlegen: true } : {})}>Übernehmen</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-vs__radios">
        <RadioButton name="vs-ev" text="vorhandene Veranstaltung verknüpfen" disabled={!frei.length} checked={wahl === 'VORHANDEN'} onChange={() => setWahl('VORHANDEN')} />
        {wahl === 'VORHANDEN' && (
          <Select onChange={(e) => setId(Number((e.detail.selectedOption as HTMLElement).dataset.e))} style={{ marginLeft: '2rem', width: 'calc(100% - 2rem)' }}>
            {frei.map((e) => <Option key={e.id} data-e={e.id} selected={id === e.id}>{dat(tagIso(e.beginn))} {uhrzeit(e.beginn)} · {e.titel}{e.ort ? ` · ${e.ort}` : ''}</Option>)}
          </Select>
        )}
        <RadioButton name="vs-ev" text={`neu im Vereinskalender anlegen (${dat(s.datum)}${s.beginn ? `, ${s.beginn} Uhr` : ''}, Gruppe Vorstand)`} checked={wahl === 'NEU'} onChange={() => setWahl('NEU')} />
        {s.event && <RadioButton name="vs-ev" text="Verknüpfung lösen (Datum, Zeit und Ort bleiben in der Sitzung)" checked={wahl === 'LOESEN'} onChange={() => setWahl('LOESEN')} />}
      </div>
      <Label style={{ display: 'block', marginTop: '0.75rem' }} wrappingType="Normal">Mit einer Veranstaltung kommen Datum, Uhrzeit und Ort aus dem Vereinskalender; Absagen dort werden als „entschuldigt“ übernommen.</Label>
    </Dialog>
  );
}
