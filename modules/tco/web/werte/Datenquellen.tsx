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
 * Gruppiert nach Bereich wie die Tabellenansicht; je Bereich „Alle freigeben“ mit dem Anzeigerecht der jeweiligen App (#656, Stufe 3).
 */
interface DqFeld { name: string; typ: FeldTyp; text: string; gesperrt: boolean; immer: boolean; berechnet: boolean }
interface Dq {
  tabelle: string; name: string; beschreibung: string; bekannt: boolean; freigegeben: boolean; leserecht: string | null; personenbezogen: boolean;
  /** Bereich und App wie im Baum der Tabellenansicht; vorschlag = Anzeigerecht der App (#656, Stufe 3) */
  bereich: string; app: string; vorschlag: string | null;
  /** nimmt an „Alle freigeben“ teil (nicht: System, Ablage der Auswertungen/Cockpits) */
  sammel: boolean;
  zeilen: number | null; vorgabe: boolean; geaendert_am: string | null; geaendert_von: string | null;
  verknuepfungen: { feld: string; tabelle: string; name: string; herkunft: 'FK' | 'BEKANNT' | 'SCHLUESSEL' }[];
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

/** „TC Oberthal › Rechnungen verwalten: Rechnungen verwalten anzeigen: …“ → „Rechnungen verwalten: Rechnungen verwalten anzeigen“ */
const kurz = (t: string) => t.replace(/^[^›]*›\s*/, '').split(/:|\s[–(]/).slice(0, 2).join(':');

/** Bestätigung „Bereich freigeben“: zeigt, welche Tabellen mit welchem Leserecht freigegeben werden */
function BereichFreigeben({ bereich, quellen, recht, onClose }: { bereich: string; quellen: Dq[]; recht: (id: string | null) => string; onClose: (neu: boolean) => void }) {
  const [error, setError] = useState<string | null>(null);
  const offen = quellen.filter((q) => !q.freigegeben && q.sammel);
  const mit = offen.filter((q) => q.leserecht ?? q.vorschlag);
  const ohne = offen.filter((q) => !(q.leserecht ?? q.vorschlag));
  async function los() {
    try {
      const r = await api.post<{ text: string }>(`${EW}/datenquellen/bereich`, { bereich });
      toast(r.text);
      onClose(true);
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Dialog open headerText={`Bereich „${bereich}“ freigeben`} onClose={() => onClose(false)} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!mit.length} onClick={los}>{mit.length} freigeben</Button>
              <Button design="Transparent" onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <Text>Diese Tabellen werden für Auswertungen freigegeben. Sehen darf die Werte, wer das Leserecht hat – vorgeschlagen ist das
        Anzeigerecht der App. Feldsperren bleiben bei der Vorgabe; personenbezogene Werte nur ab 3 Personen.</Text>
      <ul className="portal-ew__bereich-liste">
        {mit.map((q) => <li key={q.tabelle}><b>{q.name}</b> <span className="portal-muted portal-small">Leserecht: {kurz(recht(q.leserecht ?? q.vorschlag))}</span></li>)}
      </ul>
      {ohne.length > 0 && <MessageStrip design="Critical" hideCloseButton>Ohne Leserecht, bleiben gesperrt (einzeln pflegen): {ohne.map((q) => q.name).join(', ')}</MessageStrip>}
    </Dialog>
  );
}

export function Datenquellen() {
  const [d, setD] = useState<Antwort | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wahl, setWahl] = useState<Dq | null>(null);
  const [nurFrei, setNurFrei] = useState(false);
  const [bereich, setBereich] = useState<string | null>(null);
  const laden = () => api.get<Antwort>(`${EW}/datenquellen`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active />;
  const recht = (id: string | null) => (id ? d.rechte.find((r) => r.id === id)?.text ?? id : '–');
  const liste = d.quellen.filter((q) => !nurFrei || q.freigegeben);
  const bereiche = [...new Set(liste.map((q) => q.bereich))].sort((a, b) => a.localeCompare(b, 'de'));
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
        {bereiche.map((b) => { const alle = d.quellen.filter((q) => q.bereich === b); const frei = alle.filter((q) => q.freigegeben).length; return (
        <tbody key={b}>
          <tr className="portal-ew__bereich">
            <th colSpan={6} scope="rowgroup">
              <span>{b}</span> <span className="portal-muted portal-small">{frei} von {alle.length} freigegeben</span>
              {alle.some((q) => !q.freigegeben && q.sammel) && <Button design="Transparent" icon="unlocked" onClick={() => setBereich(b)}>Alle freigeben</Button>}
            </th>
          </tr>
          {liste.filter((q) => q.bereich === b).map((q) => (
            <tr key={q.tabelle} className="portal-ew__klick" onClick={() => setWahl(q)}>
              <td><b>{q.name}</b> <span className="portal-muted portal-small">{q.app}{q.name !== q.tabelle ? ` · ${q.tabelle}` : ''}</span></td>
              <td><ObjectStatus state={q.freigegeben ? 'Positive' : 'None'} icon={<Icon name={q.freigegeben ? 'unlocked' : 'locked'} />}>{q.freigegeben ? 'freigegeben' : 'gesperrt'}</ObjectStatus></td>
              <td className="portal-small">{recht(q.leserecht)}</td>
              <td>{q.personenbezogen ? 'ja' : ''}</td>
              <td className="portal-ew__zahl">{q.zeilen?.toLocaleString('de-DE') ?? ''}</td>
              <td className="portal-ew__zahl">{q.felder.filter((f) => !f.gesperrt).length} / {q.felder.length}</td>
            </tr>
          ))}
        </tbody>); })}
      </table></div>
      {bereich && <BereichFreigeben bereich={bereich} quellen={d.quellen.filter((q) => q.bereich === bereich)} recht={recht}
                                    onClose={(neu) => { setBereich(null); if (neu) laden(); }} />}
      {wahl && <Pflege q={wahl} rechte={d.rechte} onClose={(neu) => { setWahl(null); if (neu) laden(); }} />}
    </div>
  );
}
