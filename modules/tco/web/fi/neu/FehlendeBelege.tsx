import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, CheckBox, Input, Label, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus, Option, Select, Text, Title } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AblageFlaeche, ScanKnopf, useAblage, useAblageZiel } from '@core/ablage';
import { AppPage } from '@core/components/AppPage';
import { toast } from '@core/toast';
import { dat, eur } from '../../util';
import { BelegVorschau, ZuordnenDialog } from '../FiDialoge';
import { fiBelegZiel } from '../ablage';
import { F, type FehlendeBuchung } from '../typen';
import { AlteEinzuegeDialog } from './AlteEinzuege';
import { fehlendeFiltern, fehlendeKonten } from './regeln';
import { Betrag, KeinBelegDialog, mitSperre, vorschlagZuordnen, type KeinBelegZiel } from './teile';

/** Neue Ansicht: Buchungen ohne Beleg der Reihe nach – bester Treffer aus Paperless mit Vorschau, ein Klick, nächste Buchung */
export function FehlendeBelege({ buchen, liste, onZurueck, onWarnung }: {
  buchen: boolean; /** Zeitraum und Konto der Liste, aus der man kommt */ liste: { von: string; bis: string; konto: string; text: string }; onZurueck: () => void; onWarnung: (t: string) => void;
}) {
  const [umfang, setUmfang] = useState<'jahr' | 'liste'>('jahr');
  const [daten, setDaten] = useState<{ anzahl: number; buchungen: FehlendeBuchung[]; hinweis: string | null } | null>(null);
  const [nr, setNr] = useState<string | null>(null);
  const [wahl, setWahl] = useState<number | null>(null);
  const [erledigt, setErledigt] = useState(0);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suchen, setSuchen] = useState<FehlendeBuchung | null>(null);
  const [keinBeleg, setKeinBeleg] = useState<KeinBelegZiel | null>(null);
  const [alteEinzuege, setAlteEinzuege] = useState(false);
  /** nach „Alte Einzüge belegen“ die Liste neu lesen */
  const [stand, setStand] = useState(0);
  /** angehakte Buchungen für einen gemeinsamen Grund „Kein Beleg nötig“ */
  const [haken, setHaken] = useState<Set<string>>(new Set());
  /** Filter der Liste: wirken sofort und nur auf die Anzeige */
  const [suche, setSuche] = useState('');
  const [konten, setKonten] = useState<string[]>([]);
  const { ablegen } = useAblage();
  const reihe = useRef<HTMLElement>(null);

  useEffect(() => {
    let weg = false;
    setDaten(null); setFehler(null); setHaken(new Set());
    api.get<{ anzahl: number; buchungen: FehlendeBuchung[]; hinweis: string | null }>(`${F}/belege/fehlend${qs(umfang === 'liste' ? { von: liste.von, bis: liste.bis, konto: liste.konto || undefined } : {})}`)
      .then((r) => { if (!weg) { setDaten(r); setNr(r.buchungen[0]?.internenr ?? null); } })
      .catch((e) => { if (!weg) setFehler((e as Error).message); });
    return () => { weg = true; };
  }, [umfang, stand]); // eslint-disable-line react-hooks/exhaustive-deps

  const alle = useMemo(() => daten?.buchungen ?? [], [daten]);
  const kontenWahl = useMemo(() => fehlendeKonten(alle), [alle]);
  // ein gewähltes Konto ohne Buchungen (alles erledigt, anderer Zeitraum) filtert nicht weiter
  const kontenAktiv = useMemo(() => konten.filter((k) => kontenWahl.some((x) => x.konto === k)), [konten, kontenWahl]);
  const gefiltert = !!suche.trim() || kontenAktiv.length > 0;
  const buchungen = useMemo(() => fehlendeFiltern(alle, suche, kontenAktiv), [alle, suche, kontenAktiv]);
  // fällt die gewählte Buchung aus dem Filter, gilt die erste der Liste
  const i = Math.max(buchungen.findIndex((b) => b.internenr === nr), buchungen.length ? 0 : -1);
  const b = i >= 0 ? buchungen[i] : null;
  // nur was gerade in der Liste steht – erledigte und weggefilterte Buchungen fallen von selbst aus der Auswahl
  const gewaehlt = useMemo(() => buchungen.filter((x) => haken.has(x.internenr)), [buchungen, haken]);
  const ohneTreffer = useMemo(() => buchungen.filter((x) => !x.vorschlaege.length), [buchungen]);
  const umhaken = (x: string) => setHaken((h) => { const n = new Set(h); if (!n.delete(x)) n.add(x); return n; });
  function gesammelt() {
    if (!gewaehlt.length) return;
    const [x] = gewaehlt;
    setKeinBeleg({ internenr: [...new Set(gewaehlt.flatMap((y) => y.ziele))], datum: x.datum, text: x.text, konto: x.konto, betrag: x.betrag, auswahl: gewaehlt.map((y) => `${dat(y.datum)} · ${y.text} · ${eur(Math.abs(y.betrag))}`) });
  }
  // vorausgewählt ist nur ein eindeutiger Treffer – alles andere wählt ein Mensch
  useEffect(() => { setWahl(b?.vorschlaege[0]?.genau ? b.vorschlaege[0].id : null); setFehler(null); }, [b]);
  useEffect(() => { reihe.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }); }, [b?.internenr]);

  const gehe = (um: number) => { const n = buchungen[i + um]; if (n) setNr(n.internenr); };
  /** Buchung(en) erledigt: aus der Liste nehmen und zur nächsten */
  function fertig(ziele: string[]) {
    const weg = new Set(ziele);
    const danach = buchungen.slice(i + 1).find((x) => !weg.has(x.internenr)) ?? buchungen.filter((x) => !weg.has(x.internenr)).at(-1);
    const n = alle.filter((x) => weg.has(x.internenr)).length;
    setErledigt((e) => e + n);
    // ein vergebener Beleg steht keiner anderen Buchung mehr offen
    setDaten((d) => (d ? { ...d, anzahl: Math.max(0, d.anzahl - n), buchungen: d.buchungen.filter((x) => !weg.has(x.internenr)) } : d));
    setNr(danach?.internenr ?? null);
  }
  async function zuordnen() {
    if (!b || !wahl || busy || !buchen) return;
    const v = b.vorschlaege.find((x) => x.id === wahl);
    if (!v) return;
    setBusy(true); setFehler(null);
    try {
      const r = await mitSperre(b.internenr, () => vorschlagZuordnen(v, b.internenr, b.ziele));
      toast(v.rgnr ? r.text : `Beleg ${wahl} zugeordnet: ${b.text}`);
      if (r.warnungen.length) onWarnung(r.warnungen.join('\n'));
      if (!v.dauer && !v.rgnr) setDaten((d) => (d ? { ...d, buchungen: d.buchungen.map((x) => ({ ...x, vorschlaege: x.vorschlaege.filter((y) => y.id !== wahl) })) } : d));
      fertig(v.rgnr ? [b.internenr] : b.ziele);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  // Tastatur: Enter ordnet zu, Pfeile wechseln die Buchung – nicht in Eingabefeldern, auf Knöpfen oder hinter einem Dialog
  const taste = useRef<(e: KeyboardEvent) => void>(() => undefined);
  taste.current = (e) => {
    if (suchen || keinBeleg || alteEinzuege || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const pfad = e.composedPath().filter((x): x is HTMLElement => x instanceof HTMLElement);
    if (pfad.some((x) => /^(ui5-(input|checkbox|select|combobox|multi-combobox|dialog|button|link|toggle-button|menu|popover)(-.*)?|textarea|select|a)$/i.test(x.tagName) || x.getAttribute('role') === 'dialog' || x.getAttribute('role') === 'button'
      || (x.tagName === 'BUTTON' && x.getAttribute('aria-current') !== 'true'))) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      // in der Belegauswahl wechseln die Pfeile den Beleg
      if (pfad.some((x) => x.tagName === 'INPUT')) return;
      e.preventDefault(); gehe(e.key === 'ArrowDown' ? 1 : -1);
    }
    if (e.key === 'Enter' && wahl) { e.preventDefault(); void zuordnen(); }
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => taste.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  const ziel = b ? fiBelegZiel(b.ziele, `Buchung ${b.internenr}`, (ids) => { if (ids.length) fertig(b.ziele); }) : null;
  useAblageZiel(buchen ? ziel : null);
  const vorschau = b?.vorschlaege.find((v) => v.id === wahl) ?? b?.vorschlaege[0] ?? null;

  return (
    <AppPage title="Fehlende Belege" subtitle={daten ? `${daten.anzahl} ${daten.anzahl === 1 ? 'Buchung' : 'Buchungen'} ohne Beleg${erledigt ? ` · ${erledigt} erledigt` : ''}` : 'Buchungen werden gesucht …'}
             actions={<>{buchen && <Button onClick={() => setAlteEinzuege(true)}>Alte Einzüge belegen</Button>}<Button icon="nav-back" onClick={onZurueck}>Zurück zur Liste</Button></>}>
      <div className="fi-n">
        <div className="fi-n__knoepfe">
          <Label for="fi-n-umfang">Zeitraum</Label>
          <Select id="fi-n-umfang" style={{ width: '22rem', maxWidth: '100%' }} onChange={(e) => setUmfang((e.detail.selectedOption as HTMLElement).dataset.key as 'jahr' | 'liste')}>
            <Option data-key="jahr" selected={umfang === 'jahr'}>Letzte 12 Monate, alle Konten</Option>
            <Option data-key="liste" selected={umfang === 'liste'}>{`Wie in der Liste: ${liste.text}`}</Option>
          </Select>
          {buchen && <span className="fi-n__leise"><b>Enter</b> zuordnen und weiter · <b>↑ ↓</b> Buchung wechseln</span>}
        </div>
        {alle.length > 0 && <div className="fi-n__knoepfe" role="group" aria-label="Buchungen filtern">
          <Input accessibleName="Buchungen suchen" placeholder="Text, Betrag, Datum oder Belegnummer" value={suche} showClearIcon style={{ flex: '1 1 14rem', maxWidth: '24rem' }} onInput={(e) => setSuche(e.target.value)} />
          <MultiComboBox accessibleName="Konten" data-kein-autofill placeholder={kontenAktiv.length ? '' : 'Alle Konten'} filter="Contains" showClearIcon style={{ flex: '1 1 14rem', maxWidth: '24rem' }}
                         onSelectionChange={(e) => setKonten(e.detail.items.map((x) => (x as HTMLElement).dataset.k ?? '').filter(Boolean))}>
            {kontenWahl.map((k) => <MultiComboBoxItem key={k.konto} data-k={k.konto} text={`${k.konto} ${k.name}`.trim()} additionalText={String(k.anzahl)} selected={kontenAktiv.includes(k.konto)} />)}
          </MultiComboBox>
          {gefiltert && <><span className="fi-n__leise" role="status">{`${buchungen.length} von ${alle.length}`}</span><Button design="Transparent" onClick={() => { setSuche(''); setKonten([]); }}>Filter zurücksetzen</Button></>}
        </div>}
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {daten?.hinweis && <MessageStrip design="Information" hideCloseButton>{daten.hinweis}</MessageStrip>}
        {daten && daten.anzahl > alle.length && alle.length > 0 && <MessageStrip design="Information" hideCloseButton>Angezeigt werden die neuesten {alle.length} von {daten.anzahl} Buchungen.</MessageStrip>}
        {!daten && !fehler && <Text>Lädt …</Text>}
        {daten && !b && alle.length > 0 && <MessageStrip design="Information" hideCloseButton>Keine Buchung passt zum Filter.</MessageStrip>}
        {daten && !alle.length && <MessageStrip design="Positive" hideCloseButton>Alles erledigt: In diesem Zeitraum hat jede Buchung einen Beleg oder braucht keinen.</MessageStrip>}
        {b && (
          <div className="fi-n__abarbeiten">
            <div className="fi-n__feld">
            {buchen && <div className="fi-n__knoepfe" role="group" aria-label="Gesammelt bearbeiten">
              {gewaehlt.length > 0
                ? <><Button design="Emphasized" onClick={gesammelt}>{`Kein Beleg nötig (${gewaehlt.length})`}</Button><Button design="Transparent" onClick={() => setHaken(new Set())}>Auswahl aufheben</Button></>
                : <span className="fi-n__leise">Anhaken, um einen Grund gesammelt zuzuweisen</span>}
              {ohneTreffer.some((x) => !haken.has(x.internenr)) && <Button design="Transparent" onClick={() => setHaken((h) => new Set([...h, ...ohneTreffer.map((x) => x.internenr)]))}>{`Alle ohne Treffer (${ohneTreffer.length})`}</Button>}
            </div>}
            <nav className="fi-n__reihe" aria-label="Buchungen ohne Beleg" ref={reihe}>
              {buchungen.map((x) => (
                <div key={x.internenr} className="fi-n__hakenzeile">
                {buchen && <CheckBox checked={haken.has(x.internenr)} accessibleName={`${x.text}, ${dat(x.datum)} auswählen`} onChange={() => umhaken(x.internenr)} />}
                <button type="button" className={`fi-n__wahl${x.internenr === b.internenr ? ' fi-n__wahl--an' : ''}`} aria-current={x.internenr === b.internenr} onClick={() => setNr(x.internenr)}>
                  <span><b>{x.text}</b><small>{dat(x.datum)} · {x.gkonto} {x.gkontoName}</small>
                    <ObjectStatus state={x.vorschlaege[0]?.genau ? 'Positive' : x.vorschlaege.length ? 'Information' : 'None'}>
                      {x.vorschlaege[0]?.genau ? 'Beleg gefunden' : x.vorschlaege[0]?.dauer ? 'wie frühere Zahlung' : x.vorschlaege.length ? 'möglicher Beleg' : 'kein Treffer'}
                    </ObjectStatus></span>
                  <Betrag konto={x.konto} betrag={x.betrag} />
                </button>
                </div>
              ))}
            </nav>
            </div>
            <section className="fi-n__karte fi-n__block" aria-label="Beleg zuordnen">
              <div className="fi-n__kopf">
                <div><Title level="H5" wrappingType="Normal">{b.text}</Title><span className="fi-n__leise">{dat(b.datum)} · {b.konto} {b.kontoName} · Gegenkonto {b.gkonto} {b.gkontoName}</span></div>
                <Betrag konto={b.konto} betrag={b.betrag} gross />
              </div>
              {b.ziele.length > 1 && <Text className="fi-n__leise">Sammelbeleg: Der Beleg gilt für {b.ziele.length} Buchungen dieses Tages.</Text>}
              <div className="fi-n__feld" role="radiogroup" aria-label="Beste Treffer">
                <Label>{b.vorschlaege.length ? (b.vorschlaege[0].rgnr ? 'Rechnung zur Buchung' : 'Beste Treffer aus Paperless') : 'Kein offener Beleg passt zu dieser Buchung.'}</Label>
                {b.vorschlaege.map((v) => (
                  <label key={v.id} className={`fi-n__wahl${wahl === v.id ? ' fi-n__wahl--an' : ''}`}>
                    <input type="radio" name="fi-n-beleg" checked={wahl === v.id} onChange={() => setWahl(v.id)} />
                    <span><b>{v.titel}</b><small>{[v.korrespondent, v.datum ? dat(v.datum) : '', v.betrag !== null ? eur(v.betrag) : '', v.id > 0 ? `Dokument ${v.id}` : ''].filter(Boolean).join(' · ')}</small>
                      <ObjectStatus state={v.genau ? 'Positive' : 'Critical'}>{v.grund}</ObjectStatus></span>
                  </label>
                ))}
              </div>
              {buchen && ziel && <AblageFlaeche ziel={ziel} kompakt />}
              {buchen && <div className="fi-n__knoepfe">
                <Button design="Emphasized" disabled={!wahl} loading={busy} onClick={zuordnen}>Zuordnen und weiter</Button>
                <Button disabled={i >= buchungen.length - 1} onClick={() => gehe(1)}>Überspringen</Button>
                <Button onClick={() => setKeinBeleg({ internenr: b.ziele, datum: b.datum, text: b.text, konto: b.konto, betrag: b.betrag })}>Kein Beleg nötig</Button>
                <Button design="Transparent" icon="search" onClick={() => setSuchen(b)}>In allen Belegen suchen</Button>
                <ScanKnopf design="Transparent" titel={`Buchung ${b.internenr}`} onAblegen={(files) => { if (ziel) ablegen(files, ziel); }} />
              </div>}
            </section>
            <section className="fi-n__karte" aria-label="Vorschau des Belegs" style={{ overflow: 'hidden' }}><BelegVorschau id={vorschau?.id ?? null} rgnr={vorschau && vorschau.id < 0 ? vorschau.rgnr : undefined} hoehe="calc(100vh - 14rem)" /></section>
          </div>
        )}
      </div>
      <ZuordnenDialog open={!!suchen} ziele={suchen?.ziele ?? []} titel={suchen ? `Beleg suchen – ${dat(suchen.datum)} ${suchen.text}` : ''} onClose={() => setSuchen(null)} onDone={() => suchen && fertig(suchen.ziele)} />
      <AlteEinzuegeDialog open={alteEinzuege} onClose={() => setAlteEinzuege(false)} onDone={() => setStand((s) => s + 1)} onWarnung={onWarnung} />
      <KeinBelegDialog ziel={keinBeleg} onClose={() => setKeinBeleg(null)} onDone={() => keinBeleg && fertig(keinBeleg.internenr)} />
    </AppPage>
  );
}
