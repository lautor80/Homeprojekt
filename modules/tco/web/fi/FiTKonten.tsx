import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, Icon, Label, Link, MessageStrip, ObjectStatus, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { dat, eur } from '../util';
import { tkontoAbschluss } from './tkontoabschluss';
import { F, type Buchungssatz, type SatzZeile, type TKonto, type TPosten } from './typen';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';

const rand = '2px solid var(--sapContent_ForegroundBorderColor)';
const zeile: React.CSSProperties = { display: 'flex', gap: '0.5rem', alignItems: 'baseline', padding: '0.125rem 0', minWidth: 0 };
const zahl: React.CSSProperties = { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', marginLeft: 'auto' };

function Posten({ p, onBeleg }: { p: TPosten; onBeleg: (internenr: string) => void }) {
  const storno = !!p.storniert || !!p.stornoZu;
  /** Handy: je Konto-Seite nur rund 170 px – Datum kurz (TT.MM.) und Text in eigener Zeile darunter, sonst war nichts davon lesbar */
  const klein = useKlein(BREITE.handy);
  const symbol = <Icon name={p.anhaenge ? 'attachment' : 'alert'} design={p.anhaenge ? 'Positive' : storno ? 'NonInteractive' : 'Critical'}
                       accessibleName={p.anhaenge ? `${p.anhaenge} Beleg(e)` : 'ohne Beleg'} showTooltip style={{ flex: '0 0 auto' }} />;
  const tip = `${p.internenr} · ${p.text}${p.storniert ? ` · storniert durch ${p.storniert}` : ''}${p.stornoZu ? ` · Storno zu ${p.stornoZu}` : ''}`;
  if (klein) {
    return (
      <div style={{ padding: '0.25rem 0', opacity: storno ? 0.6 : 1, minWidth: 0 }} title={tip}>
        <div style={{ ...zeile, padding: 0 }}>
          <Link onClick={() => onBeleg(p.internenr)} style={{ flex: '0 0 auto' }}>{p.belnr || p.internenr}</Link>
          <Text style={{ flex: '0 0 auto' }}>{dat(p.datum).slice(0, 6)}</Text>
          {symbol}
          <Text style={zahl}>{eur(p.betrag)}</Text>
        </div>
        <Label style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.text}</Label>
      </div>
    );
  }
  return (
    <div style={{ ...zeile, opacity: storno ? 0.6 : 1 }} title={tip}>
      <Link onClick={() => onBeleg(p.internenr)} style={{ flex: '0 0 auto' }}>{p.belnr || p.internenr}</Link>
      <Text style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dat(p.datum)} {p.text}</Text>
      {symbol}
      <Text style={zahl}>{eur(p.betrag)}</Text>
    </div>
  );
}

function Zusatz({ text, betrag, fett }: { text: string; betrag: number; fett?: boolean }) {
  return (
    <div style={{ ...zeile, fontWeight: fett ? 'bold' : undefined, borderTop: fett ? '1px solid var(--sapList_BorderColor)' : undefined, marginTop: fett ? '0.25rem' : undefined }}>
      <Label style={{ fontWeight: 'inherit' }}>{text}</Label><Text style={{ ...zahl, fontWeight: 'inherit' }}>{eur(betrag)}</Text>
    </div>
  );
}

/**
 * Ein T-Konto: links Soll, rechts Haben. Die Summen beider Seiten (Vortrag + Buchungen, ohne Saldo) stehen auf
 * gleicher Höhe, darunter der Saldo auf der Seite, die er ausgleicht.
 */
