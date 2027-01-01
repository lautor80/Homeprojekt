import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button, CheckBox, DatePicker, Dialog, FlexBox, Input, Label, Link, MessageStrip, ObjectStatus, Option, Select, Text, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { ImportSchritte } from '@core/components/ImportDialog';
import { dat, eur } from '../util';
import { ZuordnenDialog } from './FiDialoge';
import { PositionFelder } from './PositionFelder';
import { AblageFlaeche } from '@core/ablage';
import { fiBelegZiel } from './ablage';
import { auszuegeOeffnen, istAuszugDatei } from './auszug';
import { betragParse, betragText, rechnungsKonto } from './typen';
import { abzugText, onlinePositionText } from './positionen';
import { GebuehrHinweis } from './GebuehrHinweis';
import { berechnet, pos, useBankimport, type BankimportProps, type Row } from './bankimport';
import { anderweitigBelegt } from './belegwahl';
import { DIALOG_BREITE } from '@core/geraet';
import { BankZugangDialog } from './BankZugang';
import { ZettelDialog } from './ZettelDialog';

/**
 * modus „bank“: nur die in den Stammdaten als „Konten mit Bankdatei“ hinterlegten Konten, Umsätze aus der CSV-Datei.
 * modus „manuell“: nur „Kasse und Konten ohne Bankdatei“ (z. B. Kasse, Sparkasse) – Buchungen von Hand erfassen.
 * Angeboten werden nur Konten, die im Kontenstamm existieren und im aktuellen Geschäftsjahr verwendet werden.
 */
