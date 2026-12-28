import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, Link, MessageStrip, ObjectStatus, Option, Panel, RadioButton, Select, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import { AblageFlaeche, type AblageZiel } from '@core/ablage';
import { api, qs } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { dat, eur } from '../util';
import {
  buchungenBilden, differenz, koennteGehoeren, lesartVorschlag, nichtUebernommen, offeneStellen, positionen, summenAbgleich, zettelAnhaengen, zettelAusSumme, zettelAusText, zettelSumme,
  type Vorbild, type Zettel, type ZettelBuchung, type ZettelZeile,
} from '../../server/fi/zettel-logik';
import { BelegVorschau, KontoBox, ZuordnenDialog } from './FiDialoge';
import { fiBelegZiel } from './ablage';
import { F, betragParse, betragText, heute, type Konto } from './typen';
import './fi.css';

interface Vorgaben { ki: boolean; paperless: boolean; einnahmenKonto: string; vorbilder: Vorbild[] }
interface Gelesen { zettel: Zettel[]; schonGebucht: { dok: number; buchungen: string[] }[] }

/** Betragsfeld: der Text bleibt beim Tippen stehen, gemeldet wird die Zahl (leer oder keine Zahl = null) */
function BetragFeld({ wert, onWert, name, offen, placeholder }: { wert: number | null; onWert: (v: number | null) => void; name: string; offen?: boolean; placeholder?: string }) {
  const [text, setText] = useState(wert === null ? '' : betragText(wert));
  useEffect(() => { setText((t) => (betragParse(t) === wert ? t : wert === null ? '' : betragText(wert))); }, [wert]);
  return <Input accessibleName={name} value={text} placeholder={placeholder} valueState={offen ? 'Critical' : 'None'} className="fi-zettel__betrag"
                onInput={(e) => { setText(e.target.value); onWert(betragParse(e.target.value)); }} />;
}

/**
 * „Aus Zetteln übernehmen“ in der manuellen Buchung: Auslagenzettel fotografieren, hochladen oder aus Paperless wählen, die KI schreibt ab,
 * hier wird geprüft. „Übernehmen“ füllt nur die Zeilen der manuellen Buchung – gebucht wird erst dort. Regeln: server/fi/zettel-logik.ts.
 */