function TKontoBox({ k, onBeleg }: { k: TKonto; onBeleg: (internenr: string) => void }) {
  const a = tkontoAbschluss(k);
  const links: React.CSSProperties = { padding: '0 0.5rem 0 0.25rem', minWidth: 0 };
  const rechts: React.CSSProperties = { padding: '0 0.25rem 0 0.5rem', borderLeft: rand, minWidth: 0 };
  return (
    <section style={{ marginBottom: '1.5rem', breakInside: 'avoid' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem', padding: '0 0.25rem 0.25rem', borderBottom: rand }}>
        <Title level="H6">{k.konto} {k.name}</Title>
        <Label>Saldo {eur(Math.abs(k.saldo))} {k.saldo === 0 ? '' : k.saldo > 0 ? 'S' : 'H'}</Label>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        <div style={{ ...links, paddingTop: '0.25rem' }}>
          <Label>Soll</Label>
          {a.vortragSoll > 0 && <Zusatz text="Vortrag" betrag={a.vortragSoll} />}
          {k.soll.map((p) => <Posten key={`${p.internenr}|${p.posnr}`} p={p} onBeleg={onBeleg} />)}
        </div>
        <div style={{ ...rechts, paddingTop: '0.25rem' }}>
          <Label>Haben</Label>
          {a.vortragHaben > 0 && <Zusatz text="Vortrag" betrag={a.vortragHaben} />}
          {k.haben.map((p) => <Posten key={`${p.internenr}|${p.posnr}`} p={p} onBeleg={onBeleg} />)}
        </div>
        {/* eigene Gitterzeile: beide Summen stehen auf einer Linie, auch wenn eine Seite weniger Posten hat */}
        <div style={links}><Zusatz text="Summe" betrag={a.summeSoll} fett /></div>
        <div style={rechts}><Zusatz text="Summe" betrag={a.summeHaben} fett /></div>
        {a.saldo && <>
          <div style={{ ...links, paddingBottom: '0.25rem' }}>{a.saldo.seite === 'soll' && <Zusatz text="Saldo" betrag={a.saldo.betrag} />}</div>
          <div style={{ ...rechts, paddingBottom: '0.25rem' }}>{a.saldo.seite === 'haben' && <Zusatz text="Saldo" betrag={a.saldo.betrag} />}</div>
        </>}
      </div>
    </section>
  );
}

/** T-Konten-Sicht der FI-Belege zu Zeitraum und Konto (Anzeigeoption der Liste); die einzelne Buchung zeigt der Dialog als Buchungssatz */
export function TKontenSicht({ filter, stand, onBeleg }: {
  filter: { von: string; bis: string; konto: string } | null;
  /** ändert sich nach jeder Aktion in der Liste – lädt die Sicht neu */
  stand?: unknown;
  onBeleg: (internenr: string) => void;
}) {
  const [konten, setKonten] = useState<TKonto[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const schluessel = filter ? JSON.stringify(filter) : '';
  useEffect(() => {
    if (!filter) { setKonten(null); return; }
    let aktuell = true;
    setFehler(null);
    api.get<{ konten: TKonto[] }>(`${F}/tkonten${qs(filter)}`)
      .then((r) => { if (aktuell) setKonten(r.konten); })
      .catch((e) => { if (aktuell) { setKonten(null); setFehler((e as Error).message); } });
    return () => { aktuell = false; };
  }, [schluessel, stand]); // eslint-disable-line react-hooks/exhaustive-deps
  if (fehler) return <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>;
  if (!filter) return null;
  if (!konten) return <BusyIndicator active delay={200} />;
  if (!konten.length) return <Text>Keine Buchungen im Zeitraum</Text>;
  return (
    <div>
      <Label wrappingType="Normal" style={{ display: 'block', marginBottom: '0.75rem' }}>
        Je Konto links Soll, rechts Haben. Die Nummer vorn ist die externe Belegnummer und öffnet die Belege der Buchung;
        die Büroklammer zeigt angehängte Belege, das Warnzeichen eine Buchung ohne Beleg.
      </Label>
      {konten.map((k) => <TKontoBox key={k.konto} k={k} onBeleg={onBeleg} />)}
    </div>
  );
}

/** Eine Seite des Buchungssatzes: je gebuchter Zeile Konto, voller Text (umbrechend) und Betrag */
function SatzSeite({ titel, zeilen, rechts, ohneText }: { titel: string; zeilen: SatzZeile[]; rechts?: boolean; /** dieser Text steht schon darüber und wird nicht wiederholt */ ohneText?: string }) {
  return (
    <div style={{ padding: rechts ? '0 0.25rem 0 0.75rem' : '0 0.75rem 0 0.25rem', borderLeft: rechts ? rand : undefined, minWidth: 0 }}>
      <div style={{ padding: '0.25rem 0', borderBottom: rand }}><Label>{titel}</Label></div>
      {zeilen.map((z, i) => (
        <div key={`${z.konto}|${z.posnr}`} style={{ padding: '0.5rem 0', borderTop: i ? '1px solid var(--sapList_BorderColor)' : undefined }}>
          {/* schmale Seite (Handy, Belegdialog): der Betrag rutscht unter den Kontonamen, statt ihn zu zerdrücken */}
          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '0.5rem', alignItems: 'baseline' }}>
            <Title level="H6" wrappingType="Normal" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{z.konto} {z.name}</Title>
            <Text style={zahl}>{eur(z.betrag)}</Text>
          </div>
          {z.text && z.text !== ohneText && <Label wrappingType="Normal" style={{ display: 'block' }}>{z.text}</Label>}
        </div>
      ))}
      {!zeilen.length && <Label style={{ display: 'block', padding: '0.5rem 0' }}>keine Zeile</Label>}
    </div>
  );
}

/** Das T selbst: links Soll, rechts Haben */
function SatzT({ satz, ohneText }: { satz: Buchungssatz; ohneText?: string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
      <SatzSeite titel="Soll" zeilen={satz.soll} ohneText={ohneText} />
      <SatzSeite titel="Haben" zeilen={satz.haben} rechts ohneText={ohneText} />
    </div>
  );
}

/** Buchungssatz einer Buchung – ein T für den ganzen Beleg: links Soll, rechts Haben, jeder Betrag genau einmal */
function BuchungssatzSicht({ satz, onBeleg }: { satz: Buchungssatz; onBeleg: (internenr: string) => void }) {
  const storno = !!satz.storniert || !!satz.stornoZu;
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
        <Text>{dat(satz.datum)}</Text>
        <Link onClick={() => onBeleg(satz.internenr)}>{satz.belnr ? `ext. ${satz.belnr}` : satz.internenr}</Link>
        <span style={{ display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
          <Icon name={satz.anhaenge ? 'attachment' : 'alert'} design={satz.anhaenge ? 'Positive' : storno ? 'NonInteractive' : 'Critical'} />
          <Label>{satz.anhaenge ? `${satz.anhaenge} Beleg${satz.anhaenge > 1 ? 'e' : ''}` : 'ohne Beleg'}</Label>
        </span>
        {satz.storniert && <ObjectStatus state="Negative">storniert durch {satz.storniert}</ObjectStatus>}
        {satz.stornoZu && <ObjectStatus state="Critical">Storno zu {satz.stornoZu}</ObjectStatus>}
        <span style={{ marginLeft: 'auto' }}>
          {satz.ausgeglichen
            ? <ObjectStatus state="Positive" showDefaultIcon>Soll = Haben · {eur(satz.summeSoll)}</ObjectStatus>
            : <ObjectStatus state="Negative" showDefaultIcon>Soll {eur(satz.summeSoll)} ≠ Haben {eur(satz.summeHaben)}</ObjectStatus>}
        </span>
      </div>
      <SatzT satz={satz} />
    </div>
  );
}

/** Buchungssatz einer Buchung laden (`GET /fi/tkonten?internenr=`) */
function useBuchungssatz(internenr: string | null) {
  const [satz, setSatz] = useState<Buchungssatz | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    setSatz(null);
    setFehler(null);
    if (!internenr) return;
    let aktuell = true;
    api.get<{ satz: Buchungssatz | null }>(`${F}/tkonten${qs({ internenr })}`)
      .then((r) => { if (aktuell) { if (r.satz) setSatz(r.satz); else setFehler('Zur Buchung gibt es keine Zeilen'); } })
      .catch((e) => { if (aktuell) setFehler((e as Error).message); });
    return () => { aktuell = false; };
  }, [internenr]);
  return { satz, fehler };
}

