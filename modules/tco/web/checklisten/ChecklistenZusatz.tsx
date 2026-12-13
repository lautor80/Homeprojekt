import { useRef, useState } from 'react';
import { Button, CheckBox, DatePicker, Dialog, Icon, Input, Link, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { AblageSymbol, AnlageZiel, dateienLesen } from '../vorstand/AnlageAblage';

/**
 * Checklisten – Dokumente und Links, Wiederholung und Aufgaben (Issue 713/688):
 *  - AnlagenDialog: Dokumente (Ablage in Paperless, das Portal speichert nur die Verknüpfung) und Links an der Checkliste
 *    oder an einem Punkt.
 *  - EinstellungenDialog: jährliche Wiederholung und automatische Aufgabenanlage vor der Fälligkeit.
 *  - AufgabeDialog: aus einem Punkt Aufgaben anlegen (Punkt ohne Unterpunkte = eine Aufgabe, Knoten = seine Unterpunkte).
 */
const CL = `${TCO}/checklisten`;

export interface Anlage { id: number; schritt_id: number | null; dateiname: string; mime: string; groesse: number; url: string | null; paperless_id: number | null; ablage_fehler: string | null; erstellt_am: string; erstellt_von: string | null }
interface Punkt { id: number; titel: string; nr: string; blatt: boolean; tage_vor: number | null; anlagen: Anlage[] }
interface Liste { id: number; titel: string; aufgaben_tage: number | null; jaehrlich: string | null; ressort_id?: number | null; anlagen: Anlage[]; schritte: Punkt[]; bezuege: { id: number; titel: string; termin: string; abgesagt: boolean }[] }

const groesse = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Büroklammer mit Anzahl – öffnet den Dialog; ohne Dokumente nur für die Pflege sichtbar */
export function AnlagenKnopf({ anzahl, pflege, titel, text, onClick }: { anzahl: number; pflege: boolean; titel: string; text?: string; onClick: () => void }) {
  if (!anzahl && !pflege) return null;
  return (
    <Button design="Transparent" icon="attachment" tooltip={anzahl ? `${anzahl} Dokument${anzahl === 1 ? '' : 'e'}/Link${anzahl === 1 ? '' : 's'} zu „${titel}“` : `Dokument oder Link zu „${titel}“ hinzufügen`}
            accessibleName={`Dokumente und Links zu ${titel}`} onClick={onClick}>{text ?? (anzahl || undefined)}</Button>
  );
}

/** Dokumente und Links einer Checkliste (punkt = null) oder eines Punkts: Liste, Hochladen (auch Ziehen und Ablegen) und Link */
export function AnlagenInhalt({ c, punkt, pflege, onGeaendert }: { c: Liste; punkt: Punkt | null; pflege: boolean; onGeaendert: () => Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [link, setLink] = useState({ url: '', bezeichnung: '' });
  const datei = useRef<HTMLInputElement>(null);
  const anlagen = punkt ? punkt.anlagen : c.anlagen;
  const extra = { schritt_id: punkt?.id ?? null };
  async function tun(fn: () => Promise<{ text?: string }>) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); if (r?.text) toast(r.text); await onGeaendert(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const hochladen = async (files: File[]) => { if (files.length) await tun(async () => api.post<{ text: string }>(`${CL}/${c.id}/anlagen`, { ...extra, dateien: await dateienLesen(files) })); };
  return (
    <AnlageZiel titel={punkt ? punkt.titel : c.titel} url={`${CL}/${c.id}/anlagen`} extra={extra} aus={!pflege} onFertig={onGeaendert}>
      <div className="portal-cl__dialog">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {anlagen.length === 0 ? <Text className="portal-muted">Noch kein Dokument und kein Link.</Text> : (
          <AnlagenListe anlagen={anlagen} pflege={pflege} busy={busy} onLoeschen={(a) => tun(() => api.del<{ text: string }>(`${CL}/anlagen/${a.id}`))} />
        )}
        {pflege && (
          <>
            <div className="portal-row">
              <Button icon="upload" disabled={busy} onClick={() => datei.current?.click()}>Dokument hochladen</Button>
              <input ref={datei} type="file" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void hochladen(f); }} />
              <Text className="portal-muted portal-small">oder Dateien hierher ziehen</Text>
            </div>
            <div className="portal-cl__zwei">
              <label className="portal-cl__feld"><span>Link (Web-Adresse)</span>
                <Input value={link.url} placeholder="https://…" onInput={(e) => setLink({ ...link, url: e.target.value })} /></label>
              <label className="portal-cl__feld"><span>Bezeichnung</span>
                <Input value={link.bezeichnung} maxlength={200} onInput={(e) => setLink({ ...link, bezeichnung: e.target.value })} /></label>
            </div>
            <div className="portal-row">
              <Button icon="add" disabled={busy || !link.url.trim()} onClick={() => tun(async () => { const r = await api.post<{ text: string }>(`${CL}/${c.id}/links`, { ...extra, ...link }); setLink({ url: '', bezeichnung: '' }); return r; })}>Link hinzufügen</Button>
            </div>
            <Text className="portal-muted portal-small">
              Dokumente werden in Paperless abgelegt – das Portal speichert nur die Verknüpfung. Wird aus dem Punkt eine Aufgabe, gehen Dokumente und Links mit.
            </Text>
          </>
        )}
      </div>
    </AnlageZiel>
  );
}