export function BankimportDialog(props: BankimportProps) {
  const { open, konten, onClose } = props;
  const {
    geldkonten, ungueltig, konto, datei, rows, gebuchtZeigen, setGebuchtZeigen, kontostand, error, busy, belegFuer, setBelegFuer, manuell, dateiLaden, abrufAn, abrufIban, setAbrufIban, abrufVon, setAbrufVon, zugang, setZugang, bank, ladeAbrufKonten, abrufPassend, abrufFrei, abrufZiel, abgerufeneLaden, upd, updPos, neueZeile, ausgewaehlt, sichere, summeNeu, saldoNeu, differenz, sichtbar, buchen, rgOptionen,
    setRows, nurAuszug, ausAuszug, auszugOffen, auszugLaden, kontoWechseln,
  } = useBankimport(props);
  const [zettel, setZettel] = useState(false);

  const zeile = (r: Row) => {
    const b = berechnet(r);
    const fehlt = r.neu && b.positionen.some((p) => !p.gkonto);
    const rand = !r.neu ? 'var(--sapList_BorderColor)' : fehlt ? 'var(--sapCriticalColor)' : r.art === 'historie' ? 'var(--sapInformativeColor)' : 'var(--sapPositiveColor)';
    const box = (
      <div style={{ borderLeft: `4px solid ${rand}`, padding: '0.5rem 0.75rem', marginBottom: '0.5rem', background: 'var(--sapList_Background)', opacity: r.neu ? 1 : 0.6 }}>
        <FlexBox wrap="Wrap" style={{ gap: '0.75rem' }} alignItems="Start">
          <CheckBox checked={r.sel && r.neu} disabled={!r.neu} onChange={(e) => upd(r.uid, (x) => ({ ...x, sel: e.target.checked }))} />
          <div style={{ width: manuell ? '9rem' : '7.5rem' }}>
            {manuell
              ? <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={r.datum} style={{ width: '9rem' }} onChange={(e) => upd(r.uid, (x) => ({ ...x, datum: e.detail.value }))} />
              : <Text>{dat(r.datum)}</Text>}
          </div>
          <div style={{ flex: 1, minWidth: '14rem' }}>
            {!manuell && <><Text style={{ fontWeight: 'bold' }}>{r.name || '–'}</Text><br /><Text style={{ color: 'var(--sapContent_LabelColor)' }}>{r.zweck}</Text><br /></>}
            {r.neu && <Input value={r.text} maxlength={60} placeholder="Buchungstext" style={{ width: '100%', marginTop: '0.25rem' }}
                             onInput={(e) => upd(r.uid, (x) => ({ ...x, text: e.target.value }))} />}
            {r.neu && <Input value={r.notiz} maxlength={255} placeholder="Notiz (optional)" style={{ width: '100%', marginTop: '0.25rem' }}
                             onInput={(e) => upd(r.uid, (x) => ({ ...x, notiz: e.target.value }))} />}
          </div>
          <div style={{ width: '9rem', textAlign: 'right' }}>
            {manuell && !r.summenmodus
              ? <Input value={r.betragEingabe} placeholder="+ Ein / − Aus" style={{ width: '9rem' }} onInput={(e) => {
                  const v = e.target.value;
                  upd(r.uid, (x) => ({ ...x, betragEingabe: v, betrag: betragParse(v) ?? 0 }));
                }} />
              : <ObjectStatus state={b.betrag > 0 ? 'Positive' : b.betrag < 0 ? 'Negative' : 'None'}>{eur(b.betrag)}</ObjectStatus>}
          </div>
          <div style={{ width: '24rem', maxWidth: '100%' }}>
            {r.neu && r.laufid ? (() => {
              const l = datei?.laeufe.find((x) => x.laufid === r.laufid);
              return (
                <div>
                  <ObjectStatus state={l && l.summe === r.betrag ? 'Positive' : 'Critical'} showDefaultIcon>
                    {l ? `${l.text}, ${eur(l.summe)}` : `Sollstellung Lauf ${Number(r.laufid)}`}
                  </ObjectStatus><br />
                  <Label wrappingType="Normal">Wird je Position auf die Erlöskonten aufgeteilt{l && l.summe !== r.betrag ? ' – Summe passt nicht zur Gutschrift (Rücklastschrift?)' : ''}.</Label><br />
                  <Button design="Transparent" icon="decline" onClick={() => upd(r.uid, (x) => ({ ...x, laufid: null, art: 'hand', herkunft: '' }))}>Zuordnung aufheben</Button>
                </div>
              );
            })() : r.neu && r.rueck ? (
              <div>
                <ObjectStatus state="Negative" showDefaultIcon>Rücklastschrift {r.rueck.e2e} · Hallenrechnung {r.rueck.rechnungen.join(', ')}</ObjectStatus><br />
                <Label wrappingType="Normal">
                  Erlös und Bankgebühr ({eur(r.rueck.gebuehr)}) werden zurückgebucht; die Rechnung ist danach wieder offen (Zahlart Überweisung)
                  {r.rueck.aufRechnung > 0 ? ` und trägt die Rücklastschriftgebühr von ${eur(r.rueck.aufRechnung)}` : ''} – bitte anschließend neu versenden.
                </Label><br />
                <Button design="Transparent" icon="decline" onClick={() => upd(r.uid, (x) => ({ ...x, rueck: null, art: 'hand', herkunft: '', positionen: [pos()] }))}>Zuordnung aufheben</Button>
              </div>
            ) : r.neu ? r.positionen.map((p, i) => (
              <div key={i} style={{ marginBottom: '0.35rem' }}>
                <PositionFelder nr={i + 1} konten={konten} ohne={konto} wert={p} mehrere={r.positionen.length > 1}
                                betragFest={i > 0 || r.summenmodus ? undefined : betragText(b.positionen[0]?.betrag ?? 0)}
                                onChange={(x) => updPos(r.uid, i, x)} onEntfernen={() => upd(r.uid, (x) => ({ ...x, positionen: x.positionen.filter((_, j) => j !== i) }))} />
                {i > 0 && p.abzug && (
                  <Label wrappingType="Normal" style={{ marginTop: '0.15rem' }}>
                    {abzugText(r.betrag, b.positionen, i, betragText)}
                  </Label>
                )}
                {/* Hallenrechnung: wählbar an 8003 (Hallenmiete) und 8009 (Sonstige Erlöse); ein gesetzter Bezug bleibt bei jedem Kontowechsel, bis der Anwender ihn hier aufhebt */}
                {p.oz && <Label wrappingType="Normal" style={{ marginTop: '0.15rem' }}>{onlinePositionText(p)}</Label>}
                {!p.oz && (p.rgnr || rechnungsKonto(p.gkonto)) && (
                  <Select style={{ width: '100%', marginTop: '0.15rem' }} onChange={(e) => updPos(r.uid, i, { rgnr: (e.detail.selectedOption as HTMLElement).dataset.key || null })}>
                    <Option data-key="" selected={!p.rgnr}>{p.rgnr ? 'keine Hallenrechnung (Zuordnung aufheben)' : 'Hallenrechnung wählen …'}</Option>
                    {p.rgnr && !rgOptionen.some((o) => o.key === p.rgnr) && <Option data-key={p.rgnr} selected>{p.rgnr}</Option>}
                    {rgOptionen.map((o) => <Option key={o.key} data-key={o.key} selected={o.key === p.rgnr}>{o.text}</Option>)}
                  </Select>
                )}
              </div>
            )) : <Text>{r.statusText}</Text>}
            <GebuehrHinweis r={r} onOk={(v) => upd(r.uid, (x) => ({ ...x, gebuehrOk: v }))} />
            {r.neu && !r.laufid && !r.rueck && !manuell && r.betrag > 0 && (datei?.laeufe.length ?? 0) > 0 && (
              <Select style={{ width: '100%', marginTop: '0.15rem' }} onChange={(e) => {
                const id = (e.detail.selectedOption as HTMLElement).dataset.key;
                const l = datei!.laeufe.find((x) => x.laufid === id);
                if (l) upd(r.uid, (x) => ({ ...x, laufid: l.laufid, art: 'hand', positionen: [pos(l.konto)], herkunft: 'von Hand: Sollstellung' }));
              }}>
                <Option data-key="" selected>Sollstellung zuordnen …</Option>
                {datei!.laeufe.map((l) => <Option key={l.laufid} data-key={l.laufid}>{l.text} · {eur(l.summe)}</Option>)}
              </Select>
            )}
            {r.neu && !r.laufid && !r.rueck && (
              <FlexBox style={{ gap: '0.25rem' }} wrap="Wrap">
                <Button design="Transparent" icon="add" onClick={() => upd(r.uid, (x) => ({ ...x, art: 'hand', positionen: [...x.positionen, pos()] }))}>
                  {r.positionen.length > 1 ? 'Weitere Position' : 'Aufteilen'}
                </Button>
                {manuell && r.positionen.length > 1 && (
                  <Button design="Transparent" icon={r.summenmodus ? 'sum' : 'edit'} onClick={() => upd(r.uid, (x) => ({
                    ...x, summenmodus: !x.summenmodus,
                    positionen: x.summenmodus ? x.positionen : x.positionen.map((p, j) => (j === 0 ? { ...p, eingabe: betragText(berechnet(x).positionen[0]?.betrag ?? 0) } : p)),
                  }))}>{r.summenmodus ? 'Summenmodus aus' : 'Betrag aus Positionen'}</Button>
                )}
                {manuell && <Button design="Transparent" icon="copy" onClick={() => neueZeile(r)}>Kopieren</Button>}
                {manuell && <Button design="Transparent" icon="delete" onClick={() => setRows((l) => l.filter((x) => x.uid !== r.uid))}>Entfernen</Button>}
              </FlexBox>
            )}
          </div>
          <div style={{ width: '13rem' }}>
            {r.neu && (
              <Button design={r.belegText && r.belege.length ? 'Attention' : 'Default'} icon="attachment" onClick={() => setBelegFuer(r)}>
                {r.belege.length ? (r.belegText ? `Vorschlag ${r.belege.join(', ')}` : `Beleg ${r.belege.join(', ')}`) : 'Beleg'}
              </Button>
            )}
            <br />
            <Label wrappingType="Normal">{r.neu ? [r.statusText !== 'neu' ? r.statusText : '', r.sicherText, r.herkunft, r.zahlerText, r.belegText].filter(Boolean).join(' · ') || 'neu' : ''}</Label>
          </div>
        </FlexBox>
      </div>
    );
    // Beleg direkt auf den Umsatz ziehen: Ablage in Paperless, beim Buchen zugeordnet
    return r.neu
      ? <AblageFlaeche key={r.uid} ziel={fiBelegZiel([], `Umsatz ${dat(r.datum)} ${r.text || r.name}`.trim(),
          (ids) => ids.length && upd(r.uid, (x) => ({ ...x, belege: [...new Set([...x.belege, ...ids])], belegText: '' })))}>{box}</AblageFlaeche>
      : <div key={r.uid}>{box}</div>;
  };

  return createPortal(<>
    <Dialog open={open} resizable onClose={onClose} style={{ width: DIALOG_BREITE.XXL, height: '94vh' }}
            headerText={manuell ? 'Manuelle Buchung – Kasse und Konten ohne Bankdatei' : 'Importieren: Bankumsätze kontieren (Bankimport)'}
            footer={<FussLeiste startContent={<Text>{ausgewaehlt.length} Umsatz/Umsätze ausgewählt · {eur(summeNeu)}</Text>} endContent={<>
              {sichere.length > 0 && sichere.length < ausgewaehlt.length && (
                <Button disabled={busy} tooltip="Nur eindeutige Zahlungseingänge zu offenen Rechnungen buchen, der Rest bleibt hier stehen" onClick={() => buchen(sichere)}>
                  Nur sichere Treffer buchen ({sichere.length})
                </Button>
              )}
              <Button design="Emphasized" disabled={!ausgewaehlt.length} loading={busy} onClick={() => buchen(ausgewaehlt)}>
                {manuell ? 'Erfasste Buchungen buchen' : 'Ausgewählte Umsätze buchen'}
              </Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {!manuell && <ImportSchritte schritt={!datei ? 1 : ausgewaehlt.length ? 3 : 2} />}
      <FlexBox style={{ gap: '1rem', marginBottom: '0.75rem' }} alignItems="End" wrap="Wrap">
        <div>
          <Label>Konto (FI)</Label><br />
          <Select style={{ width: '18rem' }} disabled={!geldkonten.length} onChange={(e) => kontoWechseln((e.detail.selectedOption as HTMLElement).dataset.key!)}>
            {geldkonten.map((k) => (
              <Option key={k} data-key={k} selected={k === konto}>{k} – {konten.find((x) => x.konto === k)?.name ?? ''}</Option>
            ))}
          </Select>
        </div>
        {manuell && konto && <Button icon="add" onClick={() => neueZeile()}>Weitere Buchung</Button>}
        {manuell && konto && <Button icon="ai" tooltip="Clubhausabrechnung: Zettel und Bons lesen, prüfen und buchen" onClick={() => setZettel(true)}>Aus Zetteln übernehmen</Button>}
        {!manuell && konto && <Button icon="monitor-payments" tooltip="Kontoauszüge als PDF ablegen und den Buchungen zuordnen" onClick={() => auszuegeOeffnen(null)}>Kontoauszüge</Button>}
        {datei && <CheckBox text="Bereits gebuchte Umsätze einblenden" checked={gebuchtZeigen} onChange={(e) => setGebuchtZeigen(e.target.checked)} />}
      </FlexBox>

      {!manuell && konto && !nurAuszug && !ausAuszug && auszugOffen > 0 && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{auszugOffen === 1 ? '1 Zeile aus einem Kontoauszug ist' : `${auszugOffen} Zeilen aus Kontoauszügen sind`} noch nicht gebucht. <Link onClick={() => void auszugLaden()}>Anzeigen</Link></MessageStrip>
      )}
      {nurAuszug && !datei && !busy && <Text>Konto {konto} wird aus Kontoauszügen gebucht. Lege den Auszug unter „Kontoauszüge“ ab, seine offenen Zeilen erscheinen dann hier mit Buchungsvorschlag.</Text>}
      {!manuell && konto && !nurAuszug && (
        <div style={{ marginBottom: '0.75rem' }}>
          <AblageFlaeche ziel={{ titel: `Bankdatei Konto ${konto}`, annehmen: (fs) => { if (fs.some(istAuszugDatei)) auszuegeOeffnen(fs.filter(istAuszugDatei)); else dateiLaden(fs[0]); } }} accept=".csv,.txt,.xml,.zip,.sta,.mt940,.940,.pdf,image/*,text/csv,text/plain,text/xml,application/xml,application/zip,application/pdf"
                         groesse={datei ? 'Dot' : 'Spot'} titel="Bankdatei (CSV, camt oder MT940) hier ablegen"
                         text="Umsatzexport der Bank hierher ziehen oder klicken zum Auswählen (CSV, camt.052/.053 als XML oder ZIP, MT940) – danach werden die Umsätze abgeglichen und Belege vorgeschlagen. Kontoauszüge als PDF oder Foto werden abgelegt und den Buchungen zugeordnet." />
          {abrufAn && (
            <FlexBox wrap="Wrap" alignItems="End" style={{ gap: '0.75rem', marginTop: '0.5rem' }}>
              {!abrufPassend && abrufFrei.length > 1 && (
                <div><Label>Bankkonto</Label><br />
                  <Select style={{ width: '16rem' }} onChange={(e) => setAbrufIban((e.detail.selectedOption as HTMLElement).dataset.i ?? '')}>
                    <Option data-i="" selected={!abrufIban}>– Bankkonto wählen –</Option>
                    {abrufFrei.map((k) => <Option key={k.iban} data-i={k.ibanRoh ?? k.iban} selected={abrufIban === (k.ibanRoh ?? k.iban)}>{k.iban}</Option>)}
                  </Select>
                </div>
              )}
              {abrufZiel && <div><Label>Umsätze ab</Label><br />
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={abrufVon} style={{ width: '9rem' }} onChange={(e) => setAbrufVon(e.detail.value)} /></div>}
              {abrufZiel && <Button icon="download" disabled={busy} onClick={() => abgerufeneLaden(true)}>Von der Bank abrufen</Button>}
              {abrufZiel && <Button design="Transparent" disabled={busy} tooltip="Schon abgerufene Umsätze (z. B. vom nächtlichen Abruf) laden, ohne die Bank zu fragen" onClick={() => abgerufeneLaden(false)}>Abgerufene laden</Button>}
              <Button design="Transparent" icon="action-settings" onClick={() => setZugang(true)}>Bankzugang</Button>
              {!abrufZiel && <Label wrappingType="Normal">Für Konto {konto} ist noch kein Bankkonto per FinTS abrufbar – unter „Bankzugang“ einrichten.</Label>}
            </FlexBox>
          )}
        </div>
      )}
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {datei?.automatik?.text && <MessageStrip design={datei.automatik.gebucht ? 'Positive' : 'Information'} hideCloseButton style={{ marginBottom: '0.5rem' }}>{datei.automatik.text}. Übersicht: FI-Belege → Automatik.</MessageStrip>}
      {(datei?.automatik?.warnungen ?? []).map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      {(datei?.hinweise ?? []).map((h) => <MessageStrip key={h} design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      {!geldkonten.length && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {manuell
            ? 'Es ist kein Konto für manuelle Buchungen hinterlegt. Bitte unter Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank bei „Kasse und Konten ohne Bankdatei“ eintragen (z. B. Kasse, Sparkasse).'
            : 'Es ist kein Konto mit Bankdatei hinterlegt. Bitte unter Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank bei „Konten mit Bankdatei“ eintragen.'}
        </MessageStrip>
      )}
      {ungueltig.length > 0 && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          In den Stammdaten hinterlegt, aber im Kontenstamm nicht vorhanden oder {new Date().getFullYear()} nicht in Verwendung: {ungueltig.join(', ')}
        </MessageStrip>
      )}
      {manuell && konto && <MessageStrip hideCloseButton style={{ marginBottom: '0.5rem' }}>Buchungen ohne Bankdatei erfassen: + Einzahlung / − Auszahlung, Gegenkonto wählen. Für eine Umbuchung (z. B. Kasse → Bank) das andere Geldkonto als Gegenkonto wählen.</MessageStrip>}

      {datei && (
        <FlexBox style={{ gap: '2rem', marginBottom: '0.75rem' }} wrap="Wrap">
          <div><Label>Datei</Label><br /><Text>{datei.info || '–'}</Text></div>
          <div><Label>Umsätze</Label><br /><Text>{dat(datei.von)} bis {dat(datei.bis)} · {datei.umsaetze.length} in der Datei · {datei.umsaetze.filter((u) => u.status === 'neu').length} neu · {datei.umsaetze.filter((u) => u.status !== 'neu').length} bereits gebucht</Text></div>
          <div><Label>Endsaldo Bank per {dat(datei.bis)}</Label><br /><Title level="H5">{datei.endsaldo === null ? '–' : eur(datei.endsaldo)}</Title></div>
          <div><Label>Saldo lt. FI inkl. ausgewählter Umsätze</Label><br /><Title level="H5">{eur(saldoNeu)}</Title></div>
          {differenz !== null && <div><Label>Differenz zur Bank</Label><br />
            <ObjectStatus state={differenz === 0 ? 'Positive' : 'Critical'} showDefaultIcon>{eur(differenz)}</ObjectStatus></div>}
        </FlexBox>
      )}
      {manuell && kontostand && (
        <FlexBox style={{ gap: '2rem', marginBottom: '0.75rem' }}>
          <div><Label>Kontostand aktuell{kontostand.letzteBuchung ? ` (letzte Buchung ${dat(kontostand.letzteBuchung)})` : ''}</Label><br /><Title level="H5">{eur(kontostand.betrag)}</Title></div>
          <div><Label>Kontostand neu inkl. erfasster Buchungen</Label><br /><Title level="H5">{eur(saldoNeu)}</Title></div>
        </FlexBox>
      )}

      {!datei && !manuell && !busy && <Text>Noch keine Bankdatei geladen</Text>}
      {manuell && !rows.length && <Text>Keine Buchung erfasst</Text>}
      {sichtbar.map(zeile)}
    </Dialog>
    {bank.dialog}
    {abrufAn && <BankZugangDialog open={zugang} onClose={() => { setZugang(false); void ladeAbrufKonten(); }} />}
    {/* nur solange der Dialog offen ist: ein gelesener Zettel bleibt beim Schließen des Zettel-Dialogs stehen */}
    {open && manuell && konto && <ZettelDialog key={konto} open={zettel} konto={konto} konten={konten} onClose={() => setZettel(false)} onGebucht={(text, warnungen) => { props.onDone(text, warnungen); onClose(); }} />}
    <ZuordnenDialog open={!!belegFuer} ziele={[]} vorauswahl={belegFuer?.belege ?? []}
                    belegt={anderweitigBelegt(rows, belegFuer?.uid)}
                    titel={belegFuer ? `Beleg zum Umsatz wählen – ${dat(belegFuer.datum)} ${belegFuer.text} ${eur(belegFuer.betrag)}` : ''}
                    onClose={() => setBelegFuer(null)}
                    onPick={(ids) => belegFuer && upd(belegFuer.uid, (x) => ({ ...x, belege: ids, belegText: '' }))} />
  </>, document.body);
}
