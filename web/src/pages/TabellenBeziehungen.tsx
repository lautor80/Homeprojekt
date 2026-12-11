import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Label, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '../api';
import { Flussgrafik, type FlussGrafikKante, type FlussGrafikKnoten, type FlussStatus } from '../components/Flussgrafik';

/**
 * Beziehungen in der Tabellenansicht (#641, Teil 2):
 * - ohne Wert: welche Tabellen auf diese verweisen (rechts) und auf welche sie verweist (links) – Klick öffnet die andere Tabelle;
 * - mit Wert (Spalte + Wert): Datensatz-Fluss wie ein Belegfluss – die gefundenen Sätze in der Mitte, verknüpfte Sätze links/rechts.
 *   Klick auf einen Satz klappt seine Verknüpfungen auf, „Nächster Schritt“ alle noch offenen. Gestrichelt = fachlicher Schlüssel
 *   (gleichnamige Spalte ohne Fremdschlüssel in der Datenbank), durchgezogen = Fremdschlüssel.
 */
interface Ref { schema: string; tabelle: string }
interface Beziehung { id: string; art: 'FK' | 'SCHLUESSEL'; kind: Ref; spalten: string[]; eltern: Ref; elternSpalten: string[] }
interface Knoten {
  id: string; schema: string; tabelle: string; schluessel: Record<string, string>; schluesselText: string;
  titel: string | null; status: string | null; statusArt: FlussStatus; weitere?: number;
}
interface Kante { von: string; nach: string; text: string; art: Beziehung['art'] }
export interface TabellenInfo { schema: string; tabelle: string; beschreibung: string | null; bereich: string; app: string }
interface SpalteKurz { name: string; schluessel: number | null; schutz: string | null }

/** höchstens so viele Sätze in der Grafik – danach nur noch gezielt aufklappen */
const MAX_KNOTEN = 300;
const nameVon = (r: Ref) => `${r.schema}.${r.tabelle}`;
const kuerzeListe = (l: string[]) => (l.length > 3 ? `${l.slice(0, 3).join(', ')} …` : l.join(', '));

