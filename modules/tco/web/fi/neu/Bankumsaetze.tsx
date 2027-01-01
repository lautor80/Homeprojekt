import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, DatePicker, Dialog, Input, Label, Link, MessageStrip, ObjectStatus, Option, Select, Text, Title } from '@ui5/webcomponents-react';
import { AblageFlaeche } from '@core/ablage';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE, useKlein } from '@core/geraet';
import { dat, eur } from '../../util';
import { BankZugangDialog } from '../BankZugang';
import { ZuordnenDialog } from '../FiDialoge';
import { fiBelegZiel } from '../ablage';
import { auszuegeOeffnen, istAuszugDatei, type AuszugWunsch } from '../auszug';
import { abzugText, onlinePositionText } from '../positionen';
import { PositionFelder } from '../PositionFelder';
import { GebuehrHinweis } from '../GebuehrHinweis';
import { berechnet, gebuehrOffen, pos, useBankimport, type Row } from '../bankimport';
import { anderweitigBelegt } from '../belegwahl';
import { betragText, rechnungsKonto, type FiInit, type OffeneRechnung } from '../typen';
import { gruppeVon, rechnungenSortiert, type Gruppe } from './regeln';
import { Betrag } from './teile';

const GRUPPEN: { key: Gruppe; text: string }[] = [
  { key: 'fehlt', text: 'Gegenkonto fehlt' }, { key: 'pruefen', text: 'Bitte prüfen' }, { key: 'bereit', text: 'Bereit zum Buchen' }, { key: 'spaeter', text: 'Später klären' }, { key: 'gebucht', text: 'Schon gebucht' },
];