export function ZettelDialog({ open, konto, konten, onClose, onUebernehmen }: {
  open: boolean; konto: string; konten: Konto[]; onClose: () => void; onUebernehmen: (b: ZettelBuchung[], belege: number[]) => void;
}) {
  const [vorgaben, setVorgaben] = useState<Vorgaben | null>(null);
  const [zettel, setZettel] = useState<Zettel[]>([]);
  const [doks, setDoks] = useState<number[]>([]);
  const [gezeigt, setGezeigt] = useState<number | null>(null);
  const [schon, setSchon] = useState<Gelesen['schonGebucht']>([]);
  const [error, setError] = useState<string | null>(null);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [waehlen, setWaehlen] = useState(false);
  const [mehr, setMehr] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [je, setJe] = useState<'zettel' | 'zeile'>('zettel');
  const [datum, setDatum] = useState(heute());
  const [einnahme, setEinnahme] = useState(true);
  const [bar, setBar] = useState<number | null>(null);
  const [bildZeigen, setBildZeigen] = useState(false);
  const klein = useKlein(BREITE.tabletQuer);

  useEffect(() => {
    if (open && !vorgaben) api.get<Vorgaben>(`${F}/zettel${qs({ konto })}`).then(setVorgaben).catch((e) => setError((e as Error).message));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const leeren = () => { setZettel([]); setDoks([]); setGezeigt(null); setSchon([]); setError(null); setHinweis(null); setMehr(false); setText(null); setBar(null); setJe('zettel'); setDatum(heute()); setEinnahme(true); };

  async function lesen(ids: number[]) {
    const neu = ids.filter((id) => !doks.includes(id));
    if (!neu.length) { if (ids.length) setHinweis('Dieses Dokument ist schon dabei.'); return; }
    setLaeuft(true); setError(null);
    try {
      const r = await api.post<Gelesen>(`${F}/zettel/lesen`, { konto, doks: neu });
      setZettel((l) => zettelAnhaengen(l, r.zettel));
      setDoks((l) => [...l, ...neu]);
      setGezeigt((g) => g ?? neu[0]);
      setSchon((l) => [...l, ...r.schonGebucht]);
      setMehr(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLaeuft(false);
    }
  }

  // Hochladen wie jeder FI-Beleg: erst nach Paperless, gelesen wird immer das abgelegte Dokument
  const ziel: AblageZiel = {
    titel: 'Auslagenzettel',
    annehmen: async (files) => {
      const abgelegt: number[] = [];
      let fertig = false;
      setHinweis(null);
      const r = await fiBelegZiel([], 'Auslagenzettel', (ids) => { abgelegt.push(...ids); fertig = true; }).annehmen(files);
      if (fertig && abgelegt.length < files.length) setHinweis('Paperless verarbeitet noch nicht alle Dateien. Wähle sie in ein, zwei Minuten über „Aus Paperless wählen“ aus – bitte nicht noch einmal hochladen.');
      if (abgelegt.length) void lesen(abgelegt);
      return r;
    },
  };

  function textUebernehmen() {
    const z = zettelAusText(text ?? '', { heute: heute(), vorbilder: vorgaben?.vorbilder });
    if (!z) { setError('Bitte je Zeile eine Auslage mit Betrag eingeben, z. B. „Brötchen 12,50“.'); return; }
    setZettel((l) => zettelAnhaengen(l, [z])); setText(null); setError(null); setMehr(false);
  }

  const updZettel = (id: string, f: (z: Zettel) => Zettel) => setZettel((l) => l.map((z) => (z.id === id ? f(z) : z)));
  const upd = (z: string, id: string, p: Partial<ZettelZeile>) => updZettel(z, (x) => ({ ...x, zeilen: x.zeilen.map((y) => (y.id === id ? { ...y, ...p } : y)) }));
  const neueZeile = (z: Zettel) => updZettel(z.id, (x) => ({ ...x, zeilen: [...x.zeilen, { id: `${x.id}-h${x.zeilen.length + 1}`, text: '', datum: null, betrag: null, dabei: true, grund: '', offen: false, alternativen: [], hinweis: '', konto: '' }] }));

  const offen = offeneStellen(zettel);
  const istOffen = (zeile: string) => offen.some((o) => o.zeile === zeile);
  const abgleich = summenAbgleich(zettel);
  const name = (id: string) => zettel.find((z) => z.id === id)?.titel ?? '';
  const einzel = zettel.filter((z) => z.art === 'einzel');
  const summe = einzel.reduce((s, z) => s + zettelSumme(z), 0);
  const buchungen = buchungenBilden(zettel, { je, datum, einnahme: einnahme && vorgaben ? { konto: vorgaben.einnahmenKonto, bar: bar ?? 0 } : null });
  const springen = (id: string) => document.getElementById(`fi-zettel-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const voll = zettel.length > 0;

  const quellen = (
    <div className="fi-zettel__quellen">
      {vorgaben && !vorgaben.ki && (
        <MessageStrip design="Critical" hideCloseButton>
          Das Lesen mit KI ist noch nicht eingerichtet: Im Portal-Container fehlt ANTHROPIC_API_KEY. „Text einfügen“ geht trotzdem.
        </MessageStrip>
      )}
      {vorgaben?.ki && !vorgaben.paperless && <MessageStrip design="Critical" hideCloseButton>Paperless ist nicht eingerichtet – ohne Ablage können keine Fotos gelesen werden. „Text einfügen“ geht trotzdem.</MessageStrip>}
      {vorgaben?.ki && vorgaben.paperless && (
        <AblageFlaeche ziel={ziel} scannen kompakt={voll} accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" titel="Zettel hier ablegen"
                       text={voll ? 'Weitere Zettel hierher ziehen oder auswählen' : 'Fotos oder PDF hierher ziehen oder auswählen. Mehrere Zettel auf einmal sind möglich, auch Summenzettel. Die Datei wird in Paperless abgelegt und dann gelesen.'} />
      )}
      <div className="fi-zettel__knoepfe">
        {vorgaben?.ki && vorgaben.paperless && <Button icon="documents" onClick={() => setWaehlen(true)}>Aus Paperless wählen</Button>}
        <Button icon="paste" design="Transparent" onClick={() => setText((t) => (t === null ? '' : null))}>Text einfügen</Button>
      </div>
      {text !== null && (
        <div className="fi-zettel__text">
          <Label for="fi-zettel-text" wrappingType="Normal">Je Zeile eine Auslage, der Betrag am Ende. Auch aus Excel kopierte Spalten.</Label>
          <TextArea id="fi-zettel-text" rows={6} value={text} placeholder={'14.09. Vorstandssitzung 24,60\nServietten 2,85\nSumme 27,45'} onInput={(e) => setText(e.target.value)} />
          <Button design="Emphasized" disabled={!text.trim()} onClick={textUebernehmen}>Zeilen prüfen</Button>
        </div>
      )}
    </div>
  );

  const zeile = (z: Zettel, x: ZettelZeile) => {
    const v = lesartVorschlag(z);
    const gelb = istOffen(x.id);
    const lesarten = [...new Set([x.betrag, ...x.alternativen])].filter((b): b is number => b !== null);
    return (
      <div key={x.id} id={`fi-zettel-${x.id}`} className={`fi-zettel__zeile${je === 'zeile' ? ' fi-zettel__zeile--datum' : ''}${gelb ? ' fi-zettel__zeile--offen' : ''}`}>
        {je === 'zeile' && <DatePicker className="fi-zettel__datum" accessibleName="Datum der Zeile" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={x.datum ?? datum} onChange={(e) => upd(z.id, x.id, { datum: e.detail.value || null })} />}
        <Input className="fi-zettel__was" accessibleName="Text" value={x.text} maxlength={60} placeholder="Auslage" onInput={(e) => upd(z.id, x.id, { text: e.target.value })} />
        <BetragFeld name={`Betrag ${x.text}`} wert={x.betrag} offen={gelb} placeholder="Betrag" onWert={(b) => upd(z.id, x.id, { betrag: b, offen: false })} />
        <KontoBox konten={konten} value={x.konto} ohne={konto} placeholder="Gegenkonto wählen …" style={{ width: '100%', minWidth: 0 }} onChange={(k) => upd(z.id, x.id, { konto: k })} />
        <Button className="fi-zettel__weg" design="Transparent" icon="decline" tooltip="Zeile nicht übernehmen" accessibleName={`${x.text || 'Zeile'} nicht übernehmen`}
                onClick={() => upd(z.id, x.id, { dabei: false, grund: 'von Hand entfernt' })} />
        {(gelb || (je === 'zettel' && x.datum) || x.hinweis) && (
          <div className="fi-zettel__info">
            {je === 'zettel' && x.datum && <span>{dat(x.datum)}</span>}
            {gelb && x.betrag === null && <strong>Betrag fehlt oder ist nicht lesbar</strong>}
            {gelb && x.betrag !== null && x.offen && x.berechnet && <strong>Ausgerechnet, bitte mit dem Zettel vergleichen</strong>}
            {gelb && x.betrag !== null && x.offen && !x.berechnet && <strong>Schlecht lesbar{lesarten.length > 1 ? `: ${lesarten.map((b) => betragText(b)).join(' oder ')}?` : ', bitte vergleichen'}</strong>}
            {x.hinweis && <span>{x.hinweis}</span>}
            {gelb && x.alternativen.filter((a) => a !== x.betrag && !(v?.zeile === x.id && v.betrag === a)).map((a) => (
              <Button key={a} design="Transparent" onClick={() => upd(z.id, x.id, { betrag: a, offen: false })}>{betragText(a)} einsetzen</Button>
            ))}
            {v?.zeile === x.id && <Button design="Transparent" icon="accept" onClick={() => upd(z.id, x.id, { betrag: v.betrag, offen: false })}>{betragText(v.betrag)} einsetzen, dann stimmt die Zettelsumme</Button>}
            {gelb && x.offen && x.betrag !== null && x.betrag !== 0 && <Button design="Transparent" onClick={() => upd(z.id, x.id, { offen: false })}>{betragText(x.betrag)} stimmt so</Button>}
          </div>
        )}
      </div>
    );
  };

  const summenzeile = (z: Zettel, x: ZettelZeile) => {
    const t = abgleich.treffer.find((a) => a.zettel === z.id && a.zeile === x.id);
    const e = t?.einzel ? zettel.find((y) => y.id === t.einzel)! : null;
    const d = e && x.betrag !== null ? Math.round((x.betrag - zettelSumme(e)) * 100) / 100 : 0;
    return (
      <div key={x.id} id={`fi-zettel-${x.id}`} className={`fi-zettel__summenzeile${istOffen(x.id) ? ' fi-zettel__zeile--offen' : ''}`}>
        <BetragFeld name={`Betrag ${x.text} auf dem Summenzettel`} wert={x.betrag} offen={istOffen(x.id)} onWert={(b) => upd(z.id, x.id, { betrag: b, offen: false })} />
        <Text>{e ? `gehört zu ${e.titel}` : x.nichtBuchen ? 'wird nicht gebucht' : 'kein Einzelzettel dabei'}{x.text ? ` (${x.text})` : ''}</Text>
        <div className="fi-zettel__info">
          {e && (d ? <ObjectStatus state="Critical" showDefaultIcon>{eur(Math.abs(d))} Differenz</ObjectStatus> : <ObjectStatus state="Positive" showDefaultIcon>stimmt</ObjectStatus>)}
          {x.offen && x.betrag !== null && <Button design="Transparent" onClick={() => upd(z.id, x.id, { offen: false })}>{betragText(x.betrag)} stimmt so</Button>}
          {!e && x.betrag !== null && !x.nichtBuchen && <>
            <Button design="Transparent" onClick={() => { setMehr(true); setTimeout(() => springen('mehr')); }}>Zettel nachreichen</Button>
            <Button design="Transparent" onClick={() => { upd(z.id, x.id, { offen: false }); setZettel((l) => zettelAnhaengen(l, [zettelAusSumme(x)])); }}>Als Position aufnehmen</Button>
            <Button design="Transparent" onClick={() => upd(z.id, x.id, { nichtBuchen: true, offen: false })}>Nicht buchen</Button>
          </>}
          {!e && x.nichtBuchen && <Button design="Transparent" onClick={() => upd(z.id, x.id, { nichtBuchen: false })}>Doch klären</Button>}
        </div>
      </div>
    );
  };

  const karte = (z: Zettel) => {
    const d = differenz(z);
    const art = z.art === 'summe';
    const weg = nichtUebernommen(z);
    return (
      <section key={z.id} id={`fi-zettel-${z.id}`} className="fi-zettel__karte" aria-label={z.titel}>
        <div className="fi-zettel__kopf">
          <Title level="H5" size="H5" wrappingType="Normal">{z.titel}</Title>
          {z.stelle && <Label>{z.stelle}</Label>}
          <Select className="fi-zettel__art" accessibleName={`Art von ${z.titel}`} onChange={(e) => updZettel(z.id, (x) => ({ ...x, art: (e.detail.selectedOption as HTMLElement).dataset.key as Zettel['art'] }))}>
            <Option data-key="einzel" selected={!art}>Einzelzettel, wird gebucht</Option>
            <Option data-key="summe" selected={art}>Summenzettel, nur Kontrolle</Option>
          </Select>
        </div>
        {positionen(z).map((x) => (art ? summenzeile(z, x) : zeile(z, x)))}
        <div className={`fi-zettel__summe${d && z.differenzOk !== d ? ' fi-zettel__zeile--offen' : ''}`}>
          <Button design="Transparent" icon="add" onClick={() => neueZeile(z)}>Zeile ergänzen</Button>
          <span className="fi-zettel__summenfeld"><Label>Summe auf dem Zettel</Label><BetragFeld name={`Summe auf dem Zettel ${z.titel}`} wert={z.summe} placeholder="keine" onWert={(b) => updZettel(z.id, (x) => ({ ...x, summe: b }))} /></span>
          <ObjectStatus state={d === null ? 'None' : d ? 'Critical' : 'Positive'} showDefaultIcon={d !== null}>
            {d === null ? `Zeilen zusammen ${eur(zettelSumme(z))}` : d ? `Zeilen ${eur(zettelSumme(z))}, Differenz ${eur(Math.abs(d))}` : `${eur(zettelSumme(z))} stimmt mit dem Zettel`}
          </ObjectStatus>
          {!!d && z.differenzOk !== d && <Button design="Transparent" onClick={() => updZettel(z.id, (x) => ({ ...x, differenzOk: d }))}>Trotz Differenz übernehmen</Button>}
          {!!d && z.differenzOk === d && <Label>Differenz hingenommen</Label>}
        </div>
        {weg.length > 0 && (
          <Panel className="fi-zettel__weg" collapsed headerText={`Nicht übernommen (${weg.length})`} accessibleName={`Nicht übernommen bei ${z.titel}`}>
            {weg.map((x) => {
              const wozu = koennteGehoeren(z, x);
              return (
                <div key={x.id} className="fi-zettel__wegzeile">
                  <span className="fi-zettel__wegtext">
                    <Text>{[x.text || 'ohne Text', x.datum ? dat(x.datum) : '', x.betrag !== null ? eur(x.betrag) : ''].filter(Boolean).join(' ')} · {x.grund}</Text>
                    {(wozu || x.hinweis) && <Label wrappingType="Normal">{[wozu, x.hinweis].filter(Boolean).join(' · ')}</Label>}
                  </span>
                  <Button design="Transparent" accessibleName={`${x.text || 'Zeile'} doch übernehmen`} onClick={() => upd(z.id, x.id, { dabei: true, grund: '' })}>Doch übernehmen</Button>
                </div>
              );
            })}
          </Panel>
        )}
      </section>
    );
  };

  return createPortal(<>
    <Dialog open={open} resizable onClose={onClose} style={{ width: DIALOG_BREITE.XXL, height: voll ? '94vh' : undefined }}
            headerText={`Aus Zetteln übernehmen – Konto ${konto} ${konten.find((k) => k.konto === konto)?.name ?? ''}`.trim()}
            footer={<FussLeiste startContent={voll ? <Text>{offen.length ? `Noch ${offen.length === 1 ? 'eine Stelle' : `${offen.length} Stellen`} zu klären` : `${buchungen.length === 1 ? '1 Buchung' : `${buchungen.length} Buchungen`}, Auslagen ${eur(summe)}`}</Text> : undefined} endContent={<>
              {voll && <Button design="Emphasized" disabled={!!offen.length || !buchungen.length || laeuft || !datum} onClick={() => { onUebernehmen(buchungen, doks); leeren(); onClose(); }}>Übernehmen</Button>}
              {voll && <Button design="Transparent" disabled={laeuft} onClick={leeren}>Neu beginnen</Button>}
              <Button onClick={onClose}>{voll ? 'Schließen' : 'Abbrechen'}</Button>
            </>} />}>
      <div className="fi-zettel">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {hinweis && <MessageStrip design="Information" onClose={() => setHinweis(null)}>{hinweis}</MessageStrip>}
        {laeuft && <div className="fi-zettel__warten" role="status"><BusyIndicator active delay={0} /><Text>Die KI liest die Zettel. Das dauert meist eine halbe bis zwei Minuten.</Text></div>}
        {!voll && !laeuft && <>
          {!vorgaben && !error && <BusyIndicator active />}
          {vorgaben && quellen}
          {vorgaben?.ki && <Label wrappingType="Normal">Zum Lesen geht das Dokument an die Claude-API (Anthropic). Das kostet wenige Cent je Seite vom API-Guthaben des Portals. Gebucht wird dabei nichts.</Label>}
        </>}
        {voll && (
          <div className={`fi-zettel__teilung${doks.length ? '' : ' fi-zettel__teilung--ohne'}`}>
            {doks.length > 0 && (
              <div className="fi-zettel__bild">
                {klein && <Button icon={bildZeigen ? 'hide' : 'show'} onClick={() => setBildZeigen(!bildZeigen)}>{bildZeigen ? 'Dokument ausblenden' : 'Dokument ansehen'}</Button>}
                {(!klein || bildZeigen) && <>
                  {doks.length > 1 && <div className="fi-zettel__knoepfe">{doks.map((id) => <Button key={id} design={id === gezeigt ? 'Emphasized' : 'Default'} onClick={() => setGezeigt(id)}>Dokument {id}</Button>)}</div>}
                  <BelegVorschau id={gezeigt} hoehe={klein ? '60vh' : 'calc(94vh - 10rem)'} />
                </>}
              </div>
            )}
            <div className="fi-zettel__liste">
              {schon.map((s) => <MessageStrip key={s.dok} design="Critical" hideCloseButton>Dokument {s.dok} hängt schon an Buchung {s.buchungen.slice(0, 5).join(', ')}{s.buchungen.length > 5 ? ` und ${s.buchungen.length - 5} weiteren` : ''}. Bitte prüfe, dass du nichts doppelt buchst.</MessageStrip>)}
              {offen.length > 0 ? (
                <MessageStrip design="Critical" hideCloseButton>
                  <strong>{offen.length === 1 ? 'Eine Stelle bitte prüfen.' : `${offen.length} Stellen bitte prüfen.`}</strong> Gebucht wird noch nichts.
                  <ul className="fi-zettel__offen">{offen.map((o, i) => <li key={i}><Link onClick={() => springen(o.zeile ?? o.zettel)}>{o.text}</Link></li>)}</ul>
                </MessageStrip>
              ) : <MessageStrip design="Positive" hideCloseButton>Alles geklärt. „Übernehmen“ trägt die Buchungen ein, gebucht wird erst im nächsten Schritt.</MessageStrip>}
              {einzel.map(karte)}
              {zettel.filter((z) => z.art === 'summe').map(karte)}
              {abgleich.ohneSumme.length > 0 && <MessageStrip design="Information" hideCloseButton>Nicht auf dem Summenzettel: {abgleich.ohneSumme.map(name).join(', ')}. Wird trotzdem gebucht.</MessageStrip>}
              <div id="fi-zettel-mehr">{mehr ? quellen : <Button icon="add" onClick={() => setMehr(true)}>Weitere Zettel</Button>}</div>
              <section className="fi-zettel__karte" aria-label="Buchen als">
                <div className="fi-zettel__wahl">
                  <Label>Buchen als</Label>
                  <RadioButton name="fi-zettel-je" text="ein Beleg je Zettel" checked={je === 'zettel'} onChange={() => setJe('zettel')} />
                  <RadioButton name="fi-zettel-je" text="ein Beleg je Zeile, mit dem Datum der Zeile" checked={je === 'zeile'} onChange={() => setJe('zeile')} />
                </div>
                <div className="fi-zettel__wahl">
                  <Label>{je === 'zettel' ? 'Buchungsdatum' : 'Datum für Zeilen ohne Datum'}</Label>
                  <DatePicker accessibleName="Buchungsdatum" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={datum} style={{ width: '10rem' }} onChange={(e) => setDatum(e.detail.value)} />
                </div>
                <div className="fi-zettel__wahl">
                  <CheckBox text={`Clubhauseinnahme über dieselbe Summe mit anlegen (Konto ${vorgaben?.einnahmenKonto ?? ''})`} wrappingType="Normal" checked={einnahme} onChange={(e) => setEinnahme(e.target.checked)} />
                  {einnahme && <span className="fi-zettel__summenfeld"><Label>zusätzlich bar abgegeben</Label><BetragFeld name="Zusätzlich bar abgegeben" wert={bar} placeholder="0,00" onWert={setBar} /></span>}
                </div>
                {doks.length > 0 && <Label wrappingType="Normal">Nach dem Buchen setzt das Portal eine Kassenaufstellung im Vereinslayout als Seite 1 vor Dokument {doks[0]} (neue Version in Paperless): Einnahmen und Ausgaben je Anlass und Gegenkonto.</Label>}
              </section>
            </div>
          </div>
        )}
      </div>
    </Dialog>
    <ZuordnenDialog open={waehlen} ziele={[]} titel="Auslagenzettel aus Paperless wählen" onClose={() => setWaehlen(false)} onPick={(ids) => { void lesen(ids); }} />
  </>, document.body);
}