/** T-Konto einer Buchung ohne Kopfzeile, zum Einbetten in den Belegdialog; Datum, Beleg und Text stehen dort schon darüber */
export function TKontoEinbettung({ internenr, buchungstext }: { internenr: string; buchungstext?: string }) {
  const { satz, fehler } = useBuchungssatz(internenr);
  return (
    <section style={{ marginBottom: '1rem' }} data-testid="beleg-tkonto">
      <Title level="H6">T-Konto</Title>
      {fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>
        : satz ? <>
          <SatzT satz={satz} ohneText={buchungstext} />
          {!satz.ausgeglichen && <ObjectStatus state="Negative" showDefaultIcon>Soll {eur(satz.summeSoll)} ≠ Haben {eur(satz.summeHaben)}</ObjectStatus>}
        </> : <BusyIndicator active delay={200} />}
    </section>
  );
}

/** Absprung aus einer Zeile der FI-Belege: Buchungssatz einer einzelnen Buchung mit allen Gegenkontierungen */
export function TKontenDialog({ internenr, onClose, onBeleg }: { internenr: string | null; onClose: () => void; onBeleg: (internenr: string) => void }) {
  const { satz, fehler } = useBuchungssatz(internenr);
  return createPortal(
    <Dialog open={!!internenr} headerText={`T-Konto zur Buchung ${internenr ?? ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>
        : satz ? <BuchungssatzSicht satz={satz} onBeleg={onBeleg} />
          : internenr ? <BusyIndicator active delay={200} /> : null}
    </Dialog>,
    document.body,
  );
}
