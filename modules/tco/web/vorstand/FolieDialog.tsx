/**
 * Pflegemaske einer Folie (Eintragsart FOLIE im Tagesordnungspunkt): Titel, Kopfzeile, Jahr, Layout (26 Layouts und eigene Layouts als
 * Miniaturen), Inhalt je Bereich (Kennzahl, Große Zahl, Diagramm, Tabelle aus dem Katalog der Präsentationen – je mit
 * Schalter „Vorjahr“ –, Text, Bild aus den Anlagen, Beschluss des TOP, Quelle für Personen/Zeitstrahl/Aufgaben,
 * Tagesordnung automatisch) und Sprechernotizen – rechts die Voransicht, wie sie in PowerPoint erscheint.
 * Diagramm-Bereiche können Festwerte tragen („Zur Folie“ aus einem Diagramm ohne Katalog-Eintrag, `daten`): Sie stehen als
 * erste Auswahl „Festwerte: …“ im Inhalt; die Wahl eines Katalog-Diagramms ersetzt sie. Ab zwei Säulenreihen schaltet
 * „Säulen gestapelt“ zwischen nebeneinander und übereinander um.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, CheckBox, Dialog, Input, MessageStrip, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { toast } from '@core/toast';
import { dateiLesen, herunterladen } from '../util';
import {
  BEREICH_TYPEN, FREI_CODE, KATALOG_TYPEN, LAYOUTS, QUELLEN, aufteilungAusLayout, downloadText, eigenesLayout, folieNormalisieren, folienUrl, layoutVon, leereBereiche, quelleVon,
  type BereichTyp, type EigeneAufteilung, type EigenesLayout, type DiagrammArt, type FolieBereich, type FolieDaten, type FolienDownload, type FolienKatalog, type KatalogEintrag,
  type Quelle, type QuelleTyp, zahlenJahr,
} from '../folien/folien';
import { FolieVoransicht, LayoutMini, useFolienVoransicht } from '../folien/FolieVoransicht';
import { AufteilungEditor, mitVorgaben } from '../folien/AufteilungEditor';
import { ImmichAuswahl } from '../immich/ImmichAuswahl';
import { VS, type Anlage, type Eintrag, type SitzungDetail, type Top } from './typen';
import './vorstand.css';
import { DIALOG_BREITE } from '@core/geraet';

const KATALOG_ART: Partial<Record<BereichTyp, keyof Omit<FolienKatalog, 'layouts' | 'eigene' | 'immich'>>> = { KENNZAHL: 'kpis', ZAHL: 'kpis', DIAGRAMM: 'diagramme', TABELLE: 'tabellen' };
/** Hinweise unter automatischen Inhalten */
const AUTO_HILFE: Partial<Record<Quelle | 'AGENDA', string>> = {
  AGENDA: 'Automatisch: alle Tagesordnungspunkte der Sitzung, dieser Punkt hervorgehoben.',
  JUBILARE: 'Vereinsjubiläen seit der letzten Generalversammlung bis zum Tag dieser Sitzung (ohne frühere GV: 12 Monate).',
  VORSTAND: 'Mitglieder der Vorstandsgruppe mit Rolle.',
  KALENDER: 'Bis zu 6 Termine des Vereinskalenders ab dem Sitzungstag für 6 Monate (ohne Training, Mannschaftsspiele und Abgesagtes).',
  TOP: 'Nicht erledigte Aufgaben dieses Tagesordnungspunkts als Tabelle Aufgabe · Verantwortlich · Fällig.',
  SITZUNG: 'Nicht erledigte Aufgaben aller Tagesordnungspunkte der Sitzung (mit TOP-Nummer).',
};
/** Eingabehilfe für eigene Listen */
const TEXT_HILFE: Partial<Record<QuelleTyp, string>> = {
  PERSONEN: 'Je Zeile eine Person: „Name – Zusatz“ (z. B. Rolle), höchstens 24.',
  ZEITSTRAHL: 'Je Zeile ein Termin: „TT.MM.JJJJ Text“, höchstens 6.',
};
const leerBereich = (z: string, typ: BereichTyp): FolieBereich => ({ z, typ, schluessel: null, text: null, anlage_id: null });
const ART_TEXT: Record<DiagrammArt, string> = { LINIE: 'Linie', SAEULEN: 'Säulen', KOMBI: 'Kombi' };
/** Wert der Auswahl „Festwerte“ im Inhalt eines Diagramm-Bereichs */
const FEST = '__FESTWERTE__';

