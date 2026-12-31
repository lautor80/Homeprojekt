import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, Link, MessageStrip, ObjectStatus, Option, RadioButton, Select, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import { AblageFlaeche, type AblageZiel } from '@core/ablage';
import { api, qs } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { dat } from '../util';
import {
  abrechnungAusText, anhaengen, belegText, buchungenBilden, cent, centEur, freieId, LEERE_ABRECHNUNG, neuePosition, offenePunkte, rechnen,
  type Abrechnung, type Eingaben, type Einzahlung, type Position, type Status, type Vorbild,
} from '../../server/fi/zettel-logik';
import { BelegVorschau, KontoBox, ZuordnenDialog } from './FiDialoge';
import { fiBelegZiel } from './ablage';
import { F, betragParse, betragText, heute, type Konto } from './typen';
import './fi.css';

interface Vorgaben {
  ki: boolean; paperless: boolean; einnahmenKonto: string; bankKonto: string; vorbilder: Vorbild[];
  zaehlung: { stichtag: string; bestand: number; seit: number } | null;
  einzahlungen: { nr: string; beleg: string | null; datum: string; betrag: number }[];
  fruehere: { dok: number; datum: string; betrag: number }[];
}
interface Gelesen { abrechnung: Abrechnung; seiten: { dok: number; von: number; bis: number }[]; /** wirklich verglichene frühere Abrechnungen */ fruehere: number[]; schonGebucht: { dok: number; buchungen: string[] }[] }

/** Betragsfeld in Euro, gemeldet werden Cent; der Text bleibt beim Tippen stehen (leer oder keine Zahl = null) */
function BetragFeld({ wert, onWert, name, offen, placeholder }: { wert: number | null; onWert: (cent: number | null) => void; name: string; offen?: boolean; placeholder?: string }) {
  const zeigen = (w: number | null) => (w === null ? '' : betragText(w / 100));
  const lesen = (t: string) => { const v = betragParse(t); return v === null || Number.isNaN(v) ? null : cent(v); };
  const [text, setText] = useState(zeigen(wert));
  useEffect(() => { setText((t) => (lesen(t) === wert ? t : zeigen(wert))); }, [wert]);
  return <Input accessibleName={name} value={text} placeholder={placeholder} valueState={offen ? 'Critical' : 'None'} className="fi-zettel__betrag"
                onInput={(e) => { setText(e.target.value); onWert(lesen(e.target.value)); }} />;
}

const STATUS: Record<Status, string> = { verrechnen: 'verrechnen', doppelt: 'doppelt, abziehen', unklar: 'unklar' };
const NACHWEIS: Record<Position['nachweis'], string> = { bon: 'Bon liegt vor', zettel: 'nur Zettel', teilweise: 'teilweise belegt', keiner: 'kein Beleg' };

/**
 * „Aus Zetteln übernehmen“ in der manuellen Buchung = Clubhausabrechnung: Zettel und Bons fotografieren, hochladen oder aus Paperless
 * wählen, die KI liest und ordnet zu, hier wird geprüft, ergänzt und gebucht. Rechnen und Regeln: server/fi/zettel-logik.ts.
 */
