/**
 * Pflegemaske einer Folie (Eintragsart FOLIE im Tagesordnungspunkt): Titel, Kopfzeile, Jahr, Layout (10 Layouts als
 * Miniaturen), Inhalt je Bereich (Kennzahl, Diagramm, Tabelle aus dem Katalog der Präsentationen, Text, Bild aus den
 * Anlagen) und Sprechernotizen – rechts die Voransicht, wie sie in PowerPoint erscheint.
 * Diagramm-Bereiche können Festwerte tragen („Zur Folie“ aus einem Diagramm ohne Katalog-Eintrag, `daten`): Sie stehen als
 * erste Auswahl „Festwerte: …“ im Inhalt; die Wahl eines Katalog-Diagramms ersetzt sie.
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, Input, MessageStrip, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { toast } from '@core/toast';
import { herunterladen } from '../praesentation/Praesentationen';
import {
  BEREICH_TYPEN, LAYOUTS, downloadText, folieNormalisieren, folienUrl, layoutVon, leereBereiche,
  type BereichTyp, type DiagrammArt, type FolieBereich, type FolieDaten, type FolienDownload, type FolienKatalog, type KatalogEintrag,
} from './folien';
import { FolieVoransicht, LayoutMini, useFolienVoransicht } from './FolieVoransicht';
import { VS, type Anlage, type Eintrag, type SitzungDetail, type Top } from './typen';
import './vorstand.css';

const KATALOG_ART: Partial<Record<BereichTyp, keyof Omit<FolienKatalog, 'layouts'>>> = { KENNZAHL: 'kpis', DIAGRAMM: 'diagramme', TABELLE: 'tabellen' };
const leerBereich = (z: string, typ: BereichTyp): FolieBereich => ({ z, typ, schluessel: null, text: null, anlage_id: null });
const ART_TEXT: Record<DiagrammArt, string> = { LINIE: 'Linie', SAEULEN: 'Säulen', KOMBI: 'Kombi' };
/** Wert der Auswahl „Festwerte“ im Inhalt eines Diagramm-Bereichs */
const FEST = '__FESTWERTE__';