export function FolieDialog({ s, top, eintrag, onClose, onGesichert, onAnlagen }: {
  s: SitzungDetail; top: Top;
  /** gesicherte Folie bearbeiten; ohne: neue Folie (Layout L06, Kopfzeile „TOP n · Titel“) */
  eintrag?: Eintrag;
  onClose: () => void;
  /** nach dem Sichern (Sitzung neu laden) */
  onGesichert: () => void;
  /** nach dem Hochladen eines Bildes: Sitzung neu laden (Anlagen), der Dialog bleibt offen */
  onAnlagen?: () => unknown;
}) {
  const start = useMemo(() => folieNormalisieren(eintrag?.folie ?? { layout: 'L06', titel: eintrag?.text ?? '', kopf: `TOP ${top.nr} · ${top.titel}` }), [eintrag, top]);
  const [titel, setTitel] = useState(eintrag?.text ?? start.titel);
  const [kopf, setKopf] = useState(start.kopf ?? '');
  const [jahr, setJahr] = useState(start.jahr ? String(start.jahr) : '');
  const [notizen, setNotizen] = useState(start.notizen ?? '');
  const [layout, setLayout] = useState(start.layout);
  /** eigene Aufteilung (nur Layout FREI, #655) */
  const [eigen, setEigen] = useState<EigeneAufteilung | null>(start.eigen ?? null);
  /** gesicherte eigene Layouts (Katalog, nach Sichern/Löschen neu geladen) */
  const [eigene, setEigene] = useState<EigenesLayout[] | null>(null);
  const [layoutName, setLayoutName] = useState(start.eigen?.name ?? '');
  const [bereiche, setBereiche] = useState<FolieBereich[]>(start.bereiche);
  const [katalog, setKatalog] = useState<FolienKatalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const jahrZahl = /^\d{4}$/.test(jahr.trim()) ? Number(jahr.trim()) : null;
  // leer: Berichtsjahr der Sitzung (GV: Vorjahr) – wie der Server (folieAufloesen)
  const vorgabeJahr = zahlenJahr(s.art, s.jahr);
  const katalogJahr = jahrZahl ?? vorgabeJahr;
  useEffect(() => {
    let aktiv = true;
    api.get<FolienKatalog>(folienUrl.katalog(katalogJahr)).then((k) => { if (aktiv) setKatalog(k); }).catch((e: Error) => { if (aktiv) setFehler(e.message); });
    return () => { aktiv = false; };
  }, [katalogJahr]);

  const folie: FolieDaten = useMemo(
    // eigene Aufteilung: Vorgabe je Bereich = gewählter Typ (so zeigt die Miniatur der Folie die echten Typen)
    () => folieNormalisieren({ layout, titel, kopf, jahr: jahrZahl, notizen, bereiche, eigen: eigen && { ...eigen, bereiche: mitVorgaben(eigen, Object.fromEntries(bereiche.map((x) => [x.z, x.typ]))) } }),
    [layout, titel, kopf, jahrZahl, notizen, bereiche, eigen],
  );
  // Sprechernotizen erscheinen nicht auf der Folie – ändern sie sich, braucht es keine neue Voransicht
  const anfrage = useMemo(() => ({ top_id: top.id, folie: { ...folie, notizen: null } }), [top.id, folie]);
  const vorschau = useFolienVoransicht(anfrage, 400);
  const lay = layoutVon(layout, eigen);
  const frei = layout === FREI_CODE;
  const eigeneListe = eigene ?? katalog?.eigene ?? [];
  const typen = Object.fromEntries(bereiche.map((b) => [b.z, b.typ]));
  const leer = leereBereiche(folie);

  /** Beschlüsse dieses TOP (Auswahl für den Bereich „Beschluss“) */
  const beschluesse = useMemo(() => top.eintraege.filter((e) => e.art === 'BESCHLUSS'), [top.eintraege]);

  /** Bilder: Anlagen dieses TOP, dann der Sitzung (nur hochgeladene Bilder, keine Verknüpfungen) */
  const bilder = useMemo(() => {
    const bild = (a: Anlage) => !a.url && a.mime.startsWith('image/');
    return [...s.anlagen.filter((a) => bild(a) && a.top_id === top.id), ...s.anlagen.filter((a) => bild(a) && a.top_id == null)];
  }, [s.anlagen, top.id]);

  /** Bild direkt hochladen (oder am Handy fotografieren): wird Anlage dieses TOP und gleich in den Bereich gesetzt */
  const bildDatei = useRef<HTMLInputElement>(null);
  const bildZiel = useRef<string | null>(null);
  async function bildHochladen(f: File | undefined) {
    const z = bildZiel.current;
    if (!f || !z) return;
    if (!f.type.startsWith('image/')) { setFehler('Bitte ein Bild wählen (PNG, JPEG oder GIF).'); return; }
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string; ids?: number[] }>(`${VS}/sitzungen/${s.id}/anlagen`, { top_id: top.id, bild: true, dateien: [{ name: f.name || 'Foto.jpg', data: await dateiLesen(f) }] });
      await onAnlagen?.();
      if (r.ids?.[0]) bereichSetzen(z, { anlage_id: r.ids[0] });
      toast('Bild hochgeladen und als Anlage zum Tagesordnungspunkt gesichert.');
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  /** Bereich, für den gerade ein Foto aus Immich gewählt wird */
  const [immichZiel, setImmichZiel] = useState<string | null>(null);
  async function ausImmich(foto: { id: string }) {
    const z = immichZiel;
    setImmichZiel(null);
    if (!z) return;
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string; ids?: number[] }>(`${VS}/sitzungen/${s.id}/anlagen/immich`, { top_id: top.id, foto: foto.id });
      await onAnlagen?.();
      if (r.ids?.[0]) bereichSetzen(z, { anlage_id: r.ids[0] });
      toast(`${r.text} Das Portal speichert nur die Verknüpfung.`);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  const layoutWaehlen = (code: string, neuEigen?: EigeneAufteilung) => {
    if (code === layout && !neuEigen) return;
    const n = folieNormalisieren({ layout: code, bereiche, eigen: neuEigen });
    setLayout(n.layout);
    setEigen(n.eigen ?? null);
    if (n.eigen) setLayoutName(n.eigen.name ?? '');
    setBereiche(n.bereiche);
  };
  /** eigene Aufteilung: vom aktuellen Layout ausgehend (Inhalte bleiben), sonst die bisherige */
  const eigeneStarten = () => {
    if (frei) return;
    layoutWaehlen(FREI_CODE, { ...aufteilungAusLayout(layout), bereiche: aufteilungAusLayout(layout).bereiche.map((b) => ({ ...b, vorgabe: typen[b.z] ?? b.vorgabe })) });
  };
  /** Raster geändert: Bereiche anpassen (neue Bereiche mit ihrer Vorgabe, entfernte fallen weg) */
  const aufteilungAendern = (a: EigeneAufteilung) => {
    const n = folieNormalisieren({ layout: FREI_CODE, bereiche, eigen: { ...a, name: eigen?.name ?? null } });
    setEigen(n.eigen ?? null);
    setBereiche(n.bereiche);
  };
  async function eigeneLaden() {
    const r = await api.get<{ eigene: EigenesLayout[] }>(folienUrl.layouts);
    setEigene(r.eigene);
  }
  async function layoutSichern() {
    if (!eigen || !layoutName.trim()) return;
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ id: number; text: string }>(folienUrl.layouts, { name: layoutName.trim(), bereiche: mitVorgaben(eigen, typen) });
      setEigen({ ...eigen, name: layoutName.trim() });
      toast(r.text);
      await eigeneLaden();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  async function layoutLoeschen(l: EigenesLayout) {
    setBusy(true); setFehler(null);
    try {
      const r = await api.del<{ text: string }>(`${folienUrl.layouts}/${l.id}`);
      toast(r.text);
      await eigeneLaden();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const bereichSetzen = (z: string, neu: Partial<FolieBereich>) => setBereiche((alt) => alt.map((b) => (b.z === z ? { ...b, ...neu } : b)));

  async function laden() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<FolienDownload>(folienUrl.pptx, { top_id: top.id, folie });
      herunterladen(r.name, r.datei);
      toast(downloadText(r));
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const body = { art: 'FOLIE' as const, text: titel.trim(), folie };
      if (eintrag) await api.put(`${VS}/eintraege/${eintrag.id}`, body);
      else await api.post(`${VS}/tops/${top.id}/eintraege`, body);
      toast(eintrag ? 'Folie gesichert.' : 'Folie angelegt.');
      onGesichert();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  /** Auswahl aus dem Katalog: „Bereich · Titel“, sortiert wie geliefert */
  const katalogListe = (typ: BereichTyp): KatalogEintrag[] => {
    const art = KATALOG_ART[typ];
    return art && katalog ? katalog[art] : [];
  };

  return (
    <Dialog open headerText={`${eintrag ? 'Folie' : 'Neue Folie'} – TOP ${top.nr} ${top.titel}`} onClose={onClose} style={{ width: DIALOG_BREITE.XXL }}
            footer={<FussLeiste
              startContent={<Button icon="download" disabled={busy} onClick={laden}>Herunterladen (.pptx)</Button>}
              endContent={<>
                <Button design="Emphasized" disabled={!titel.trim() || busy} onClick={sichern}>Sichern</Button>
                <Button onClick={onClose}>Abbrechen</Button>
              </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {immichZiel && <ImmichAuswahl onClose={() => setImmichZiel(null)} onWahl={ausImmich}
                                    hinweis="Das Foto bleibt in Immich; die Folie zeigt eine verkleinerte Fassung ohne Orts- und Kameradaten." />}
      <input ref={bildDatei} type="file" accept="image/png,image/jpeg,image/gif" hidden aria-label="Bild hochladen"
             onChange={(e) => { void bildHochladen(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="portal-vs__folie-dialog">
        <div className="portal-vs__folie-maske">
          <FormGrid>
            <FieldBox label="Titel" required wide><Input value={titel} maxlength={200} placeholder="Überschrift der Folie" onInput={(e) => setTitel(e.target.value)} /></FieldBox>
            <FieldBox label="Kopfzeile"><Input value={kopf} maxlength={200} placeholder={`TOP ${top.nr} · ${top.titel}`} onInput={(e) => setKopf(e.target.value)} /></FieldBox>
            <FieldBox label="Jahr der Zahlen">
              <Input value={jahr} maxlength={4} placeholder={`leer = ${vorgabeJahr} (${vorgabeJahr === s.jahr ? 'Sitzungsjahr' : 'Berichtsjahr'})`} valueState={jahr.trim() && !jahrZahl ? 'Negative' : 'None'}
                     onInput={(e) => setJahr(e.target.value.replace(/\D/g, ''))} />
            </FieldBox>
          </FormGrid>

          <div className="portal-vs__folie-abschnitt">Layout</div>
          <div className="portal-vs__folie-layouts" role="radiogroup" aria-label="Layout">
            {(katalog?.layouts?.length ? katalog.layouts : LAYOUTS).map((l) => (
              <button key={l.code} type="button" role="radio" aria-checked={l.code === layout}
                      className={`portal-vs__folie-lwahl${l.code === layout ? ' portal-vs__folie-lwahl--an' : ''}`}
                      title={l.beschreibung} onClick={() => layoutWaehlen(l.code)}>
                <LayoutMini layout={l} typen={l.code === layout ? typen : undefined} breite={96} />
                <span className="portal-vs__folie-lcode">{l.code}</span>
                <span className="portal-vs__folie-lname">{l.name}</span>
              </button>
            ))}
            {eigeneListe.map((l) => {
              const an = frei && eigen?.name === l.name;
              return (
                <button key={`e${l.id}`} type="button" role="radio" aria-checked={an}
                        className={`portal-vs__folie-lwahl portal-vs__folie-lwahl--eigen${an ? ' portal-vs__folie-lwahl--an' : ''}`}
                        title={`Eigenes Layout${l.von ? ` von ${l.von}` : ''}`} onClick={() => layoutWaehlen(FREI_CODE, { name: l.name, bereiche: l.bereiche })}>
                  <LayoutMini layout={eigenesLayout({ name: l.name, bereiche: l.bereiche })} typen={an ? typen : undefined} breite={96} />
                  <span className="portal-vs__folie-lcode">eigen</span>
                  <span className="portal-vs__folie-lname">{l.name}</span>
                </button>
              );
            })}
            <button type="button" role="radio" aria-checked={frei && !eigeneListe.some((l) => l.name === eigen?.name)}
                    className={`portal-vs__folie-lwahl portal-vs__folie-lwahl--eigen${frei && !eigeneListe.some((l) => l.name === eigen?.name) ? ' portal-vs__folie-lwahl--an' : ''}`}
                    title="Anzahl, Lage und Größe der Bereiche selbst festlegen – ausgehend vom gewählten Layout" onClick={eigeneStarten}>
              {frei && eigen ? <LayoutMini layout={lay} typen={typen} breite={96} /> : <span className="portal-vs__folie-mini portal-vs__folie-eigen-neu" style={{ width: 96, height: 54 }}>+</span>}
              <span className="portal-vs__folie-lcode">eigen</span>
              <span className="portal-vs__folie-lname">Eigene Aufteilung</span>
            </button>
          </div>

          {frei && eigen && (
            <>
              <div className="portal-vs__folie-abschnitt">Aufteilung <span className="portal-muted">frei auf einem Raster von 12 × 6 Feldern, bis 12 Bereiche</span></div>
              <AufteilungEditor wert={eigen} onChange={aufteilungAendern} typen={typen} />
              <div className="portal-vs__folie-eigen-sichern">
                <Input value={layoutName} maxlength={80} placeholder="Name, z. B. „Finanzen 3 + 1“" accessibleName="Name des eigenen Layouts"
                       onInput={(e) => setLayoutName(e.target.value)} />
                <Button icon="save" disabled={busy || !layoutName.trim()} onClick={layoutSichern}
                        tooltip="Aufteilung mit den gewählten Typen als eigenes Layout sichern – für weitere Folien wählbar">
                  {eigeneListe.some((l) => l.name === layoutName.trim()) ? 'Layout aktualisieren' : 'Als Layout sichern'}
                </Button>
                {(() => {
                  const g = eigeneListe.find((l) => l.name === layoutName.trim());
                  return g ? <Button icon="delete" design="Transparent" disabled={busy} onClick={() => layoutLoeschen(g)}>Layout löschen</Button> : null;
                })()}
              </div>
              <span className="portal-muted portal-vs__folie-hilfe">Die Folie behält ihre Aufteilung, auch wenn das gesicherte Layout später geändert oder gelöscht wird.</span>
            </>
          )}

          <div className="portal-vs__folie-abschnitt">Bereiche <span className="portal-muted">{frei ? lay.name : `${lay.code} · ${lay.name}`} – {lay.beschreibung}</span></div>
          <div className="portal-vs__folie-bereiche">
            {bereiche.map((b) => {
              const lb = lay.bereiche.find((x) => x.z === b.z);
              const typen = lb?.typen ?? [b.typ];
              const liste = katalogListe(b.typ);
              const fest = b.typ === 'DIAGRAMM' && !b.schluessel && b.daten ? b.daten : null;
              const nb = folie.bereiche.find((x) => x.z === b.z);
              return (
                <div key={b.z} className="portal-vs__folie-zeile">
                  <span className={`portal-vs__folie-buchstabe portal-vs__folie-typ--${b.typ.toLowerCase()}`} aria-label={`Bereich ${b.z}`}>{b.z}</span>
                  <div className="portal-vs__folie-typwahl">
                    {typen.length > 1 ? (
                      <Select accessibleName={`Typ Bereich ${b.z}`} onChange={(e) => {
                        const t = (e.detail.selectedOption as HTMLElement).dataset.t as BereichTyp;
                        if (t && t !== b.typ) setBereiche((alt) => alt.map((x) => (x.z === b.z ? leerBereich(b.z, t) : x)));
                      }}>
                        {typen.map((t) => <Option key={t} data-t={t} selected={b.typ === t}>{BEREICH_TYPEN[t]}</Option>)}
                      </Select>
                    ) : <Text>{BEREICH_TYPEN[b.typ]}</Text>}
                  </div>
                  <div className="portal-vs__folie-wert">
                    {KATALOG_ART[b.typ] && (
                      <Select accessibleName={`${BEREICH_TYPEN[b.typ]} Bereich ${b.z}`} disabled={!katalog}
                              valueState={b.schluessel && katalog && !liste.some((k) => k.key === b.schluessel) ? 'Critical' : 'None'}
                              onChange={(e) => {
                                const k = (e.detail.selectedOption as HTMLElement).dataset.k || null;
                                // Festwerte bleiben nur, solange sie gewählt sind; ein Katalog-Eintrag (oder „bitte wählen“) ersetzt sie
                                if (k !== FEST) bereichSetzen(b.z, { schluessel: k, daten: null });
                              }}>
                        {fest && (
                          <Option data-k={FEST} selected title={fest.quelle ? `aus „${fest.quelle}“` : undefined}>
                            {`Festwerte: ${fest.titel}${fest.stand ? ` (Stand ${fest.stand})` : ''}`}
                          </Option>
                        )}
                        <Option data-k="" selected={!b.schluessel && !fest}>{katalog ? '– bitte wählen –' : 'Katalog wird geladen …'}</Option>
                        {b.schluessel && katalog && !liste.some((k) => k.key === b.schluessel) && <Option data-k={b.schluessel} selected>{b.schluessel} (nicht im Katalog)</Option>}
                        {liste.map((k) => (
                          <Option key={k.key} data-k={k.key} selected={b.schluessel === k.key}>
                            {k.bereich ? `${k.bereich} · ${k.titel}` : k.titel}{'art' in k ? ` (${ART_TEXT[(k as KatalogEintrag & { art: DiagrammArt }).art] ?? 'Linie'})` : ''}
                          </Option>
                        ))}
                      </Select>
                    )}
                    {fest && fest.art !== 'LINIE' && fest.serien.filter((r) => fest.art === 'SAEULEN' || (r.typ ?? 'saeulen') === 'saeulen').length > 1 && (
                      <CheckBox text="Säulen gestapelt" checked={!!fest.gestapelt} accessibleName={`Säulen gestapelt Bereich ${b.z}`}
                                onChange={(e) => bereichSetzen(b.z, { daten: { ...fest, gestapelt: e.target.checked } })} />
                    )}
                    {KATALOG_TYPEN.includes(b.typ) && !fest && (
                      <CheckBox text={`Vorjahr (${katalogJahr - 1})`} checked={nb?.versatz === -1} accessibleName={`Vorjahr Bereich ${b.z}`}
                                onChange={(e) => bereichSetzen(b.z, { versatz: e.target.checked ? -1 : 0 })} />
                    )}
                    {b.typ === 'TEXT' && (
                      <>
                        <TextArea rows={lb && lb.h >= 60 ? 5 : 3} value={b.text ?? ''} growing growingMaxRows={14} accessibleName={`Text Bereich ${b.z}`}
                                  placeholder={lb?.auto ? `leer = ${lb.auto}` : undefined}
                                  onInput={(e) => bereichSetzen(b.z, { text: e.target.value })} />
                        <span className="portal-muted portal-vs__folie-hilfe">Zeilen mit „- “ werden Aufzählungspunkte.{lb?.auto ? ` Leer: ${lb.auto}.` : ''}</span>
                      </>
                    )}
                    {b.typ === 'AGENDA' && <span className="portal-muted portal-vs__folie-hilfe">{AUTO_HILFE.AGENDA}</span>}
                    {b.typ === 'BESCHLUSS' && (
                      beschluesse.length ? (
                        <Select accessibleName={`Beschluss Bereich ${b.z}`} onChange={(e) => { const id = Number((e.detail.selectedOption as HTMLElement).dataset.e); bereichSetzen(b.z, { eintrag_id: id || null }); }}>
                          <Option data-e="" selected={!b.eintrag_id}>– Beschluss wählen –</Option>
                          {b.eintrag_id && !beschluesse.some((x) => x.id === b.eintrag_id) && <Option data-e={String(b.eintrag_id)} selected>Beschluss {b.eintrag_id} (nicht in diesem TOP)</Option>}
                          {beschluesse.map((x) => <Option key={x.id} data-e={String(x.id)} selected={b.eintrag_id === x.id}>{`${x.nr ?? 'Beschluss'} · ${x.text.replace(/[*_~]/g, '').slice(0, 80)}`}</Option>)}
                        </Select>
                      ) : <span className="portal-muted portal-vs__folie-hilfe">Dieser Tagesordnungspunkt hat noch keinen Beschluss – zuerst einen Beschluss erfassen.</span>
                    )}
                    {(b.typ === 'PERSONEN' || b.typ === 'ZEITSTRAHL' || b.typ === 'AUFGABEN') && (() => {
                      const typ = b.typ as QuelleTyp;
                      const q = quelleVon(typ, b.quelle) as Quelle;
                      return (
                        <>
                          <Select accessibleName={`Quelle Bereich ${b.z}`} onChange={(e) => bereichSetzen(b.z, { quelle: (e.detail.selectedOption as HTMLElement).dataset.q as Quelle })}>
                            {Object.entries(QUELLEN[typ]).map(([k, t]) => <Option key={k} data-q={k} selected={q === k}>{t}</Option>)}
                          </Select>
                          {q === 'TEXT' ? (
                            <>
                              <TextArea rows={4} value={b.text ?? ''} growing growingMaxRows={14} accessibleName={`Liste Bereich ${b.z}`}
                                        onInput={(e) => bereichSetzen(b.z, { text: e.target.value })} />
                              <span className="portal-muted portal-vs__folie-hilfe">{TEXT_HILFE[typ]}</span>
                            </>
                          ) : <span className="portal-muted portal-vs__folie-hilfe">{AUTO_HILFE[q]}</span>}
                        </>
                      );
                    })()}
                    {b.typ === 'BILD' && (
                      <div className="portal-vs__folie-bildknoepfe">
                        <Button icon="camera" disabled={busy} onClick={() => { bildZiel.current = b.z; bildDatei.current?.click(); }}
                                tooltip="Bild vom Gerät wählen oder am Handy fotografieren – es wird Anlage dieses Tagesordnungspunkts und in Immich abgelegt (ohne Immich im Portal)">Bild hochladen</Button>
                        {katalog?.immich && (
                          <Button icon="picture" disabled={busy} onClick={() => setImmichZiel(b.z)}
                                  tooltip="Ein vorhandenes Foto aus einem Immich-Album wählen – das Portal speichert nur die Verknüpfung">Aus Immich wählen</Button>
                        )}
                      </div>
                    )}
                    {b.typ === 'BILD' && (
                      bilder.length ? (
                        <Select accessibleName={`Bild Bereich ${b.z}`} onChange={(e) => { const a = Number((e.detail.selectedOption as HTMLElement).dataset.a); bereichSetzen(b.z, { anlage_id: a || null }); }}>
                          <Option data-a="" selected={!b.anlage_id}>– Bild wählen –</Option>
                          {b.anlage_id && !bilder.some((a) => a.id === b.anlage_id) && <Option data-a={String(b.anlage_id)} selected>Anlage {b.anlage_id} (nicht mehr vorhanden)</Option>}
                          {bilder.map((a) => <Option key={a.id} data-a={String(a.id)} selected={b.anlage_id === a.id}>{a.dateiname} · {a.top_id ? `TOP ${top.nr}` : 'Sitzung'}</Option>)}
                        </Select>
                      ) : <span className="portal-muted portal-vs__folie-hilfe">Noch keine Bilder in den Anlagen – hier hochladen oder am Handy fotografieren.</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <FormGrid columns={1}>
            <FieldBox label="Sprechernotizen">
              <TextArea rows={3} value={notizen} growing growingMaxRows={10} placeholder="erscheinen in PowerPoint unter der Folie (Referentenansicht)" onInput={(e) => setNotizen(e.target.value)} />
            </FieldBox>
          </FormGrid>
        </div>

        <div className="portal-vs__folie-rechts">
          <div className="portal-vs__folie-abschnitt">Voransicht</div>
          <FolieVoransicht v={vorschau.v} laedt={vorschau.laedt} fehler={vorschau.fehler} layout={layout} eigen={eigen} />
          {leer.length > 0 && (
            <MessageStrip design="Information" hideCloseButton>
              {leer.length === 1 ? `Bereich ${leer[0]} ist noch leer.` : `Bereiche ${leer.join(', ')} sind noch leer.`} Leere Bereiche bleiben auf der Folie frei.
            </MessageStrip>
          )}
          {!titel.trim() && <Text className="portal-muted portal-vs__folie-hilfe">Zum Sichern bitte einen Titel angeben.</Text>}
        </div>
      </div>
    </Dialog>
  );
}