/** Neue Ansicht des Bankimports: Umsätze nach Handlungsbedarf sortiert, bearbeitet wird nur der gewählte */
export function Bankumsaetze({ init, konto, auszugWunsch, rechnungen, onZurueck, onDone }: {
  init: FiInit; konto: string; auszugWunsch: AuszugWunsch | null; rechnungen: OffeneRechnung[]; onZurueck: () => void; onDone: (text: string, warnungen: string[]) => void;
}) {
  const [meldung, setMeldung] = useState<string | null>(null);
  const [warnung, setWarnung] = useState<string | null>(null);
  const im = useBankimport({
    open: true, modus: 'bank', start: konto, konten: init.konten, bankkonten: init.bankkonten, manuellKonten: init.manuellKonten, auszugKonten: init.auszugKonten, auszugWunsch, rechnungen, entwuerfe: true,
    onClose: () => undefined, onDone: (t, w) => { setMeldung(t); setWarnung(w.length ? w.join('\n') : null); onDone(t, w); },
  });
  const { rows, datei } = im;
  const [wahl, setWahl] = useState<number | null>(null);
  const [quelle, setQuelle] = useState(false);
  const schmal = useKlein(1100);

  // schon abgerufene Umsätze gleich zeigen – ohne die Automatik: gebucht wird erst auf Klick
  const geladen = useRef('');
  const passt = im.abrufPassend?.iban ?? '';
  useEffect(() => {
    if (!passt || !im.konto || geladen.current === im.konto) return;
    geladen.current = im.konto;
    if (im.auszugGewuenscht) return;
    void im.abgerufeneLaden(false, false);
  }, [passt, im.konto]); // eslint-disable-line react-hooks/exhaustive-deps

  const mitGruppe = useMemo(() => rows.map((r) => ({ r, b: berechnet(r), g: gruppeVon(r, berechnet(r).positionen.some((p) => !p.gkonto), gebuehrOffen(r)) })), [rows]);
  const neue = mitGruppe.filter((x) => x.g !== 'gebucht');
  const bereit = mitGruppe.filter((x) => x.g === 'bereit');
  const cent = (n: number) => Math.round(n * 100) / 100;
  const summe = cent(bereit.reduce((s, x) => s + x.b.betrag, 0));
  const saldo = datei ? cent(datei.saldoFi + summe) : null;
  const offen = datei && datei.endsaldo !== null ? cent(datei.endsaldo - saldo!) : null;
  const reihenfolge = GRUPPEN.flatMap((g) => mitGruppe.filter((x) => x.g === g.key));
  const akt = mitGruppe.find((x) => x.r.uid === wahl && x.r.neu) ?? null;
  // am Rechner steht der erste offene Umsatz gleich rechts bereit
  useEffect(() => {
    if (schmal || akt) return;
    setWahl(reihenfolge.find((x) => x.g === 'fehlt' || x.g === 'pruefen')?.r.uid ?? null);
  }, [rows, schmal]); // eslint-disable-line react-hooks/exhaustive-deps

  /** bestätigen bzw. zurückstellen und zum nächsten offenen Umsatz */
  function weiter(r: Row, stand: Row['stand']) {
    im.upd(r.uid, (x) => ({ ...x, stand }));
    const zu = reihenfolge.filter((x) => x.r.uid !== r.uid && (x.g === 'fehlt' || x.g === 'pruefen'));
    setWahl((stand ? zu[0]?.r.uid : r.uid) ?? null);
  }

  const kurz = (x: (typeof mitGruppe)[number]) => {
    const { r, b } = x;
    if (!r.neu) return r.statusText;
    if (r.laufid) return 'Sollstellung';
    if (r.rueck) return 'Rücklastschrift';
    const p = b.positionen;
    if (p.length > 1) return `${p.length} Konten: ${p.map((y) => y.gkonto || '?').join(', ')}`;
    if (!p[0]?.gkonto) return 'Konto wählen …';
    return `${p[0].gkonto} ${init.konten.find((k) => k.konto === p[0].gkonto)?.name ?? ''}${p[0].rgnr ? ` · ${p[0].rgnr}` : ''}`;
  };
  const warum = (r: Row) => [r.stand === 'bereit' ? 'von dir bestätigt' : '', r.sicherText.replace(/^(Sicherer Treffer|Bitte prüfen): /, ''), r.herkunft].filter(Boolean)[0] ?? '';

  const editor = akt && <Editor key={akt.r.uid} im={im} r={akt.r} g={akt.g} init={init} rechnungen={rechnungen} onWeiter={(s) => weiter(akt.r, s)} />;
  const quellen = (
    <div className="fi-n__karte fi-n__block">
      {im.nurAuszug ? <Text>Konto {im.konto} wird aus Kontoauszügen gebucht. Lege den Auszug unter „Kontoauszüge“ ab, seine offenen Zeilen erscheinen dann hier mit Buchungsvorschlag.</Text>
        : <AblageFlaeche ziel={{ titel: `Bankdatei Konto ${im.konto}`, annehmen: (fs) => { if (fs.some(istAuszugDatei)) { auszuegeOeffnen(fs.filter(istAuszugDatei)); return; } setQuelle(false); void im.dateiLaden(fs[0]); } }} groesse="Dot"
                     accept=".csv,.txt,.xml,.zip,.sta,.mt940,.940,.pdf,image/*,text/csv,text/plain,text/xml,application/xml,application/zip,application/pdf"
                     titel="Bankdatei hier ablegen" text="CSV, camt oder MT940 hierher ziehen oder klicken; Kontoauszüge als PDF oder Foto werden abgelegt und zugeordnet" />}
      {im.abrufAn && !im.nurAuszug && <div className="fi-n__knoepfe">
        {!im.abrufPassend && im.abrufFrei.length > 1 && <Select onChange={(e) => im.setAbrufIban((e.detail.selectedOption as HTMLElement).dataset.i ?? '')}>
          <Option data-i="" selected={!im.abrufIban}>– Bankkonto wählen –</Option>
          {im.abrufFrei.map((k) => <Option key={k.iban} data-i={k.ibanRoh ?? k.iban} selected={im.abrufIban === (k.ibanRoh ?? k.iban)}>{k.iban}</Option>)}
        </Select>}
        {im.abrufZiel && <><Label for="fi-n-ab">Umsätze ab</Label><DatePicker id="fi-n-ab" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={im.abrufVon} style={{ width: '9rem' }} onChange={(e) => im.setAbrufVon(e.detail.value)} />
          <Button disabled={im.busy} onClick={() => im.abgerufeneLaden(false, false)}>Abgerufene laden</Button></>}
        <Button design="Transparent" icon="action-settings" onClick={() => im.setZugang(true)}>Bankzugang</Button>
        {!im.abrufZiel && <Text className="fi-n__leise">Für Konto {im.konto} ist noch kein Bankkonto per FinTS abrufbar.</Text>}
      </div>}
    </div>
  );

  return (
    <AppPage title="Bankumsätze buchen" subtitle={datei?.info || 'Umsätze laden, prüfen und buchen'}
             actions={<>
               <Button icon="nav-back" onClick={onZurueck}>Zurück zur Liste</Button>
               {im.abrufAn && im.abrufZiel && !im.nurAuszug && <Button icon="download" disabled={im.busy} onClick={() => im.abgerufeneLaden(true)}>Von der Bank abrufen</Button>}
               {datei && !im.nurAuszug && <Button icon="upload" onClick={() => setQuelle(!quelle)}>Datei oder Zeitraum</Button>}
               {init.paperless && <Button icon="monitor-payments" onClick={() => auszuegeOeffnen(null)}>Kontoauszüge</Button>}
             </>}
             footer={datei && neue.length > 0 ? <>
               <Text className="fi-n__leise">Angefangene Kontierungen bleiben gespeichert.</Text>
               <Button design="Emphasized" disabled={!bereit.length || im.busy} loading={im.busy} onClick={() => { setWahl(null); void im.buchen(bereit.map((x) => x.r)); }}>
                 {bereit.length ? `${bereit.length} ${bereit.length === 1 ? 'Umsatz' : 'Umsätze'} buchen · ${eur(summe)}` : 'Noch nichts bereit'}
               </Button>
             </> : undefined}>
      <div className="fi-n">
        <div className="fi-n__summen">
          <div className="fi-n__feld"><Label for="fi-n-konto">Konto</Label>
            <Select id="fi-n-konto" disabled={!im.geldkonten.length || im.busy} onChange={(e) => { setMeldung(null); setWahl(null); im.kontoWechseln((e.detail.selectedOption as HTMLElement).dataset.key!); }}>
              {im.geldkonten.map((k) => <Option key={k} data-key={k} selected={k === im.konto}>{`${k} ${init.konten.find((x) => x.konto === k)?.name ?? ''}`}</Option>)}
            </Select></div>
          {datei && <>
            <div><span className="fi-n__leise">Endsaldo Bank, {dat(datei.bis)}</span><b>{datei.endsaldo === null ? '–' : eur(datei.endsaldo)}</b></div>
            <div><span className="fi-n__leise">FI nach dem Buchen</span><b>{eur(saldo)}</b></div>
            {offen !== null && <div><span className="fi-n__leise">Noch offen</span><b>{offen === 0 ? 'stimmt mit der Bank überein' : eur(offen)}</b></div>}
            {neue.length > 0 && <div className="fi-n__fortschritt"><label>{bereit.length} von {neue.length} bereit zum Buchen<progress value={bereit.length} max={neue.length} /></label></div>}
          </>}
        </div>
        {im.error && <MessageStrip design="Negative" onClose={() => im.setError(null)} style={{ whiteSpace: 'pre-line' }}>{im.error}</MessageStrip>}
        {meldung && <MessageStrip design="Positive" onClose={() => setMeldung(null)}>{meldung}</MessageStrip>}
        {warnung && <MessageStrip design="Critical" onClose={() => setWarnung(null)} style={{ whiteSpace: 'pre-line' }}>{warnung}</MessageStrip>}
        {datei?.automatik?.text && <MessageStrip design={datei.automatik.gebucht ? 'Positive' : 'Information'} hideCloseButton>{datei.automatik.text}.</MessageStrip>}
        {(datei?.automatik?.warnungen ?? []).map((h) => <MessageStrip key={h} design="Critical" hideCloseButton>{h}</MessageStrip>)}
        {(datei?.hinweise ?? []).map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
        {!im.nurAuszug && !im.ausAuszug && im.auszugOffen > 0 && <MessageStrip design="Information" hideCloseButton>{im.auszugOffen === 1 ? '1 Zeile aus einem Kontoauszug ist' : `${im.auszugOffen} Zeilen aus Kontoauszügen sind`} noch nicht gebucht. <Link onClick={() => { setWahl(null); void im.auszugLaden(); }}>Anzeigen</Link></MessageStrip>}
        {!im.geldkonten.length && <MessageStrip design="Critical" hideCloseButton>Es ist kein Konto mit Bankdatei hinterlegt. Bitte unter Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank eintragen.</MessageStrip>}
        {im.busy && !datei && <Text>Umsätze werden geladen …</Text>}
        {im.konto && ((!datei && !im.busy) || quelle) && quellen}
        {datei && !neue.length && <MessageStrip design="Positive" hideCloseButton>Alle Umsätze sind gebucht.</MessageStrip>}
        {datei && (
          <div className={`fi-n__teilung${!schmal && akt ? ' fi-n__teilung--breit' : ''}`}>
            <div className="fi-n__liste">
              {GRUPPEN.map((g) => {
                const l = mitGruppe.filter((x) => x.g === g.key);
                if (!l.length) return null;
                const zu = g.key === 'gebucht' && !im.gebuchtZeigen;
                return (
                  <section key={g.key} className="fi-n__karte">
                    <h2 className={`fi-n__gruppe fi-n__gruppe--${g.key}`}><span>{g.text} ({l.length})</span>
                      {g.key === 'gebucht' ? <Link onClick={() => im.setGebuchtZeigen(zu)}>{zu ? 'einblenden' : 'ausblenden'}</Link> : <span>{eur(cent(l.reduce((s, x) => s + x.b.betrag, 0)))}</span>}</h2>
                    {!zu && l.map((x) => (
                      <div key={x.r.uid} className={`fi-n__umsatz${x === akt ? ' fi-n__umsatz--aktiv' : ''}`} onClick={() => x.r.neu && setWahl(x.r.uid)}>
                        <span>{dat(x.r.datum).slice(0, 6)}</span>
                        <button type="button" className="fi-n__haupt" disabled={!x.r.neu} aria-pressed={x === akt}><b>{x.r.name || '–'}</b><small>{x.r.zweck}</small></button>
                        <span className="fi-n__gegen">{kurz(x)}{x.r.neu && <small>{warum(x.r)}</small>}</span>
                        <Betrag konto="1200" betrag={x.b.betrag} />
                      </div>
                    ))}
                  </section>
                );
              })}
            </div>
            {!schmal && akt && <aside className="fi-n__karte fi-n__detail" aria-label="Umsatz bearbeiten">{editor}</aside>}
          </div>
        )}
      </div>
      {schmal && createPortal(<Dialog open={!!akt} headerText="Umsatz bearbeiten" onClose={() => setWahl(null)} style={{ width: DIALOG_BREITE.M }} footer={<FussLeiste endContent={<Button onClick={() => setWahl(null)}>Schließen</Button>} />}>
        <div className="fi-n">{editor}</div>
      </Dialog>, document.body)}
      {im.bank.dialog}
      {im.abrufAn && <BankZugangDialog open={im.zugang} onClose={() => { im.setZugang(false); void im.ladeAbrufKonten(); }} />}
      <ZuordnenDialog open={!!im.belegFuer} ziele={[]} vorauswahl={im.belegFuer?.belege ?? []} belegt={anderweitigBelegt(rows, im.belegFuer?.uid)}
                      titel={im.belegFuer ? `Beleg zum Umsatz wählen – ${dat(im.belegFuer.datum)} ${im.belegFuer.text} ${eur(im.belegFuer.betrag)}` : ''}
                      onClose={() => im.setBelegFuer(null)} onPick={(ids) => im.belegFuer && im.upd(im.belegFuer.uid, (x) => ({ ...x, belege: ids, belegText: '' }))} />
    </AppPage>
  );
}

/** Kontierung des gewählten Umsatzes; jede Änderung nimmt eine Bestätigung zurück, bis „Passt, weiter“ gedrückt ist */
function Editor({ im, r, g, init, rechnungen, onWeiter }: {
  im: ReturnType<typeof useBankimport>; r: Row; g: Gruppe; init: FiInit; rechnungen: OffeneRechnung[]; onWeiter: (stand: Row['stand']) => void;
}) {
  const b = berechnet(r);
  const konten = init.konten;
  const upd = (f: (x: Row) => Row) => im.upd(r.uid, (x) => ({ ...f(x), stand: '' }));
  const updPos = (i: number, p: Partial<Row['positionen'][number]>) => upd((x) => ({ ...x, art: 'hand', positionen: x.positionen.map((y, j) => (j === i ? { ...y, ...p } : y)) }));
  const sortiert = useMemo(() => rechnungenSortiert(rechnungen, r.betrag), [rechnungen, r.betrag]);
  const eintraege = (gewaehlt?: string | null) => [
    ...(gewaehlt && !sortiert.some((x) => x.rgnr_txt === gewaehlt) ? [{ key: gewaehlt, text: gewaehlt }] : []),
    ...sortiert.map((x) => ({ key: x.rgnr_txt, text: `${x.rgnr_txt} – ${x.kunde}`, zusatz: `offen ${eur(x.offen)}` })),
  ];
  const eine = r.positionen.length === 1;
  const p0 = r.positionen[0];
  const gleich = eine && r.betrag > 0 ? sortiert.filter((x) => x.offen.toFixed(2) === r.betrag.toFixed(2)).slice(0, 5) : [];
  const lauf = im.datei?.laeufe.find((x) => x.laufid === r.laufid);
  const ziel = fiBelegZiel([], `Umsatz ${dat(r.datum)} ${r.text || r.name}`.trim(), (ids) => { if (ids.length) upd((x) => ({ ...x, belege: [...new Set([...x.belege, ...ids])], belegText: '' })); });

  return (
    <>
      <div className="fi-n__kopf">
        <div><Title level="H5" wrappingType="Normal">{r.name || '–'}</Title><span className="fi-n__leise">{[dat(r.datum), r.zweck].filter(Boolean).join(' · ')}</span></div>
        <Betrag konto="1200" betrag={r.betrag} gross />
      </div>
      {[r.sicherText, r.herkunft, r.zahlerText].filter(Boolean).map((t) => <Text key={t} className="fi-n__leise">{t}</Text>)}
      {r.laufid ? (
        <div className="fi-n__treffer fi-n__treffer--ruhig">
          <ObjectStatus state={lauf && lauf.summe === r.betrag ? 'Positive' : 'Critical'} showDefaultIcon>{lauf ? `${lauf.text}, ${eur(lauf.summe)}` : `Sollstellung Lauf ${Number(r.laufid)}`}</ObjectStatus>
          <Text>Wird je Position auf die Erlöskonten aufgeteilt{lauf && lauf.summe !== r.betrag ? ' – Summe passt nicht zur Gutschrift (Rücklastschrift?)' : ''}.</Text>
          <Button design="Transparent" icon="decline" onClick={() => upd((x) => ({ ...x, laufid: null, art: 'hand', herkunft: '' }))}>Zuordnung aufheben</Button>
        </div>
      ) : r.rueck ? (
        <div className="fi-n__treffer">
          <ObjectStatus state="Negative" showDefaultIcon>Rücklastschrift {r.rueck.e2e} · Hallenrechnung {r.rueck.rechnungen.join(', ')}</ObjectStatus>
          <Text>Erlös und Bankgebühr ({eur(r.rueck.gebuehr)}) werden zurückgebucht; die Rechnung ist danach wieder offen{r.rueck.aufRechnung > 0 ? ` und trägt die Rücklastschriftgebühr von ${eur(r.rueck.aufRechnung)}` : ''} – bitte anschließend neu versenden.</Text>
          <Button design="Transparent" icon="decline" onClick={() => upd((x) => ({ ...x, rueck: null, art: 'hand', herkunft: '', positionen: [pos()] }))}>Zuordnung aufheben</Button>
        </div>
      ) : <>
        {gleich.length > 0 && (
          <div className="fi-n__feld" role="radiogroup" aria-label="Welche Rechnung wird bezahlt?">
            <Label>Welche Rechnung wird bezahlt?</Label>
            {gleich.map((x) => (
              <label key={x.rgnr_txt} className={`fi-n__wahl${p0.rgnr === x.rgnr_txt ? ' fi-n__wahl--an' : ''}`}>
                <input type="radio" name={`fi-n-rg-${r.uid}`} checked={p0.rgnr === x.rgnr_txt} onChange={() => updPos(0, { rgnr: x.rgnr_txt, gkonto: rechnungsKonto(p0.gkonto) ? p0.gkonto : '8003' })} />
                <span><b>{x.rgnr_txt}</b> · {x.kunde}</span><span className="fi-n__betrag">{eur(x.offen)}</span>
              </label>
            ))}
            <label className={`fi-n__wahl${!gleich.some((x) => x.rgnr_txt === p0.rgnr) ? ' fi-n__wahl--an' : ''}`}>
              <input type="radio" name={`fi-n-rg-${r.uid}`} checked={!gleich.some((x) => x.rgnr_txt === p0.rgnr)} onChange={() => updPos(0, { rgnr: null })} /><span>Andere Rechnung oder keine</span>
            </label>
          </div>
        )}
        {r.positionen.map((p, i) => (
          <div key={i} className="fi-n__feld">
            <Label>{eine ? 'Gegenkonto' : `Position ${i + 1}`}</Label>
            <PositionFelder nr={i + 1} konten={konten} ohne={im.konto} wert={p} mehrere={!eine} betragFest={i > 0 ? undefined : betragText(b.positionen[0]?.betrag ?? 0)}
                            onChange={(x) => updPos(i, x)} onEntfernen={() => upd((x) => ({ ...x, art: 'hand', positionen: x.positionen.filter((_, j) => j !== i) }))} />
            {i > 0 && p.abzug && <Text className="fi-n__leise">{abzugText(r.betrag, b.positionen, i, betragText)}</Text>}
            {p.oz && <Text className="fi-n__leise">{onlinePositionText(p)}</Text>}
            {!p.oz && (p.rgnr || rechnungsKonto(p.gkonto)) && !(eine && gleich.some((x) => x.rgnr_txt === p.rgnr)) && (
              <AuswahlBox eintraege={eintraege(p.rgnr)} wert={p.rgnr} max={60} placeholder="Hallenrechnung suchen (Nummer oder Name)" style={{ width: '100%' }} onWaehle={(k) => updPos(i, { rgnr: k })} />
            )}
          </div>
        ))}
        <GebuehrHinweis r={r} onOk={(v) => im.upd(r.uid, (x) => ({ ...x, gebuehrOk: v }))} />
        <div className="fi-n__knoepfe">
          <Button design="Transparent" icon="add" onClick={() => upd((x) => ({ ...x, art: 'hand', positionen: [...x.positionen, pos()] }))}>{eine ? 'Betrag aufteilen' : 'Weitere Position'}</Button>
          {r.betrag > 0 && (im.datei?.laeufe.length ?? 0) > 0 && (
            <Select accessibleName="Sollstellung zuordnen" onChange={(e) => {
              const l = im.datei!.laeufe.find((x) => x.laufid === (e.detail.selectedOption as HTMLElement).dataset.key);
              if (l) upd((x) => ({ ...x, laufid: l.laufid, art: 'hand', positionen: [pos(l.konto)], herkunft: 'von Hand: Sollstellung' }));
            }}>
              <Option data-key="" selected>Sollstellung zuordnen …</Option>
              {im.datei!.laeufe.map((l) => <Option key={l.laufid} data-key={l.laufid}>{`${l.text} · ${eur(l.summe)}`}</Option>)}
            </Select>
          )}
        </div>
      </>}
      <div className="fi-n__feld"><Label for={`fi-n-t${r.uid}`} required>Buchungstext</Label>
        <Input id={`fi-n-t${r.uid}`} value={r.text} maxlength={60} style={{ width: '100%' }} onInput={(e) => im.upd(r.uid, (x) => ({ ...x, text: e.target.value }))} /></div>
      <div className="fi-n__feld"><Label for={`fi-n-n${r.uid}`}>Notiz</Label>
        <Input id={`fi-n-n${r.uid}`} value={r.notiz} maxlength={255} placeholder="optional" style={{ width: '100%' }} onInput={(e) => im.upd(r.uid, (x) => ({ ...x, notiz: e.target.value }))} /></div>
      <AblageFlaeche ziel={ziel}>
        <div className="fi-n__knoepfe">
          <Button icon="attachment" onClick={() => im.setBelegFuer(r)}>{r.belege.length ? `${r.belegText ? 'Vorschlag: ' : ''}Beleg ${r.belege.join(', ')}` : init.paperless ? 'Beleg wählen oder hierher ziehen' : 'Beleg'}</Button>
          {r.belegText && <span className="fi-n__leise fi-n__klein">{r.belegText}</span>}
        </div>
      </AblageFlaeche>
      <div className="fi-n__knoepfe">
        {g === 'bereit'
          ? <><ObjectStatus state="Positive" showDefaultIcon>bereit zum Buchen</ObjectStatus><Button onClick={() => onWeiter('spaeter')}>Später klären</Button></>
          : <>
            <Button design="Emphasized" disabled={g === 'fehlt' || gebuehrOffen(r) || (g === 'spaeter' && !r.laufid && !r.rueck && b.positionen.some((p) => !p.gkonto))} onClick={() => onWeiter('bereit')}>Passt, weiter</Button>
            {g === 'spaeter' ? <Button onClick={() => onWeiter('')}>Doch jetzt klären</Button> : <Button onClick={() => onWeiter('spaeter')}>Später klären</Button>}
          </>}
      </div>
    </>
  );
}