function AnlagenListe({ anlagen, pflege, busy, onLoeschen }: { anlagen: Anlage[]; pflege: boolean; busy?: boolean; onLoeschen?: (a: Anlage) => void }) {
  return (
    <ul className="portal-cl__anlagen">
      {anlagen.map((a) => (
        <li key={a.id}>
          <Icon name={a.url ? 'chain-link' : 'document'} />
          <Link href={`/api${CL}/anlagen/${a.id}`} target="_blank" rel="noreferrer">{a.dateiname}</Link>
          <AblageSymbol a={a} />
          <span className="portal-muted portal-small">{a.url ? 'Link' : groesse(a.groesse)}{a.erstellt_von ? ` · ${a.erstellt_von}` : ''}</span>
          {pflege && onLoeschen && <Button design="Transparent" icon="delete" tooltip="Verknüpfung entfernen (ein Dokument bleibt in Paperless)" accessibleName={`${a.dateiname} entfernen`} disabled={busy}
                                           onClick={() => onLoeschen(a)} />}
        </li>
      ))}
    </ul>
  );
}

export function AnlagenDialog({ c, punkt, pflege, onClose, onGeaendert }: { c: Liste; punkt: Punkt | null; pflege: boolean; onClose: () => void; onGeaendert: () => Promise<unknown> | void }) {
  return (
    <Dialog open headerText={punkt ? `Dokumente und Links – ${punkt.nr} ${punkt.titel}` : `Dokumente und Links – ${c.titel}`} onClose={onClose}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <AnlagenInhalt c={c} punkt={punkt} pflege={pflege} onGeaendert={onGeaendert} />
    </Dialog>
  );
}

/**
 * Dritte Spalte der Checkliste (wie Anlagen bei Thema, Aufgabe und Tagesordnungspunkt): Dokumente und Links der Checkliste
 * mit Hochladen, darunter die Dokumente an einzelnen Punkten – sofort sichtbar, ohne Dialog. Ein Punkt öffnet seinen Dialog.
 */
