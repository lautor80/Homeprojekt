import { useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Dialog, Icon, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { toast } from '@core/toast';
import { EW, type FeldTyp } from './typen';
import './werte.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Administration → Einstellungen → „Eigene Werte: Datenquellen“ (Recht tco.werte:admin): alle Tabellen des Vereins mit
 * Status (freigegeben/gesperrt), Leserecht und Personenbezug. Je Tabelle: freigeben oder sperren, Leserecht wählen (wer es hat,
 * darf die Werte sehen), Felder sperren/freigeben, Feldtexte. Bankdaten, Kennwörter und Schlüssel sind immer gesperrt.
 */
interface DqFeld { name: string; typ: FeldTyp; text: string; gesperrt: boolean; immer: boolean; berechnet: boolean }
interface Dq {
  tabelle: string; name: string; beschreibung: string; bekannt: boolean; freigegeben: boolean; leserecht: string | null; personenbezogen: boolean;
  zeilen: number | null; vorgabe: boolean; geaendert_am: string | null; geaendert_von: string | null;
  verknuepfungen: { feld: string; tabelle: string; name: string; herkunft: 'FK' | 'BEKANNT' }[];
  felder: DqFeld[];
}
interface Antwort { rechte: { id: string; text: string }[]; quellen: Dq[] }

function Pflege({ q, rechte, onClose }: { q: Dq; rechte: Antwort['rechte']; onClose: (gesichert: boolean) => void }) {
  const [name, setName] = useState(q.name);
  const [frei, setFrei] = useState(q.freigegeben);
  const [leserecht, setLeserecht] = useState(q.leserecht ?? '');
  const [gesperrt, setGesperrt] = useState<Set<string>>(new Set(q.felder.filter((f) => f.gesperrt && !f.immer).map((f) => f.name)));
  const [vorgabe, setVorgabe] = useState(q.vorgabe);
  const [texte, setTexte] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const auswahl = useMemo(() => rechte.filter((r) => r.id === leserecht || /:display$/.test(r.id)), [rechte, leserecht]);

  async function sichern() {
    setError(null);
    try {
      const r = await api.put<{ text: string }>(`${EW}/datenquellen/${q.tabelle}`, {
        name: name.trim() || null, freigegeben: frei, leserecht: leserecht || null,
        gesperrt: vorgabe ? null : [...gesperrt], feldtexte: Object.fromEntries(q.felder.map((f) => [f.name, texte[f.name] ?? f.text]).filter(([k, v]) => v && v !== k)),
      });
      toast(r.text);
      onClose(true);
    } catch (e) { setError((e as Error).message); }
  }
  const umschalten = (f: string, an: boolean) => { const s = new Set(gesperrt); if (an) s.add(f); else s.delete(f); setGesperrt(s); setVorgabe(false); };
  const felder = q.felder.filter((f) => !suche || `${f.name} ${f.text}`.toLowerCase().includes(suche.toLowerCase()));

  return (
    <Dialog open headerText={`Datenquelle ${q.tabelle}`} onClose={() => onClose(false)} style={{ width: DIALOG_BREITE.XL }} resizable
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" onClick={sichern}>Sichern</Button>
              <Button design="Transparent" onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <div className="portal-ew__kopf">
        <div><Label>Name</Label><Input style={{ width: '100%' }} value={name} maxlength={120} onInput={(e) => setName(e.target.value)} /></div>
        <div><Label>Leserecht (wer es hat, darf die Werte sehen)</Label>
          <Select style={{ width: '100%' }} onChange={(e) => setLeserecht((e.detail.selectedOption as HTMLElement).dataset.r ?? '')}>
            <Option data-r="" selected={!leserecht}>– bitte wählen –</Option>
            {auswahl.map((r) => <Option key={r.id} data-r={r.id} selected={r.id === leserecht}>{r.text}</Option>)}
          </Select>
        </div>
        <div><Label>Status</Label><CheckBox text="Freigegeben" checked={frei} onChange={(e) => setFrei(e.target.checked)} /></div>
      </div>
      {q.personenbezogen && <MessageStrip design="Information" hideCloseButton className="portal-ew__hinweis">Personenbezogen: nur Kennzahlen über Gruppen mit mindestens 3 Personen.</MessageStrip>}
      {!!q.verknuepfungen.length && (
        <Text className="portal-muted portal-small">Verknüpfungen: {q.verknuepfungen.map((v) => `${v.feld} → ${v.name}${v.herkunft === 'FK' ? ' (Fremdschlüssel)' : ''}`).join(' · ')}</Text>
      )}
      <div className="portal-ew__zeile" style={{ margin: '0.5rem 0' }}>
        <Input style={{ width: '14rem' }} value={suche} placeholder="Feld suchen" onInput={(e) => setSuche(e.target.value)} />
        <Button design="Transparent" icon="reset" disabled={vorgabe} onClick={() => { setVorgabe(true); setGesperrt(new Set(q.felder.filter((f) => f.gesperrt && !f.immer).map((f) => f.name))); }}>Vorgabe der Sperren</Button>
        {vorgabe && <Text className="portal-muted portal-small">Sperren nach Vorgabe (Kontaktdaten, Namen, Freitexte)</Text>}
      </div>
      <div className="portal-tabrahmen"><table className="portal-ew__tabelle">
        <thead><tr><th>Feld</th><th>Typ</th><th>Text</th><th>Gesperrt</th></tr></thead>
        <tbody>
          {felder.map((f) => (
            <tr key={f.name}>
              <td><code>{f.name}</code>{f.berechnet && <span className="portal-muted portal-small"> (berechnet)</span>}</td>
              <td><span className="portal-small">{f.typ}</span></td>
              <td><Input style={{ width: '100%' }} value={texte[f.name] ?? f.text} maxlength={80} onInput={(e) => setTexte({ ...texte, [f.name]: e.target.value })} /></td>
              <td>{f.immer ? <ObjectStatus state="Negative" icon={<Icon name="locked" />}>immer</ObjectStatus>
                : <CheckBox checked={gesperrt.has(f.name)} accessibleName={`${f.name} gesperrt`} onChange={(e) => umschalten(f.name, e.target.checked)} />}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </Dialog>
  );
}

export function Datenquellen() {
  const [d, setD] = useState<Antwort | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wahl, setWahl] = useState<Dq | null>(null);
  const [nurFrei, setNurFrei] = useState(false);
  const laden = () => api.get<Antwort>(`${EW}/datenquellen`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active />;
  const recht = (id: string | null) => (id ? d.rechte.find((r) => r.id === id)?.text ?? id : '–');
  const liste = d.quellen.filter((q) => !nurFrei || q.freigegeben);
  return (
    <div>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Aus freigegebenen Tabellen lassen sich in der App „Eigene Werte“ Kennzahlen, Diagramme und Tabellen bauen. Ansehen darf sie, wer das
        Leserecht der Tabelle hat. Bankdaten, Kennwörter und Schlüssel sind immer gesperrt; Kontaktdaten, Namen und Freitexte sind vorgabemäßig gesperrt.
      </MessageStrip>
      <CheckBox text="Nur freigegebene" checked={nurFrei} onChange={(e) => setNurFrei(e.target.checked)} />
      <div className="portal-tabrahmen"><table className="portal-ew__tabelle portal-ew__liste">
        <thead><tr><th>Tabelle</th><th>Status</th><th>Leserecht</th><th>Personen</th><th className="portal-ew__zahl">Zeilen</th><th className="portal-ew__zahl">Felder</th></tr></thead>
        <tbody>
          {liste.map((q) => (
            <tr key={q.tabelle} className="portal-ew__klick" onClick={() => setWahl(q)}>
              <td><b>{q.name}</b> <span className="portal-muted portal-small">{q.tabelle}</span></td>
              <td><ObjectStatus state={q.freigegeben ? 'Positive' : 'None'} icon={<Icon name={q.freigegeben ? 'unlocked' : 'locked'} />}>{q.freigegeben ? 'freigegeben' : 'gesperrt'}</ObjectStatus></td>
              <td className="portal-small">{recht(q.leserecht)}</td>
              <td>{q.personenbezogen ? 'ja' : ''}</td>
              <td className="portal-ew__zahl">{q.zeilen?.toLocaleString('de-DE') ?? ''}</td>
              <td className="portal-ew__zahl">{q.felder.filter((f) => !f.gesperrt).length} / {q.felder.length}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {wahl && <Pflege q={wahl} rechte={d.rechte} onClose={(neu) => { setWahl(null); if (neu) laden(); }} />}
    </div>
  );
}