export function FolieDialog({ s, top, eintrag, onClose, onGesichert }: {
  s: SitzungDetail; top: Top;
  /** gesicherte Folie bearbeiten; ohne: neue Folie (Layout L06, Kopfzeile „TOP n · Titel“) */
  eintrag?: Eintrag;
  onClose: () => void;
  /** nach dem Sichern (Sitzung neu laden) */
  onGesichert: () => void;
}) {
  const start = useMemo(() => folieNormalisieren(eintrag?.folie ?? { layout: 'L06', titel: eintrag?.text ?? '', kopf: `TOP ${top.nr} · ${top.titel}` }), [eintrag, top]);
  const [titel, setTitel] = useState(eintrag?.text ?? start.titel);
  const [kopf, setKopf] = useState(start.kopf ?? '');
  const [jahr, setJahr] = useState(start.jahr ? String(start.jahr) : '');
  const [notizen, setNotizen] = useState(start.notizen ?? '');
  const [layout, setLayout] = useState(start.layout);
  const [bereiche, setBereiche] = useState<FolieBereich[]>(start.bereiche);
  const [katalog, setKatalog] = useState<FolienKatalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const jahrZahl = /^\d{4}$/.test(jahr.trim()) ? Number(jahr.trim()) : null;
  const katalogJahr = jahrZahl ?? s.jahr;
  useEffect(() => {
    let aktiv = true;
    api.get<FolienKatalog>(folienUrl.katalog(katalogJahr)).then((k) => { if (aktiv) setKatalog(k); }).catch((e: Error) => { if (aktiv) setFehler(e.message); });
    return () => { aktiv = false; };
  }, [katalogJahr]);

  const folie: FolieDaten = useMemo(
    () => folieNormalisieren({ layout, titel, kopf, jahr: jahrZahl, notizen, bereiche }),
    [layout, titel, kopf, jahrZahl, notizen, bereiche],
  );
  // Sprechernotizen erscheinen nicht auf der Folie – ändern sie sich, braucht es keine neue Voransicht
  const anfrage = useMemo(() => ({ top_id: top.id, folie: { ...folie, notizen: null } }), [top.id, folie]);
  const vorschau = useFolienVoransicht(anfrage, 400);
  const lay = layoutVon(layout);
  const leer = leereBereiche(folie);

  /** Bilder: Anlagen dieses TOP, dann der Sitzung (nur hochgeladene Bilder, keine Verknüpfungen) */
  const bilder = useMemo(() => {
    const bild = (a: Anlage) => !a.url && a.mime.startsWith('image/');
    return [...s.anlagen.filter((a) => bild(a) && a.top_id === top.id), ...s.anlagen.filter((a) => bild(a) && a.top_id == null)];
  }, [s.anlagen, top.id]);

  const layoutWaehlen = (code: string) => {
    if (code === layout) return;
    const n = folieNormalisieren({ layout: code, bereiche });
    setLayout(n.layout);
    setBereiche(n.bereiche);
  };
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
    <Dialog open headerText={`${eintrag ? 'Folie' : 'Neue Folie'} – TOP ${top.nr} ${top.titel}`} onClose={onClose} style={{ width: 'min(80rem, 98vw)' }}
            footer={<FussLeiste
              startContent={<Button icon="download" disabled={busy} onClick={laden}>Herunterladen (.pptx)</Button>}
              endContent={<>
                <Button design="Emphasized" disabled={!titel.trim() || busy} onClick={sichern}>Sichern</Button>
                <Button onClick={onClose}>Abbrechen</Button>
              </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <div className="portal-vs__folie-dialog">
        <div className="portal-vs__folie-maske">
          <FormGrid>
            <FieldBox label="Titel" required wide><Input value={titel} maxlength={200} placeholder="Überschrift der Folie" onInput={(e) => setTitel(e.target.value)} /></FieldBox>
            <FieldBox label="Kopfzeile"><Input value={kopf} maxlength={200} placeholder={`TOP ${top.nr} · ${top.titel}`} onInput={(e) => setKopf(e.target.value)} /></FieldBox>
            <FieldBox label="Jahr der Zahlen">
              <Input value={jahr} maxlength={4} placeholder={`leer = ${s.jahr} (Sitzungsjahr)`} valueState={jahr.trim() && !jahrZahl ? 'Negative' : 'None'}
                     onInput={(e) => setJahr(e.target.value.replace(/\D/g, ''))} />
            </FieldBox>
          </FormGrid>

          <div className="portal-vs__folie-abschnitt">Layout</div>
          <div className="portal-vs__folie-layouts" role="radiogroup" aria-label="Layout">
            {(katalog?.layouts?.length ? katalog.layouts : LAYOUTS).map((l) => (
              <button key={l.code} type="button" role="radio" aria-checked={l.code === layout}
                      className={`portal-vs__folie-lwahl${l.code === layout ? ' portal-vs__folie-lwahl--an' : ''}`}
                      title={l.beschreibung} onClick={() => layoutWaehlen(l.code)}>
                <LayoutMini layout={l} typen={l.code === layout ? Object.fromEntries(bereiche.map((b) => [b.z, b.typ])) : undefined} breite={96} />
                <span className="portal-vs__folie-lcode">{l.code}</span>
                <span className="portal-vs__folie-lname">{l.name}</span>
              </button>
            ))}
          </div>

          <div className="portal-vs__folie-abschnitt">Bereiche <span className="portal-muted">{lay.code} · {lay.name} – {lay.beschreibung}</span></div>
          <div className="portal-vs__folie-bereiche">
            {bereiche.map((b) => {
              const lb = lay.bereiche.find((x) => x.z === b.z);
              const typen = lb?.typen ?? [b.typ];
              const liste = katalogListe(b.typ);
              const fest = b.typ === 'DIAGRAMM' && !b.schluessel && b.daten ? b.daten : null;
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
                    {b.typ === 'TEXT' && (
                      <>
                        <TextArea rows={lb && lb.h >= 60 ? 5 : 3} value={b.text ?? ''} growing growingMaxRows={14} accessibleName={`Text Bereich ${b.z}`}
                                  onInput={(e) => bereichSetzen(b.z, { text: e.target.value })} />
                        <span className="portal-muted portal-vs__folie-hilfe">Zeilen mit „- “ werden Aufzählungspunkte.</span>
                      </>
                    )}
                    {b.typ === 'BILD' && (
                      bilder.length ? (
                        <Select accessibleName={`Bild Bereich ${b.z}`} onChange={(e) => { const a = Number((e.detail.selectedOption as HTMLElement).dataset.a); bereichSetzen(b.z, { anlage_id: a || null }); }}>
                          <Option data-a="" selected={!b.anlage_id}>– Bild wählen –</Option>
                          {b.anlage_id && !bilder.some((a) => a.id === b.anlage_id) && <Option data-a={String(b.anlage_id)} selected>Anlage {b.anlage_id} (nicht mehr vorhanden)</Option>}
                          {bilder.map((a) => <Option key={a.id} data-a={String(a.id)} selected={b.anlage_id === a.id}>{a.dateiname} · {a.top_id ? `TOP ${top.nr}` : 'Sitzung'}</Option>)}
                        </Select>
                      ) : <span className="portal-muted portal-vs__folie-hilfe">Keine Bilder – zuerst ein Bild als Anlage zum TOP hochladen (Knopf „Anlage“).</span>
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
          <FolieVoransicht v={vorschau.v} laedt={vorschau.laedt} fehler={vorschau.fehler} layout={layout} />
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