export function AnlagenSpalte({ c, pflege, onGeaendert, onPunkt }: { c: Liste; pflege: boolean; onGeaendert: () => Promise<unknown> | void; onPunkt: (id: number) => void }) {
  const punkte = c.schritte.filter((s) => s.anlagen.length > 0);
  return (
    <>
      <AnlagenInhalt c={c} punkt={null} pflege={pflege} onGeaendert={onGeaendert} />
      {punkte.length > 0 && (
        <div className="portal-cl__anlagen-punkte">
          <span className="portal-cl__klein">An Punkten</span>
          {punkte.map((s) => (
            <div key={s.id}>
              <Link onClick={() => onPunkt(s.id)} accessibleName={`Dokumente und Links zu ${s.titel}`}>{s.nr} {s.titel}</Link>
              <AnlagenListe anlagen={s.anlagen} pflege={false} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** „MM-TT“ ↔ „TT.MM.“ */
const alsTagMonat = (mmtt: string | null) => (mmtt ? `${mmtt.slice(3)}.${mmtt.slice(0, 2)}.` : '');
function alsMmTt(text: string): string | null {
  const m = /^\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*$/.exec(text);
  return m ? `${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
export const wiederholungText = (c: { jaehrlich: string | null; aufgaben_tage: number | null }) => [
  c.jaehrlich ? `wiederholt jährlich, Stichtag ${alsTagMonat(c.jaehrlich)}` : 'keine Wiederholung',
  c.aufgaben_tage == null ? 'Aufgaben werden nicht automatisch angelegt' : `Aufgaben entstehen ${c.aufgaben_tage} Tag${c.aufgaben_tage === 1 ? '' : 'e'} vor der Fälligkeit`,
].join(' · ');

export function EinstellungenDialog({ c, ressorts, onClose, onFertig }: { c: Liste; ressorts: { id: number; name: string }[]; onClose: () => void; onFertig: () => Promise<unknown> | void }) {
  const [f, setF] = useState({ jaehrlich: !!c.jaehrlich, stichtag: alsTagMonat(c.jaehrlich) || '01.01.', aufgaben: c.aufgaben_tage != null, tage: String(c.aufgaben_tage ?? 14), ressort: c.ressort_id ? String(c.ressort_id) : '' });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    const stichtag = f.jaehrlich ? alsMmTt(f.stichtag) : null;
    if (f.jaehrlich && !stichtag) { setFehler('Bitte den Stichtag als Tag und Monat angeben, z. B. 01.01.'); return; }
    const tage = Number(f.tage);
    if (f.aufgaben && (!Number.isInteger(tage) || tage < 0 || tage > 365)) { setFehler('Bitte die Tage als ganze Zahl von 0 bis 365 angeben.'); return; }
    setBusy(true); setFehler(null);
    try {
      const r = await api.put<{ text: string }>(`${CL}/${c.id}/einstellungen`, { jaehrlich: stichtag, aufgaben_tage: f.aufgaben ? tage : null, ressort_id: f.ressort ? Number(f.ressort) : null });
      toast(r.text); await onFertig(); onClose();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="Wiederholung und Aufgaben" onClose={onClose}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-cl__dialog">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <CheckBox text="Jedes Jahr wiederholen (z. B. Pflichttermine des Vorstands)" checked={f.jaehrlich} onChange={(e) => setF({ ...f, jaehrlich: e.target.checked })} />
        {f.jaehrlich && (
          <>
            <label className="portal-cl__feld"><span>Stichtag (Tag.Monat.)</span>
              <Input style={{ width: '8rem' }} value={f.stichtag} placeholder="01.01." onInput={(e) => setF({ ...f, stichtag: e.target.value })} /></label>
            <Text className="portal-muted portal-small">
              Das Portal legt für jedes Jahr von selbst einen Termin mit diesem Stichtag an. Punkte mit festem Datum gelten jedes Jahr an diesem Tag und Monat
              (das Jahr der Eingabe zählt nicht); „x Tage vorher“ rechnet vom Stichtag. Offene Punkte des Vorjahres bleiben als überfällig stehen.
            </Text>
          </>
        )}
        <CheckBox text="Aufgaben automatisch anlegen, wenn ein Punkt fällig wird" checked={f.aufgaben} onChange={(e) => setF({ ...f, aufgaben: e.target.checked })} />
        {f.aufgaben && (
          <>
            <label className="portal-cl__feld"><span>Tage vor der Fälligkeit</span>
              <Input type="Number" style={{ width: '8rem' }} value={f.tage} onInput={(e) => setF({ ...f, tage: e.target.value })} /></label>
            <Text className="portal-muted portal-small">
              Gilt für jeden Termin, dem die Checkliste zugeordnet ist. Der Job „Aufgaben aus Checklisten anlegen“ läuft täglich: Aus jedem offenen Punkt wird so viele Tage
              vor seiner Fälligkeit eine Aufgabe für den Verantwortlichen (Punkt, sonst Checkliste). Sie steht unter Vorstandssitzungen → Aufgaben → „Aus Checklisten“ und
              bei „Meine Aufgaben“; wer eine E-Mail-Adresse hat, wird benachrichtigt. Wird die Aufgabe erledigt, ist auch der Punkt abgehakt – und umgekehrt.
            </Text>
          </>
        )}
        {ressorts.length > 0 && (
          <>
            <label className="portal-cl__feld"><span>Ressort im Vorstand</span>
              <Select onChange={(e) => setF({ ...f, ressort: (e.detail.selectedOption as HTMLElement).dataset.id ?? '' })}>
                <Option data-id="" selected={!f.ressort}>– kein Ressort –</Option>
                {ressorts.map((r) => <Option key={r.id} data-id={String(r.id)} selected={f.ressort === String(r.id)}>{r.name}</Option>)}
              </Select></label>
            <Text className="portal-muted portal-small">
              Aufgaben aus Punkten ohne eigene verantwortliche Person (und ohne Verantwortlichen der Checkliste) gehen an die Person, die für das Ressort zuständig ist,
              bei aktiver Vertretung an die Vertretung. Das Thema der Aufgaben trägt das Ressort. Gepflegt werden Ressorts unter Vorstandssitzungen → Zuständigkeiten.
            </Text>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function AufgabeDialog({ c, punkt, bezugId, onClose, onFertig }: { c: Liste; punkt: Punkt; bezugId: number | null; onClose: () => void; onFertig: () => Promise<unknown> | void }) {
  const termine = c.bezuege.filter((b) => !b.abgesagt);
  const unter = c.schritte.filter((s) => s.blatt && s.nr.startsWith(`${punkt.nr}.`));
  const relativ = (punkt.blatt ? [punkt] : unter).some((s) => s.tage_vor != null);
  const [f, setF] = useState({ bezug: termine.some((b) => b.id === bezugId) ? bezugId : null, ziel: '', mail: true });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  async function anlegen() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${TCO}/vorstand/aufgaben/aus-checkliste`, { punkt_id: punkt.id, bezug_id: f.bezug, ziel: f.bezug ? null : f.ziel || null, benachrichtigen: f.mail });
      toast(r.text); await onFertig(); onClose();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText={`Als Aufgabe anlegen – ${punkt.nr} ${punkt.titel}`} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || (!f.bezug && relativ && !f.ziel)} onClick={anlegen}>Anlegen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-cl__dialog">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <Text>
          {punkt.blatt ? 'Aus dem Punkt wird eine Aufgabe.' : `Aus den ${unter.length} Unterpunkten werden die Schritte einer Aufgabe „${punkt.titel}“.`}
          {' '}Hinweise, Dokumente und Links gehen mit; verantwortlich wird, wer am Punkt bzw. an der Checkliste steht.
        </Text>
        <label className="portal-cl__feld"><span>Für welchen Termin?</span>
          <Select onChange={(e) => setF({ ...f, bezug: Number((e.detail.selectedOption as HTMLElement).dataset.b) || null })}>
            <Option data-b="" selected={!f.bezug}>ohne Termin (einmalig)</Option>
            {termine.map((b) => <Option key={b.id} data-b={b.id} selected={f.bezug === b.id}>{b.titel} · {dat(b.termin)}</Option>)}
          </Select></label>
        {f.bezug
          ? <Text className="portal-muted portal-small">Mit Termin: Die Aufgabe hält den Haken in der Checkliste aktuell. Erledigte Punkte und Punkte, die schon eine Aufgabe haben, werden übersprungen.</Text>
          : (
            <label className="portal-cl__feld"><span>Zieldatum{relativ ? ' (Pflicht: „x Tage vorher“ rechnet davon)' : ' (nur für „x Tage vorher“)'}</span>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.ziel} onChange={(e) => setF({ ...f, ziel: e.detail.value })} /></label>
          )}
        <CheckBox text="Verantwortliche gleich per E-Mail benachrichtigen" checked={f.mail} onChange={(e) => setF({ ...f, mail: e.target.checked })} />
        <Text className="portal-muted portal-small">
          Die Aufgabe gehört zu keinem Thema und keinem Tagesordnungspunkt. Sie steht unter Vorstandssitzungen → Aufgaben → „Aus Checklisten“ und lässt sich von dort
          in den Themenparkplatz und damit in eine Sitzung aufnehmen.
        </Text>
      </div>
    </Dialog>
  );
}
