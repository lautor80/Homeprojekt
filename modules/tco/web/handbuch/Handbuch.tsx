import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, Input, Link, MessageStrip, ObjectStatus, Option, Select, StepInput, Text,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { PdfDialog } from '@core/components/PdfDialog';
import { Empty } from '@core/components/Section';
import { useBreite } from '@core/components/useBreite';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { FormatEditor, FormatText } from '../vorstand/FormatText';
import '../vorstand/vorstand.css';
import './handbuch.css';

/**
 * Vereinshandbuch (Issue 715): Organisation, Abläufe und Notfallplan an einer Stelle. Drei Bereiche – links die Kapitel nach
 * Teilen mit ihrem Stand, in der Mitte das Kapitel, rechts Stand, Aushang und Verweise. Schmal: Kapitelwahl oben, Stand unten.
 * Namen und Telefonnummern kommen über Platzhalter aus den Zuständigkeiten (blau), fehlende Angaben stehen orange im Text.
 */
const HB = `${TCO}/handbuch`;

type Sicht = 'OEFFENTLICH' | 'MITGLIEDER' | 'VORSTAND';
type Status = 'ENTWURF' | 'PRUEFEN' | 'AKTUELL';
interface KapitelKurz {
  id: number; teil: number; titel: string; sicht: Sicht; position: number; status: Status; offen: number;
  ressort: { id: number; name: string } | null; geprueft_am: string | null; geprueft_von: string | null; pruefen_bis: string | null;
}
interface Kapitel extends KapitelKurz {
  text: string; inhalt?: string; pruef_monate: number; entwurf: boolean;
  checkliste: { id: number; titel: string } | null; ressort_handelt: string | null;
  /** Aufgabe zur Prüfung (Job „Vereinshandbuch: Prüfaufgaben anlegen“) */
  pruef_aufgabe: { id: number; status: string; verantwortlich: string; faellig: string | null } | null;
  geaendert_am: string; geaendert_von: string | null;
}
interface Liste {
  kapitel: KapitelKurz[]; teile: Record<string, string>; sichten: Record<Sicht, string>; pflege: boolean; notfall: string | null;
  auswahl: { ressorts: { id: number; name: string }[]; checklisten: { id: number; titel: string }[] } | null;
}

const STATUS: Record<Status, { text: string; state: 'Positive' | 'Critical' | 'None' }> = {
  AKTUELL: { text: 'aktuell', state: 'Positive' }, PRUEFEN: { text: 'prüfen', state: 'Critical' }, ENTWURF: { text: 'Entwurf', state: 'None' },
};
const SICHT_STATE: Record<Sicht, 'Negative' | 'Information' | 'None'> = { OEFFENTLICH: 'Negative', MITGLIEDER: 'Information', VORSTAND: 'None' };

function StatusTag({ s }: { s: Status }) {
  return <ObjectStatus inverted state={STATUS[s].state}>{STATUS[s].text}</ObjectStatus>;
}