export function TabellenBeziehungen({ schema, tabelle, spalten, liste, start, onTabelle, onSatz }: {
  schema: string; tabelle: string; spalten: SpalteKurz[]; liste: TabellenInfo[];
  /** Start von außen (z. B. aus einem Eintrag): Spalte und Wert, nr zählt hoch, damit derselbe Wert erneut startet */
  start?: { spalte: string; wert: string; nr: number } | null;
  onTabelle: (name: string) => void;
  onSatz: (k: { schema: string; tabelle: string; schluessel: Record<string, string> }) => void;
}) {
  const info = useMemo(() => new Map(liste.map((t) => [nameVon(t), t])), [liste]);
  const kopf = (r: Ref) => { const t = info.get(nameVon(r)); return t ? `${t.app} · ${r.tabelle}` : nameVon(r); };
  const suchbar = spalten.filter((s) => !s.schutz);
  const ersteSpalte = (suchbar.find((s) => s.schluessel === 1) ?? suchbar[0])?.name ?? '';
  const [spalte, setSpalte] = useState(ersteSpalte);
  const [wert, setWert] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // ------------------------------------------------------------ Tabellenebene
  const [bez, setBez] = useState<{ eltern: Beziehung[]; kinder: Beziehung[] } | null>(null);
  /** aufgeklappte Bereichsgruppen (bei vielen verknüpften Tabellen erscheinen sie je Bereich zusammengefasst) */
  const [gruppenOffen, setGruppenOffen] = useState<Set<string>>(new Set());
  useEffect(() => {
    setBez(null); setGruppenOffen(new Set()); setSaetze(null); setFehler(null); setSpalte(ersteSpalte); setWert('');
    api.get<{ eltern: Beziehung[]; kinder: Beziehung[] }>(`/api/admin/tabellen/${encodeURIComponent(schema)}/${encodeURIComponent(tabelle)}/beziehungen`)
      .then(setBez).catch((e) => setFehler((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, tabelle]);

  const tabGrafik = useMemo(() => {
    if (!bez) return null;
    const ich = nameVon({ schema, tabelle });
    const t0 = info.get(ich);
    const knoten = new Map<string, FlussGrafikKnoten>([[ich, { id: ich, stufe: 0, kopf: t0 ? `${t0.bereich} · ${t0.app}` : schema, titel: ich, text: t0?.beschreibung ?? undefined, status: 'Information' }]]);
    const kanten = new Map<string, FlussGrafikKante & { texte: string[] }>();
    const hinzu = (r: Ref, stufe: number, von: string, nach: string, b: Beziehung) => {
      const n = nameVon(r);
      if (n === ich) return;
      const t = info.get(n);
      if (!knoten.has(n)) knoten.set(n, { id: n, stufe, kopf: t ? `${t.bereich} · ${t.app}` : r.schema, titel: n, text: t?.beschreibung ?? undefined, status: 'None' });
      const key = `${von}>${nach}`;
      const k = kanten.get(key) ?? { von, nach, texte: [], gestrichelt: true };
      k.texte.push(b.spalten.join(', '));
      if (b.art === 'FK') k.gestrichelt = false;
      kanten.set(key, k);
    };
    // viele Nachbarn auf einer Seite (z. B. 60 Tabellen mit adrnr): je Bereich ein Gruppenknoten, Klick klappt ihn auf
    const seite = (liste: Beziehung[], andere: (b: Beziehung) => Ref, stufe: number) => {
      const tabellen = [...new Set(liste.map((b) => nameVon(andere(b))))].filter((n) => n !== ich);
      const gruppieren = tabellen.length > 10;
      for (const b of liste) {
        const r = andere(b);
        const n = nameVon(r);
        const bereich = info.get(n)?.bereich ?? r.schema;
        const gid = `G${stufe}:${r.schema}:${bereich}`;
        if (!gruppieren || gruppenOffen.has(gid)) { hinzu(r, stufe, stufe < 0 ? n : ich, stufe < 0 ? ich : n, b); continue; }
        if (n === ich) continue;
        const inGruppe = tabellen.filter((t) => (info.get(t)?.bereich ?? t.split('.')[0]) === bereich && t.startsWith(`${r.schema}.`));
        if (!knoten.has(gid)) {
          knoten.set(gid, { id: gid, stufe, kopf: `${r.schema} · ${bereich}`, titel: inGruppe.length === 1 ? inGruppe[0] : `${inGruppe.length} Tabellen`,
            text: inGruppe.length === 1 ? undefined : kuerzeListe(inGruppe.map((t) => t.split('.')[1])), status: 'None' });
        }
        const key = stufe < 0 ? `${gid}>${ich}` : `${ich}>${gid}`;
        const k = kanten.get(key) ?? { von: stufe < 0 ? gid : ich, nach: stufe < 0 ? ich : gid, texte: [], gestrichelt: true };
        k.texte.push(b.spalten.join(', '));
        if (b.art === 'FK') k.gestrichelt = false;
        kanten.set(key, k);
      }
    };
    seite(bez.eltern, (b) => b.eltern, -1);
    seite(bez.kinder, (b) => b.kind, 1);
    return { knoten: [...knoten.values()], kanten: [...kanten.values()].map((k) => ({ ...k, text: [...new Set(k.texte)].join(' / ') })) };
  }, [bez, info, schema, tabelle, gruppenOffen]);

  // ------------------------------------------------------------ Datensatz-Fluss
  const [saetze, setSaetze] = useState<{ knoten: Map<string, Knoten & { stufe: number }>; kanten: Kante[]; offen: Set<string> } | null>(null);
  const [aktiv, setAktiv] = useState<string | null>(null);

  /** Antwort einmischen: neue Knoten eine Stufe neben dem Knoten, mit dem sie verbunden sind */
  function einmischen(alt: NonNullable<typeof saetze>, neu: { knoten: Knoten[]; kanten: Kante[] }, erweitert: string[]) {
    const knoten = new Map(alt.knoten);
    const kanten = [...alt.kanten];
    const offen = new Set(alt.offen);
    for (const id of erweitert) offen.delete(id);
    const roh = new Map(neu.knoten.map((k) => [k.id, k]));
    const schluessel = new Set(kanten.map((k) => `${k.von}>${k.nach}>${k.text}`));
    let geaendert = true;
    while (geaendert) {
      geaendert = false;
      for (const k of neu.kanten) {
        const a = knoten.get(k.von); const b = knoten.get(k.nach);
        if (a && !b && roh.has(k.nach)) { knoten.set(k.nach, { ...roh.get(k.nach)!, stufe: a.stufe + 1 }); if (!roh.get(k.nach)!.weitere) offen.add(k.nach); geaendert = true; }
        if (b && !a && roh.has(k.von)) { knoten.set(k.von, { ...roh.get(k.von)!, stufe: b.stufe - 1 }); if (!roh.get(k.von)!.weitere) offen.add(k.von); geaendert = true; }
      }
    }
    for (const k of neu.kanten) {
      const s = `${k.von}>${k.nach}>${k.text}`;
      if (knoten.has(k.von) && knoten.has(k.nach) && !schluessel.has(s)) { kanten.push(k); schluessel.add(s); }
    }
    return { knoten, kanten, offen };
  }

  async function erweitern(stand: NonNullable<typeof saetze>, ids: string[]) {
    const auswahl = ids.filter((id) => stand.offen.has(id)).slice(0, 30);
    if (!auswahl.length) return stand;
    if (stand.knoten.size >= MAX_KNOTEN) { setFehler(`Die Grafik zeigt schon ${MAX_KNOTEN} Sätze – bitte mit einem genaueren Startwert neu beginnen.`); return stand; }
    const r = await api.post<{ knoten: Knoten[]; kanten: Kante[] }>('/api/admin/tabellen/fluss', {
      erweitern: auswahl.map((id) => { const k = stand.knoten.get(id)!; return { schema: k.schema, tabelle: k.tabelle, schluessel: k.schluessel }; }),
    });
    return einmischen(stand, r, auswahl);
  }

  async function starten(sp = spalte, w = wert) {
    if (!sp || !w.trim()) { setFehler('Bitte Spalte und Wert angeben.'); return; }
    setBusy(true); setFehler(null); setAktiv(null);
    try {
      const r = await api.post<{ start: string[]; knoten: Knoten[] }>('/api/admin/tabellen/fluss', { start: { schema, tabelle, spalte: sp, wert: w.trim() } });
      const knoten = new Map(r.knoten.map((k) => [k.id, { ...k, stufe: 0 }]));
      const stand = { knoten, kanten: [] as Kante[], offen: new Set(r.knoten.filter((k) => !k.weitere).map((k) => k.id)) };
      // gleich den ersten Schritt zeigen: Verknüpfungen der gefundenen Sätze
      setSaetze(await erweitern(stand, r.start));
      if (r.start.length === 1) setAktiv(r.start[0]);
    } catch (e) { setFehler((e as Error).message); setSaetze(null); } finally { setBusy(false); }
  }

  // Start von außen (Eintrag → „Beziehungen“)
  useEffect(() => {
    if (!start) return;
    setSpalte(start.spalte); setWert(start.wert);
    void starten(start.spalte, start.wert);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.nr]);

  async function naechsterSchritt(ids?: string[]) {
    if (!saetze) return;
    setBusy(true); setFehler(null);
    try { setSaetze(await erweitern(saetze, ids ?? [...saetze.offen])); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  const satzGrafik = useMemo(() => {
    if (!saetze) return null;
    const knoten: FlussGrafikKnoten[] = [...saetze.knoten.values()].map((k) => (k.weitere
      ? { id: k.id, stufe: k.stufe, kopf: kopf(k), titel: `+ ${k.weitere} weitere`, text: 'in der Tabelle ansehen', blass: true }
      : { id: k.id, stufe: k.stufe, kopf: kopf(k), titel: k.schluesselText, text: [k.titel, k.status].filter(Boolean).join(' · ') || undefined, status: k.statusArt }));
    return { knoten, kanten: saetze.kanten.map((k) => ({ von: k.von, nach: k.nach, text: k.text, gestrichelt: k.art === 'SCHLUESSEL' })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saetze, info]);

  const gewaehlt = aktiv ? saetze?.knoten.get(aktiv) : undefined;
  function klickSatz(id: string) {
    setAktiv(id);
    const k = saetze?.knoten.get(id);
    if (k && !k.weitere && saetze?.offen.has(id)) void naechsterSchritt([id]);
  }

  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      <div className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}
           onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void starten(); } }}>
        <Label showColon>Ausgehend von</Label>
        <Select style={{ width: '12rem' }} onChange={(e) => setSpalte((e.detail.selectedOption as HTMLElement).dataset.v ?? '')}>
          {suchbar.map((s) => <Option key={s.name} data-v={s.name} selected={s.name === spalte}>{s.name}</Option>)}
        </Select>
        <Input data-kein-autofill value={wert} placeholder="Wert, z. B. Mitgliedsnummer" style={{ width: '14rem' }} onInput={(e) => setWert(e.target.value)} showClearIcon />
        <Button design="Emphasized" icon="org-chart" loading={busy} onClick={() => starten()}>Anzeigen</Button>
        {saetze && <Button icon="process" disabled={busy || !saetze.offen.size} onClick={() => naechsterSchritt()}
                           tooltip="Verknüpfungen aller noch nicht aufgeklappten Sätze zeigen">Nächster Schritt{saetze.offen.size ? ` (${saetze.offen.size})` : ''}</Button>}
        {saetze && <Button design="Transparent" icon="reset" onClick={() => { setSaetze(null); setAktiv(null); setWert(''); }}>Tabellen-Beziehungen</Button>}
        <Text className="portal-muted portal-small">
          {saetze ? 'Satz anklicken: Verknüpfungen aufklappen · gestrichelt = fachlicher Schlüssel, durchgezogen = Fremdschlüssel'
            : 'Ohne Wert: verknüpfte Tabellen – Tabelle anklicken öffnet sie, Bereich anklicken klappt ihn auf · mit Wert: verknüpfte Einträge wie ein Belegfluss'}
        </Text>
      </div>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {gewaehlt && (
        <div className="portal-row" style={{ gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <Text><b>{gewaehlt.weitere ? `${gewaehlt.weitere} weitere in ${nameVon(gewaehlt)}` : `${nameVon(gewaehlt)} ${gewaehlt.schluesselText}`}</b>{gewaehlt.titel ? ` – ${gewaehlt.titel}` : ''}</Text>
          {!gewaehlt.weitere && saetze?.offen.has(gewaehlt.id) && <Button icon="org-chart" disabled={busy} onClick={() => naechsterSchritt([gewaehlt.id])}>Verknüpfungen zeigen</Button>}
          {gewaehlt.weitere
            ? <Button icon="table-view" onClick={() => onTabelle(nameVon(gewaehlt))}>Tabelle öffnen</Button>
            : gewaehlt.schluessel.ctid === undefined && <Button icon="detail-view" onClick={() => onSatz(gewaehlt)}>In der Tabellenansicht öffnen</Button>}
        </div>
      )}
      {saetze && satzGrafik
        ? <Flussgrafik knoten={satzGrafik.knoten} kanten={satzGrafik.kanten} aktiv={aktiv} onKlick={klickSatz} />
        : tabGrafik && (tabGrafik.knoten.length > 1
          ? <Flussgrafik knoten={tabGrafik.knoten} kanten={tabGrafik.kanten} aktiv={nameVon({ schema, tabelle })} onKlick={(id) => {
                           if (id.startsWith('G')) setGruppenOffen((g) => new Set([...g, id]));
                           else if (id !== nameVon({ schema, tabelle })) onTabelle(id);
                         }} />
          : <Text className="portal-muted">Keine Beziehungen zu anderen Tabellen bekannt.</Text>)}
    </div>
  );
}