export function ZettelDialog({ open, konto, konten, onClose, onGebucht }: {
  open: boolean; konto: string; konten: Konto[]; onClose: () => void; onGebucht: (text: string, warnungen: string[]) => void;
}) {
  const [vorgaben, setVorgaben] = useState<Vorgaben | null>(null);
  const [a, setA] = useState<Abrechnung>(LEERE_ABRECHNUNG);
  const [voll, setVoll] = useState(false);
  const [doks, setDoks] = useState<number[]>([]);
  const [seiten, setSeiten] = useState<Gelesen['seiten']>([]);
  const [gezeigt, setGezeigt] = useState<number | null>(null);
  const [schon, setSchon] = useState<Gelesen['schonGebucht']>([]);
  const [fruehere, setFruehere] = useState<number[]>([]);
  const [jahr, setJahr] = useState(heute().slice(0, 4));
  const [error, setError] = useState<string | null>(null);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [bucht, setBucht] = useState(false);
  const [waehlen, setWaehlen] = useState<'neu' | 'frueher' | null>(null);
  const [mehr, setMehr] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [bildZeigen, setBildZeigen] = useState(false);
  const leer = (v: Vorgaben | null): Eingaben => ({ name: '', datum: heute(), bar: null, verrechnet: null, erstattet: false, bestand: v?.zaehlung?.bestand ?? null, stichtag: v?.zaehlung?.stichtag ?? null,
    seitZaehlung: v?.zaehlung?.seit ?? 0, bank: null, bestaetigt: false });
  const [e, setE] = useState<Eingaben>(() => leer(null));
  const klein = useKlein(BREITE.tabletQuer);
  const gesperrt = useRef(false);

  useEffect(() => {
    if (!open || vorgaben) return;
    api.get<Vorgaben>(`${F}/zettel${qs({ konto })}`).then((v) => { setVorgaben(v); setE(leer(v)); setFruehere(v.fruehere.slice(0, 1).map((x) => x.dok)); }).catch((x) => setError((x as Error).message));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ein = (p: Partial<Eingaben>) => setE((x) => ({ ...x, ...p }));
  // jede Änderung an den Positionen hebt die Bestätigung auf
  const aendern = (f: (x: Abrechnung) => Abrechnung) => { setA(f); ein({ bestaetigt: false }); };
  const upd = (id: string, p: Partial<Position>) => aendern((x) => ({ ...x, positionen: x.positionen.map((y) => (y.id === id ? { ...y, ...p } : y)) }));
  const leeren = () => { setA(LEERE_ABRECHNUNG); setVoll(false); setDoks([]); setSeiten([]); setGezeigt(null); setSchon([]); setError(null); setHinweis(null); setMehr(false); setText(null); setE(leer(vorgaben)); };

  /** gelesen wird immer alles zusammen: nur so erkennt die KI, welche Bons zu welchem Summenzettel gehören */
  async function lesen(ids: number[]) {
    const alle = [...new Set([...doks, ...ids])];
    if (alle.length === doks.length) { if (ids.length) setHinweis('Dieses Dokument ist schon dabei.'); return; }
    setLaeuft(true); setError(null);
    try {
      const r = await api.post<Gelesen>(`${F}/zettel/lesen`, { konto, doks: alle, fruehere, jahr: Number(jahr) || undefined });
      setA((x) => anhaengen(r.abrechnung, { ...LEERE_ABRECHNUNG, positionen: x.positionen.filter((p) => p.id.startsWith('H')), summenzettel: x.summenzettel.filter((s) => s.seite === null) }));
      const ohne = fruehere.filter((d) => !r.fruehere.includes(d) && !alle.includes(d));
      setFruehere(r.fruehere);
      if (ohne.length) setHinweis(`Dokument ${ohne.join(', ')} gehört zur selben Abrechnung und wurde nicht verglichen. Soll mit der Abrechnung davor verglichen werden, klicke auf „Neu beginnen“ und hake sie an.`);
      setDoks(alle); setSeiten(r.seiten); setSchon(r.schonGebucht); setGezeigt((g) => g ?? alle[0]); setMehr(false); setVoll(true); ein({ bestaetigt: false });
    } catch (x) {
      setError((x as Error).message);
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
    const neu = abrechnungAusText(text ?? '', { heute: heute(), vorbilder: vorgaben?.vorbilder, bisher: a.positionen });
    if (!neu) { setError('Bitte je Zeile eine Auslage mit Betrag eingeben, z. B. „Brötchen 12,50“.'); return; }
    aendern((x) => anhaengen(x, neu)); setText(null); setError(null); setMehr(false); setVoll(true);
  }

  async function buchen() {
    if (gesperrt.current) return;
    gesperrt.current = true; setBucht(true); setError(null);
    try {
      const { seitZaehlung: _, ...eingaben } = e;
      const r = await api.post<{ text: string; warnungen: string[] }>(`${F}/zettel/buchen`, { konto, doks, fruehere, abrechnung: a, eingaben: { ...eingaben, bank: e.bank ? { betrag: e.bank.betrag, nr: e.bank.nr } : null } });
      leeren(); setVorgaben(null);
      onGebucht(r.text, r.warnungen);
      onClose();
    } catch (x) {
      setError((x as Error).message);
    } finally {
      gesperrt.current = false; setBucht(false);
    }
  }

  const r = rechnen(a, e);
  const offen = offenePunkte(a, e);
  const offenAn = (id: string) => offen.filter((o) => o.position === id);
  const fehltEingabe = offen.filter((o) => !o.position);
  const saetze = vorgaben && !offen.some((o) => o.position) ? buchungenBilden(a, e, { einnahme: vorgaben.einnahmenKonto, bank: vorgaben.bankKonto }) : [];
  const springen = (id: string) => document.getElementById(`fi-zettel-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const kontoName = (k: string) => `${k} ${konten.find((x) => x.konto === k)?.name ?? ''}`.trim();
  const zeigen = (seite: number) => { const s = seiten.find((x) => seite >= x.von && seite <= x.bis); if (s) { setGezeigt(s.dok); setBildZeigen(true); } };

  const quellen = (
    <div className="fi-zettel__quellen">
      {vorgaben && !vorgaben.ki && (
        <MessageStrip design="Critical" hideCloseButton>Das Lesen mit KI ist noch nicht eingerichtet: Im Portal-Container fehlt ANTHROPIC_API_KEY. „Text einfügen“ geht trotzdem.</MessageStrip>
      )}
      {vorgaben?.ki && !vorgaben.paperless && <MessageStrip design="Critical" hideCloseButton>Paperless ist nicht eingerichtet – ohne Ablage können keine Fotos gelesen werden. „Text einfügen“ geht trotzdem.</MessageStrip>}
      {vorgaben?.ki && vorgaben.paperless && <>
        <section className="fi-zettel__karte" aria-label="Zum Vergleich">
          <Title level="H5" size="H5" wrappingType="Normal">Zum Vergleich, damit nichts doppelt abgerechnet wird</Title>
          {[...vorgaben.fruehere, ...fruehere.filter((d) => !vorgaben.fruehere.some((x) => x.dok === d)).map((dok) => ({ dok, datum: '', betrag: 0 }))].map((x) => (
            <CheckBox key={x.dok} wrappingType="Normal" checked={fruehere.includes(x.dok)} disabled={!fruehere.includes(x.dok) && fruehere.length >= 3}
                      text={x.datum ? `Abrechnung vom ${dat(x.datum)} (Dokument ${x.dok})` : `Dokument ${x.dok}`}
                      onChange={(ev) => setFruehere((l) => (ev.target.checked ? [...l, x.dok] : l.filter((d) => d !== x.dok)))} />
          ))}
          <div className="fi-zettel__wahl">
            <Button design="Transparent" icon="documents" disabled={fruehere.length >= 3} onClick={() => setWaehlen('frueher')}>Andere frühere Abrechnung wählen</Button>
            <span className="fi-zettel__summenfeld"><Label for="fi-zettel-jahr">Abrechnungsjahr</Label><Input id="fi-zettel-jahr" type="Number" value={jahr} style={{ width: '5.5rem' }} onInput={(ev) => setJahr(ev.target.value)} /></span>
          </div>
        </section>
        <AblageFlaeche ziel={ziel} scannen kompakt={voll} accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" titel="Zettel und Bons hier ablegen"
                       text={voll ? 'Weitere Zettel hierher ziehen oder auswählen' : 'Fotos oder PDF hierher ziehen oder auswählen, am besten alle auf einmal: Summenzettel, einzelne Zettel und Bons. Die Dateien werden in Paperless abgelegt und dann gelesen.'} />
        {voll && doks.length > 0 && <Label wrappingType="Normal">Alle Dokumente werden zusammen neu gelesen. Deine Änderungen an gelesenen Positionen gehen dabei verloren.</Label>}
      </>}
      <div className="fi-zettel__knoepfe">
        {vorgaben?.ki && vorgaben.paperless && <Button icon="documents" onClick={() => setWaehlen('neu')}>Aus Paperless wählen</Button>}
        <Button icon="paste" design="Transparent" onClick={() => setText((t) => (t === null ? '' : null))}>Text einfügen</Button>
      </div>
      {text !== null && (
        <div className="fi-zettel__text">
          <Label for="fi-zettel-text" wrappingType="Normal">Je Zeile eine Auslage, der Betrag am Ende. Auch aus Excel kopierte Spalten.</Label>
          <TextArea id="fi-zettel-text" rows={6} value={text} placeholder={'14.09. Vorstandssitzung 24,60\nServietten 2,85\nSumme 27,45'} onInput={(ev) => setText(ev.target.value)} />
          <Button design="Emphasized" disabled={!text.trim()} onClick={textUebernehmen}>Zeilen prüfen</Button>
        </div>
      )}
    </div>
  );

  const zeile = (p: Position) => {
    const o = offenAn(p.id);
    const fehlt = (feld: string) => o.some((x) => x.feld === feld);
    const fragen = a.rueckfragen.map((f, i) => ({ ...f, i })).filter((f) => f.position === p.id);
    const unter = r.unterSummen.find((u) => u.position === p.id);
    const leise = [p.datum ? dat(p.datum) : '', p.berechnung, p.pfand ? `davon Pfand ${centEur(p.pfand)}` : '', p.bonGesamt !== null && p.bonGesamt !== p.betrag ? `Bon über ${centEur(p.bonGesamt)}` : '',
      [NACHWEIS[p.nachweis], p.nachweisText].filter(Boolean).join(': '), p.vermerk ? `Vermerk: „${p.vermerk}“` : '', p.hinweis].filter(Boolean);
    return (
      <div key={p.id} id={`fi-zettel-${p.id}`} className={`fi-zettel__zeile${o.length ? ' fi-zettel__zeile--offen' : ''}${p.status === 'doppelt' ? ' fi-zettel__zeile--doppelt' : ''}`}>
        <Input className="fi-zettel__was" accessibleName="Text" value={p.text} maxlength={100} placeholder="Anlass oder Einkauf" valueState={fehlt('text') ? 'Critical' : 'None'} onInput={(ev) => upd(p.id, { text: ev.target.value })} />
        <BetragFeld name={`Betrag ${p.text}`} wert={p.betrag || null} offen={fehlt('betrag') || fehlt('lesbar')} placeholder="Betrag" onWert={(b) => upd(p.id, { betrag: b ?? 0, sicher: true })} />
        <KontoBox konten={konten} value={p.konto} ohne={konto} placeholder="Konto wählen …" style={{ width: '100%', minWidth: 0 }} onChange={(k) => upd(p.id, { konto: k })} />
        <Select className="fi-zettel__status" accessibleName={`Status ${p.text}`} valueState={fehlt('status') ? 'Critical' : 'None'} onChange={(ev) => upd(p.id, { status: (ev.detail.selectedOption as HTMLElement).dataset.key as Status })}>
          {(Object.keys(STATUS) as Status[]).map((s) => <Option key={s} data-key={s} selected={s === p.status}>{STATUS[s]}</Option>)}
        </Select>
        <Button className="fi-zettel__weg" design="Transparent" icon="delete" tooltip="Position entfernen" accessibleName={`${p.text || 'Position'} entfernen`}
                onClick={() => aendern((x) => ({ positionen: x.positionen.filter((y) => y.id !== p.id), summenzettel: x.summenzettel.map((s) => ({ ...s, enthaelt: s.enthaelt.filter((y) => y !== p.id) })),
                  unterpositionen: x.unterpositionen.filter((y) => y.position !== p.id), widersprueche: x.widersprueche.filter((y) => y.position !== p.id), rueckfragen: x.rueckfragen.filter((y) => y.position !== p.id) }))} />
        <div className="fi-zettel__info">
          {fehlt('betrag') && <strong>Betrag fehlt</strong>}
          {fehlt('lesbar') && <><strong>Schlecht lesbar, bitte vergleichen</strong><Button design="Transparent" onClick={() => upd(p.id, { sicher: true })}>{betragText(p.betrag / 100)} stimmt so</Button></>}
          {p.status !== 'verrechnen' && (p.statusGrund || p.fiBelegAlt) && <span>{[p.statusGrund, p.fiBelegAlt].filter(Boolean).join(' · ')}</span>}
          {leise.map((t, i) => <span key={i}>{t}</span>)}
          {p.seiten.map((s) => <Link key={s} onClick={() => zeigen(s)}>Beleg {s}</Link>)}
          {unter && <span>{unter.differenz ? `Unterpositionen ergeben ${centEur(unter.summe)}, Differenz ${centEur(unter.differenz)}` : `Unterpositionen stimmen (${centEur(unter.summe)})`}</span>}
        </div>
        {fragen.map((f) => (
          <div key={f.i} className="fi-zettel__frage">
            <Text>{f.erledigt ? 'Geklärt: ' : 'Rückfrage: '}{f.frage}{f.auswirkung ? ` (${centEur(f.auswirkung)})` : ''}</Text>
            <Button design="Transparent" accessibleName={`Rückfrage zu ${p.text} ${f.erledigt ? 'wieder öffnen' : 'geklärt'}`}
                    onClick={() => aendern((x) => ({ ...x, rueckfragen: x.rueckfragen.map((y, j) => (j === f.i ? { ...y, erledigt: !y.erledigt } : y)) }))}>{f.erledigt ? 'Wieder öffnen' : 'Geklärt'}</Button>
          </div>
        ))}
        {a.widersprueche.filter((w) => w.position === p.id).map((w, i) => <div key={i} className="fi-zettel__frage"><Text>Widerspruch: {w.text}</Text></div>)}
      </div>
    );
  };

  const block = (name: string) => {
    const pruefung = r.pruefungen.find((s) => s.name === name);
    return (
      <section key={name} className="fi-zettel__karte" aria-label={name}>
        <Title level="H5" size="H5" wrappingType="Normal">{name}</Title>
        {a.positionen.filter((p) => p.block === name).map(zeile)}
        <div className="fi-zettel__summe">
          <Button design="Transparent" icon="add" onClick={() => aendern((x) => {
            const id = freieId(x.positionen);
            return { ...x, positionen: [...x.positionen, neuePosition(id, { block: name })], summenzettel: x.summenzettel.map((s) => (s.name === name ? { ...s, enthaelt: [...s.enthaelt, id] } : s)) };
          })}>Position ergänzen</Button>
          <strong>Summe {centEur(r.bloecke.find((b) => b.name === name)?.summe ?? 0)}</strong>
          {pruefung && <ObjectStatus state={pruefung.fehler ? 'Critical' : 'Positive'} showDefaultIcon>
            {pruefung.fehler ? `Auf dem Zettel steht ${centEur(pruefung.notiert)}, richtig ist ${centEur(pruefung.gerechnet)}` : 'stimmt mit dem Zettel'}
          </ObjectStatus>}
        </div>
      </section>
    );
  };

  const wert = (t: string, b: number | null, fett = false) => <div className={`fi-zettel__wert${fett ? ' fi-zettel__wert--fett' : ''}`}><span>{t}</span><span>{b === null ? '–' : centEur(b)}</span></div>;
  const uebrigeSummen = r.pruefungen.filter((s) => !r.bloecke.some((b) => b.name === s.name));
  const allgemein = [...a.widersprueche.filter((w) => !w.position).map((w) => `Widerspruch: ${w.text}`), ...a.rueckfragen.filter((f) => !f.position).map((f) => `Rückfrage: ${f.frage}`)];

  const eingaben = (
    <section id="fi-zettel-eingaben" className={`fi-zettel__karte${fehltEingabe.length ? ' fi-zettel__karte--offen' : ''}`} aria-label="Geld und Kasse">
      <Title level="H5" size="H5">Geld und Kasse</Title>
      <div className="fi-zettel__felder">
        <div><Label for="fi-zettel-name">Abrechnung von</Label><Input id="fi-zettel-name" value={e.name} maxlength={60} placeholder="Name, freiwillig" onInput={(ev) => ein({ name: ev.target.value })} /></div>
        <div><Label required>Buchungsdatum</Label><DatePicker accessibleName="Buchungsdatum" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={e.datum} onChange={(ev) => ein({ datum: ev.detail.value })} /></div>
        <div><Label required>Bar übergeben</Label><BetragFeld name="Bar übergeben" wert={e.bar} placeholder="0,00" onWert={(bar) => ein({ bar })} /></div>
        <div><Label wrappingType="Normal">Kassenbestand {vorgaben?.zaehlung ? `gezählt am ${dat(vorgaben.zaehlung.stichtag)}` : 'zuletzt gezählt'}</Label><BetragFeld name="Kassenbestand zuletzt gezählt" wert={e.bestand} placeholder="nicht gezählt" onWert={(bestand) => ein({ bestand })} /></div>
      </div>
      <div className="fi-zettel__frageblock" role="radiogroup" aria-label="Wurden die Ausgaben zusätzlich zum Bargeld verrechnet?">
        <Label required wrappingType="Normal">Wurden die Ausgaben zusätzlich zum Bargeld verrechnet?</Label>
        <RadioButton name="fi-zettel-verrechnet" text="Ja, sie waren vom Bargeld schon abgezogen" wrappingType="Normal" checked={e.verrechnet === true} onChange={() => ein({ verrechnet: true, erstattet: false })} />
        <RadioButton name="fi-zettel-verrechnet" text="Nein, sie sind noch zu erstatten" wrappingType="Normal" checked={e.verrechnet === false} onChange={() => ein({ verrechnet: false })} />
      </div>
      {e.verrechnet === false && <CheckBox wrappingType="Normal" checked={e.erstattet} text={`${centEur(r.zuVerrechnen)} sind aus der Kasse erstattet, Ausgaben mitbuchen`} onChange={(ev) => ein({ erstattet: ev.target.checked })} />}
      <div className="fi-zettel__felder">
        <div><Label>Bankeinzahlung</Label>
          <Select accessibleName="Bankeinzahlung" style={{ width: '100%' }} onChange={(ev) => {
            const k = (ev.detail.selectedOption as HTMLElement).dataset.key!;
            const gebucht = vorgaben?.einzahlungen.find((x) => x.nr === k);
            const bank: Einzahlung | null = gebucht ? { ...gebucht } : k === 'neu' ? { betrag: 0, nr: null, datum: null } : null;
            ein({ bank });
          }}>
            <Option data-key="" selected={!e.bank}>keine</Option>
            {(vorgaben?.einzahlungen ?? []).map((x) => <Option key={x.nr} data-key={x.nr} selected={e.bank?.nr === x.nr}>{`schon gebucht: ${centEur(x.betrag)} am ${dat(x.datum)}, ${belegText(x.beleg, x.nr)}`}</Option>)}
            <Option data-key="neu" selected={!!e.bank && !e.bank.nr}>noch nicht gebucht, jetzt mitbuchen</Option>
          </Select></div>
        {e.bank && !e.bank.nr && <div><Label required>Betrag der Einzahlung</Label><BetragFeld name="Betrag der Einzahlung" wert={e.bank.betrag || null} placeholder="0,00" onWert={(b) => ein({ bank: { betrag: b ?? 0, nr: null, datum: e.datum } })} /></div>}
      </div>
      {e.bank && !e.bank.nr && <Label wrappingType="Normal">Holst du die Kontoumsätze später über den Bankimport, buche die Einzahlung dort nicht noch einmal.</Label>}
    </section>
  );

  const ergebnis = (
    <section className="fi-zettel__karte" aria-label="Ergebnis">
      <Title level="H5" size="H5">Ergebnis</Title>
      {wert('Ausgaben laut Belegen', r.lautBelegen)}
      {wert('davon doppelt', r.doppelt)}
      {wert('Zu verrechnen', r.zuVerrechnen, true)}
      {wert('Einnahme brutto', e.bar === null || e.verrechnet === null ? null : r.brutto, true)}
      {r.zuErstatten > 0 && wert('Noch zu erstatten', r.zuErstatten)}
      {r.weitere !== 0 && e.bestand !== null && wert('Weitere Kassenbuchungen seit der Zählung', r.weitere)}
      {wert('Sollbestand Kasse', e.bar === null || e.verrechnet === null ? null : r.soll, true)}
      {saetze.length > 0 && <>
        <Label>Buchungssätze (Soll an Haben)</Label>
        {saetze.flatMap((s, i) => s.positionen.map((q, j) => (
          <div key={`${i}-${j}`} className="fi-zettel__wert"><span>{q.betrag > 0 ? `${kontoName(konto)} an ${kontoName(q.konto)}` : `${kontoName(q.konto)} an ${kontoName(konto)}`}</span><span>{centEur(Math.abs(q.betrag))}</span></div>
        )))}
      </>}
      {e.bank?.nr && <Label wrappingType="Normal">Die Bankeinzahlung ist schon gebucht ({belegText(e.bank.beleg, e.bank.nr)}) und wird nicht noch einmal gebucht.</Label>}
      <CheckBox wrappingType="Normal" checked={e.bestaetigt} disabled={offen.some((o) => o.position)} text="Ich habe die Positionen mit den Belegen verglichen" onChange={(ev) => ein({ bestaetigt: ev.target.checked })} />
      {doks.length > 0 && <Label wrappingType="Normal">Nach dem Buchen entsteht das PDF der Abrechnung mit allen Belegen als neue Version von Dokument {doks[0]}, die Kurzfassung steht als Notiz an der Buchung.</Label>}
    </section>
  );

  return createPortal(<>
    <Dialog open={open} resizable onClose={onClose} style={{ width: DIALOG_BREITE.XXL, height: voll ? '94vh' : undefined }}
            headerText={`Aus Zetteln übernehmen – Konto ${kontoName(konto)}`}
            footer={<FussLeiste startContent={voll ? <Text>{offen.length ? `Noch ${offen.length === 1 ? 'eine Stelle' : `${offen.length} Stellen`} zu klären` : `Zu verrechnen ${centEur(r.zuVerrechnen)}`}</Text> : undefined} endContent={<>
              {voll && <Button design="Emphasized" disabled={!!offen.length || laeuft || bucht} loading={bucht} onClick={() => void buchen()}>Abrechnung buchen</Button>}
              {voll && <Button design="Transparent" disabled={laeuft || bucht} onClick={leeren}>Neu beginnen</Button>}
              <Button onClick={onClose}>{voll ? 'Schließen' : 'Abbrechen'}</Button>
            </>} />}>
      <div className="fi-zettel">
        {error && <MessageStrip design="Negative" style={{ whiteSpace: 'pre-line' }} onClose={() => setError(null)}>{error}</MessageStrip>}
        {hinweis && <MessageStrip design="Information" onClose={() => setHinweis(null)}>{hinweis}</MessageStrip>}
        {laeuft && <div className="fi-zettel__warten" role="status"><BusyIndicator active delay={0} /><Text>Die KI liest die Belege und vergleicht sie mit früheren Buchungen. Das kann einige Minuten dauern.</Text></div>}
        {!voll && !laeuft && <>
          {!vorgaben && !error && <BusyIndicator active />}
          {vorgaben && quellen}
          {vorgaben?.ki && <Label wrappingType="Normal">Zum Lesen gehen die Belege, die gewählten früheren Abrechnungen und die Kassenausgaben der letzten 12 Monate mit Text an die Claude-API (Anthropic). Das kostet vom API-Guthaben des Portals. Gebucht wird dabei nichts.</Label>}
        </>}
        {voll && !laeuft && (
          <div className={`fi-zettel__teilung${doks.length ? '' : ' fi-zettel__teilung--ohne'}`}>
            {doks.length > 0 && (
              <div className="fi-zettel__bild">
                {klein && <Button icon={bildZeigen ? 'hide' : 'show'} onClick={() => setBildZeigen(!bildZeigen)}>{bildZeigen ? 'Dokument ausblenden' : 'Dokument ansehen'}</Button>}
                {(!klein || bildZeigen) && <>
                  {seiten.length > 1 && <div className="fi-zettel__knoepfe">{seiten.map((s) => <Button key={s.dok} design={s.dok === gezeigt ? 'Emphasized' : 'Default'} onClick={() => setGezeigt(s.dok)}>{s.von === s.bis ? `Beleg ${s.von}` : `Beleg ${s.von} bis ${s.bis}`}</Button>)}</div>}
                  <BelegVorschau id={gezeigt} hoehe={klein ? '60vh' : 'calc(94vh - 10rem)'} />
                </>}
              </div>
            )}
            <div className="fi-zettel__liste">
              {schon.map((s) => <MessageStrip key={s.dok} design="Critical" hideCloseButton>Dokument {s.dok} hängt schon an {s.buchungen.slice(0, 5).join(', ')}{s.buchungen.length > 5 ? ` und ${s.buchungen.length - 5} weiteren` : ''}. Zum Prüfen kannst du es lesen, buche es aber nicht noch einmal. Diese Buchungen gelten beim Vergleich nicht als doppelt.</MessageStrip>)}
              {offen.length > 0 ? (
                <MessageStrip design="Critical" hideCloseButton>
                  <strong>{offen.length === 1 ? 'Eine Stelle ist noch zu klären.' : `${offen.length} Stellen sind noch zu klären.`}</strong> Gebucht ist noch nichts.
                  <ul className="fi-zettel__offen">{offen.map((o, i) => <li key={i}><Link wrappingType="Normal" onClick={() => springen(o.position ?? 'eingaben')}>{o.text}</Link></li>)}</ul>
                </MessageStrip>
              ) : <MessageStrip design="Positive" hideCloseButton>Alles geklärt. Mit „Abrechnung buchen“ wird gebucht.</MessageStrip>}
              {r.bloecke.map((b) => block(b.name))}
              {!r.bloecke.length && <Button icon="add" onClick={() => aendern((x) => ({ ...x, positionen: [...x.positionen, neuePosition(freieId(x.positionen))] }))}>Position ergänzen</Button>}
              {(uebrigeSummen.length > 0 || allgemein.length > 0) && <MessageStrip design="Information" hideCloseButton>
                {uebrigeSummen.map((s) => <div key={s.name}>{s.fehler ? `${s.name}: auf dem Zettel steht ${centEur(s.notiert)}, richtig ist ${centEur(s.gerechnet)}` : `${s.name}: ${centEur(s.notiert)} stimmt`}</div>)}
                {allgemein.map((t) => <div key={t}>{t}</div>)}
              </MessageStrip>}
              <div>{mehr ? quellen : <Button icon="add" onClick={() => setMehr(true)}>Weitere Zettel</Button>}</div>
              {eingaben}
              {ergebnis}
            </div>
          </div>
        )}
      </div>
    </Dialog>
    <ZuordnenDialog open={!!waehlen} ziele={[]} titel={waehlen === 'frueher' ? 'Frühere Abrechnung aus Paperless wählen' : 'Auslagenzettel aus Paperless wählen'} onClose={() => setWaehlen(null)}
                    onPick={(ids) => { if (waehlen === 'frueher') setFruehere((l) => [...new Set([...l, ...ids])].slice(0, 3)); else void lesen(ids); }} />
  </>, document.body);
}