export function Handbuch() {
  const [l, setL] = useState<Liste | null>(null);
  const [k, setK] = useState<Kapitel | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const gewaehlt = Number(params.get('k')) || null;
  const [bearbeiten, setBearbeiten] = useState<Kapitel | 'neu' | null>(null);
  const [pdf, setPdf] = useState<{ url: string; titel: string; datei: string } | null>(null);
  const [ref, breite] = useBreite<HTMLDivElement>();
  const schmal = breite > 0 && breite < 1100;
  const navigate = useNavigate();

  const listeLaden = useCallback(() => api.get<Liste>(HB).then(setL).catch((e) => setFehler((e as Error).message)), []);
  useEffect(() => { listeLaden(); }, [listeLaden]);
  const aktiv = gewaehlt ?? l?.kapitel[0]?.id ?? null;
  const kapitelLaden = useCallback(() => {
    if (!aktiv) { setK(null); return; }
    api.get<Kapitel>(`${HB}/kapitel/${aktiv}`).then(setK).catch((e) => setFehler((e as Error).message));
  }, [aktiv]);
  useEffect(() => { kapitelLaden(); }, [kapitelLaden]);
  const waehlen = (id: number) => setParams((p) => { p.set('k', String(id)); return p; }, { replace: true });
  const neuLaden = () => { listeLaden(); kapitelLaden(); };

  const nachTeil = useMemo(() => {
    const m = new Map<number, KapitelKurz[]>();
    for (const x of l?.kapitel ?? []) m.set(x.teil, [...(m.get(x.teil) ?? []), x]);
    return m;
  }, [l]);
  const faellig = l?.kapitel.filter((x) => x.status === 'PRUEFEN').length ?? 0;

  async function geprueft() {
    if (!k) return;
    try { const r = await api.post<{ text: string }>(`${HB}/kapitel/${k.id}/geprueft`); toast(r.text); neuLaden(); }
    catch (e) { setFehler((e as Error).message); }
  }

  const navigation = l && (
    schmal ? (
      <Select accessibleName="Kapitel" style={{ width: '100%' }} onChange={(e) => waehlen(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
        {[...nachTeil].flatMap(([t, ks]) => ks.map((x) => (
          <Option key={x.id} data-id={x.id} selected={x.id === aktiv}>{`Teil ${t} · ${x.titel} (${STATUS[x.status].text})`}</Option>
        )))}
      </Select>
    ) : (
      <nav className="portal-vhb__nav portal-vhb__karte" aria-label="Kapitel">
        {[...nachTeil].map(([t, ks]) => (
          <div key={t}>
            <div className="portal-vhb__teil">Teil {t} · {l.teile[t]}</div>
            {ks.map((x) => (
              <button key={x.id} type="button" className={`portal-vhb__eintrag${x.id === aktiv ? ' portal-vhb__eintrag--aktiv' : ''}`} onClick={() => waehlen(x.id)}>
                <span>{x.titel}</span><StatusTag s={x.status} />
              </button>
            ))}
          </div>
        ))}
      </nav>
    )
  );

  const seite = k && l && (
    <aside className="portal-vhb__seite">
      <div className="portal-vhb__karte">
        <h3 className="portal-vhb__h3">Stand des Kapitels</h3>
        <div className="portal-vhb__zeile"><span>Stand</span><StatusTag s={k.status} /></div>
        <div className="portal-vhb__zeile"><span>Zuletzt geprüft</span><b>{k.geprueft_am ? `${dat(k.geprueft_am)}${k.geprueft_von ? ` · ${k.geprueft_von}` : ''}` : '–'}</b></div>
        <div className="portal-vhb__zeile"><span>Nächste Prüfung</span><b>{k.pruefen_bis ? dat(k.pruefen_bis) : 'nach der ersten Prüfung'}</b></div>
        <div className="portal-vhb__zeile"><span>Verantwortlich</span><b>{k.ressort ? `${k.ressort.name}${k.ressort_handelt ? ` · ${k.ressort_handelt}` : ''}` : '–'}</b></div>
        {k.pruef_aufgabe && (
          <div className="portal-vhb__zeile"><span>Prüfaufgabe</span>
            <b>{k.pruef_aufgabe.verantwortlich}{k.pruef_aufgabe.faellig ? `, bis ${dat(k.pruef_aufgabe.faellig)}` : ''}</b>
          </div>
        )}
        <div className="portal-vhb__zeile"><span>Offene Angaben</span><b className={k.offen ? 'portal-vhb__warn' : undefined}>{k.offen}</b></div>
        {l.pflege && <Button design="Transparent" icon="accept" onClick={geprueft} style={{ marginTop: '0.5rem' }}>Als geprüft vermerken</Button>}
      </div>
      {k.sicht === 'OEFFENTLICH' && (
        <div className="portal-vhb__karte">
          <h3 className="portal-vhb__h3">Notfallseite und Aushang</h3>
          <Text className="portal-muted">Öffentliche Kapitel stehen ohne Anmeldung auf der Notfallseite. Der Aushang führt per QR-Code dorthin.</Text>
          {l.notfall ? <Link href={l.notfall} target="_blank">{l.notfall}</Link> : <MessageStrip design="Critical" hideCloseButton>Die Portal-Adresse fehlt (Administration → Einstellungen) – ohne sie gibt es keinen QR-Code.</MessageStrip>}
          {l.pflege && l.notfall && <Button design="Transparent" icon="print" onClick={() => setPdf({ url: `${HB}/aushang.pdf`, titel: 'Aushang Notfall', datei: 'aushang-notfall.pdf' })}>Aushang drucken</Button>}
        </div>
      )}
      {k.checkliste && (
        <div className="portal-vhb__karte">
          <h3 className="portal-vhb__h3">Dazu im Portal</h3>
          <Link onClick={() => navigate('/tco/checklisten')}>Checkliste „{k.checkliste.titel}“</Link>
        </div>
      )}
    </aside>
  );
  return (
    <AppPage title="Vereinshandbuch" subtitle="Organisation, Abläufe und Notfälle an einer Stelle – Namen und Telefonnummern kommen aus den Zuständigkeiten"
             actions={<>
               {faellig > 0 && <ObjectStatus state="Critical" inverted>{faellig} Kapitel zur Prüfung fällig</ObjectStatus>}
               <Button icon="print" onClick={() => setPdf({ url: `${HB}/druck.pdf`, titel: 'Vereinshandbuch', datei: 'vereinshandbuch.pdf' })}>Drucken</Button>
               {l?.pflege && <Button icon="add" design="Emphasized" onClick={() => setBearbeiten('neu')}>Neues Kapitel</Button>}
             </>}>
      <div ref={ref}>
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
        {!l ? <BusyIndicator active /> : !l.kapitel.length ? <Empty>Noch keine Kapitel.</Empty> : (
          <div className={`portal-vhb${schmal ? ' portal-vhb--schmal' : ''}`}>
            {navigation}
            <article className="portal-vhb__karte portal-vhb__inhalt">
              {!k ? <BusyIndicator active /> : (<>
                <div className="portal-vhb__kopf">
                  <h2 className="portal-vhb__titel">{k.titel}</h2>
                  <ObjectStatus inverted state={SICHT_STATE[k.sicht]}>{l.sichten[k.sicht]}</ObjectStatus>
                  <StatusTag s={k.status} />
                  {l.pflege && <Button icon="edit" design="Transparent" onClick={() => setBearbeiten(k)}>Bearbeiten</Button>}
                </div>
                <Text className="portal-muted portal-vhb__klein">Teil {k.teil} · {l.teile[k.teil]} · geändert {dat(k.geaendert_am.slice(0, 10))}{k.geaendert_von ? ` von ${k.geaendert_von}` : ''}</Text>
                <FormatText className="portal-vhb__text" text={k.text} />
                <Text className="portal-muted portal-vhb__klein portal-vhb__legende">
                  <span className="portal-vs__f-blau">blau</span> kommt automatisch aus den Zuständigkeiten und dem Mitgliederstamm ·{' '}
                  <span className="portal-vs__f-orange">orange</span> fehlt noch oder muss bestätigt werden
                </Text>
              </>)}
            </article>
            {seite}
          </div>
        )}
      </div>
      {bearbeiten && l?.auswahl && (
        <KapitelDialog kapitel={bearbeiten === 'neu' ? null : bearbeiten} auswahl={l.auswahl} sichten={l.sichten} teile={l.teile}
                       onClose={() => setBearbeiten(null)}
                       onFertig={(id) => { setBearbeiten(null); if (id) waehlen(id); else setParams({}, { replace: true }); neuLaden(); }} />
      )}
      <PdfDialog url={pdf?.url ?? null} title={pdf?.titel ?? ''} filename={pdf?.datei ?? 'vereinshandbuch.pdf'} onClose={() => setPdf(null)} />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Dialog: Kapitel anlegen oder ändern

function KapitelDialog({ kapitel, auswahl, sichten, teile, onClose, onFertig }: {
  kapitel: Kapitel | null; auswahl: NonNullable<Liste['auswahl']>; sichten: Record<Sicht, string>; teile: Record<string, string>;
  onClose: () => void; onFertig: (id: number | null) => void;
}) {
  const [f, setF] = useState({
    teil: kapitel?.teil ?? 3, titel: kapitel?.titel ?? '', inhalt: kapitel?.inhalt ?? '', sicht: kapitel?.sicht ?? 'MITGLIEDER' as Sicht,
    entwurf: kapitel?.entwurf ?? true, ressort_id: kapitel?.ressort?.id ?? null as number | null, checkliste_id: kapitel?.checkliste?.id ?? null as number | null,
    pruef_monate: kapitel?.pruef_monate ?? 12,
  });
  const [platz, setPlatz] = useState<{ platzhalter: string; wert: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  useEffect(() => { api.get<{ platzhalter: { platzhalter: string; wert: string }[] }>(`${HB}/platzhalter`).then((r) => setPlatz(r.platzhalter)).catch(() => setPlatz([])); }, []);

  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const r = kapitel ? await api.put<{ id: number; text: string }>(`${HB}/kapitel/${kapitel.id}`, f) : await api.post<{ id: number; text: string }>(`${HB}/kapitel`, f);
      toast(r.text); onFertig(r.id);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  async function weg() {
    if (!kapitel) return;
    try { const r = await api.del<{ text: string }>(`${HB}/kapitel/${kapitel.id}`); toast(r.text); onFertig(null); }
    catch (e) { setFehler((e as Error).message); setLoeschen(false); }
  }
  const kopieren = (t: string) => { navigator.clipboard?.writeText(t).then(() => toast(`${t} kopiert – im Text einfügen.`)).catch(() => toast(t)); };

  return (
    <Dialog open headerText={kapitel ? 'Kapitel bearbeiten' : 'Neues Kapitel'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste startContent={kapitel ? <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button> : undefined}
                                endContent={<>
                                  <Button design="Emphasized" disabled={busy || !f.titel.trim()} onClick={sichern}>{kapitel ? 'Sichern' : 'Anlegen'}</Button>
                                  <Button onClick={onClose}>Abbrechen</Button>
                                </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <FieldBox label="Titel" required wide><Input value={f.titel} maxlength={200} style={{ width: '100%' }} onInput={(e) => setF({ ...f, titel: e.target.value })} /></FieldBox>
        <FieldBox label="Teil">
          <Select accessibleName="Teil" onChange={(e) => setF({ ...f, teil: Number((e.detail.selectedOption as HTMLElement).dataset.t) })}>
            {Object.entries(teile).map(([t, n]) => <Option key={t} data-t={t} selected={Number(t) === f.teil}>{`Teil ${t} · ${n}`}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Wer darf es sehen?">
          <Select accessibleName="Sichtbarkeit" onChange={(e) => setF({ ...f, sicht: (e.detail.selectedOption as HTMLElement).dataset.s as Sicht })}>
            {(Object.keys(sichten) as Sicht[]).map((s) => <Option key={s} data-s={s} selected={s === f.sicht}>{sichten[s]}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Verantwortlich für die Pflege">
          <Select accessibleName="Ressort" onChange={(e) => setF({ ...f, ressort_id: Number((e.detail.selectedOption as HTMLElement).dataset.id) || null })}>
            <Option data-id="" selected={!f.ressort_id}>– kein Ressort –</Option>
            {auswahl.ressorts.map((r) => <Option key={r.id} data-id={r.id} selected={r.id === f.ressort_id}>{r.name}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Ablauf als Checkliste">
          <Select accessibleName="Checkliste" onChange={(e) => setF({ ...f, checkliste_id: Number((e.detail.selectedOption as HTMLElement).dataset.id) || null })}>
            <Option data-id="" selected={!f.checkliste_id}>– keine –</Option>
            {auswahl.checklisten.map((c) => <Option key={c.id} data-id={c.id} selected={c.id === f.checkliste_id}>{c.titel}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Prüfen alle … Monate">
          <StepInput value={f.pruef_monate} min={1} max={60} onChange={(e) => setF({ ...f, pruef_monate: Number(e.target.value) || 12 })} />
        </FieldBox>
        <FieldBox label="Stand">
          <CheckBox text="Entwurf (noch nicht geprüft)" checked={f.entwurf} onChange={(e) => setF({ ...f, entwurf: e.target.checked })} />
        </FieldBox>
        {f.sicht === 'OEFFENTLICH' && (
          <MessageStrip design="Critical" hideCloseButton style={{ gridColumn: '1 / -1' }}>
            Öffentlich: das Kapitel steht ohne Anmeldung auf der Notfallseite. Telefonnummern aus dem Mitgliederstamm erscheinen dort nicht – Nummern, die öffentlich sein dürfen, bitte direkt in den Text schreiben.
          </MessageStrip>
        )}
        <div style={{ gridColumn: '1 / -1' }}>
          <FormatEditor label="Inhalt" rows={14} value={f.inhalt} onChange={(v) => setF((x) => ({ ...x, inhalt: v }))} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <Text className="portal-muted portal-vhb__klein">Platzhalter (anklicken zum Kopieren, dann im Text einfügen) – im Handbuch steht dann der aktuelle Wert:</Text>
          <div className="portal-vhb__platzhalter">
            {!platz ? <BusyIndicator active size="S" /> : platz.map((p) => (
              <button type="button" key={p.platzhalter} className="portal-vhb__ph" onClick={() => kopieren(p.platzhalter)} title={p.wert}>
                <code>{p.platzhalter}</code><span className="portal-muted"> {p.wert}</span>
              </button>
            ))}
          </div>
        </div>
      </FormGrid>
      <ConfirmDialog open={loeschen} title="Kapitel löschen" text={`„${kapitel?.titel ?? ''}“ wirklich löschen?`} confirmText="Löschen" danger
                     onConfirm={weg} onCancel={() => setLoeschen(false)} />
    </Dialog>
  );
}
