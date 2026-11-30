import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, Icon, Label, Link, MessageStrip, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { dat, eur } from '../util';
import { F, type TKonto, type TPosten } from './typen';

const rand = '2px solid var(--sapContent_ForegroundBorderColor)';
const zeile: React.CSSProperties = { display: 'flex', gap: '0.5rem', alignItems: 'baseline', padding: '0.125rem 0', minWidth: 0 };
const zahl: React.CSSProperties = { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', marginLeft: 'auto' };

function Posten({ p, onBeleg }: { p: TPosten; onBeleg: (internenr: string) => void }) {
  const storno = !!p.storniert || !!p.stornoZu;
  return (
    <div style={{ ...zeile, opacity: storno ? 0.6 : 1 }} title={`${p.internenr} · ${p.text}${p.storniert ? ` · storniert durch ${p.storniert}` : ''}${p.stornoZu ? ` · Storno zu ${p.stornoZu}` : ''}`}>
      <Link onClick={() => onBeleg(p.internenr)} style={{ flex: '0 0 auto' }}>{p.belnr || p.internenr}</Link>
      <Text style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dat(p.datum)} {p.text}</Text>
      <Icon name={p.anhaenge ? 'attachment' : 'alert'} design={p.anhaenge ? 'Positive' : storno ? 'NonInteractive' : 'Critical'}
            accessibleName={p.anhaenge ? `${p.anhaenge} Beleg(e)` : 'ohne Beleg'} showTooltip style={{ flex: '0 0 auto' }} />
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

/** Ein T-Konto: links Soll, rechts Haben; der Saldo gleicht die kleinere Seite aus, darunter die gleiche Summe */
function TKontoBox({ k, onBeleg }: { k: TKonto; onBeleg: (internenr: string) => void }) {
  const vs = Math.max(k.vortrag ?? 0, 0);
  const vh = Math.max(-(k.vortrag ?? 0), 0);
  const summe = Math.max(k.summeSoll + vs, k.summeHaben + vh);
  return (
    <section style={{ marginBottom: '1.5rem', breakInside: 'avoid' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem', padding: '0 0.25rem 0.25rem', borderBottom: rand }}>
        <Title level="H6">{k.konto} {k.name}</Title>
        <Label>Saldo {eur(Math.abs(k.saldo))} {k.saldo === 0 ? '' : k.saldo > 0 ? 'S' : 'H'}</Label>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        <div style={{ padding: '0.25rem 0.5rem 0.25rem 0.25rem' }}>
          <Label>Soll</Label>
          {k.vortrag !== null && vs > 0 && <Zusatz text="Vortrag" betrag={vs} />}
          {k.soll.map((p) => <Posten key={`${p.internenr}|${p.posnr}`} p={p} onBeleg={onBeleg} />)}
          {k.saldo < 0 && <Zusatz text="Saldo" betrag={-k.saldo} />}
          <Zusatz text="Summe" betrag={summe} fett />
        </div>
        <div style={{ padding: '0.25rem 0.25rem 0.25rem 0.5rem', borderLeft: rand }}>
          <Label>Haben</Label>
          {k.vortrag !== null && vh > 0 && <Zusatz text="Vortrag" betrag={vh} />}
          {k.haben.map((p) => <Posten key={`${p.internenr}|${p.posnr}`} p={p} onBeleg={onBeleg} />)}
          {k.saldo > 0 && <Zusatz text="Saldo" betrag={k.saldo} />}
          <Zusatz text="Summe" betrag={summe} fett />
        </div>
      </div>
    </section>
  );
}

/** T-Konten-Sicht der FI-Belege: zu Zeitraum und Konto (Anzeigeoption der Liste) oder zu einer Buchung (Absprung aus der Zeile) */
export function TKontenSicht({ filter, stand, onBeleg }: {
  filter: { von: string; bis: string; konto: string } | { internenr: string } | null;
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

/** Absprung aus einer Zeile der FI-Belege: T-Konten einer einzelnen Buchung mit allen Gegenkontierungen */
export function TKontenDialog({ internenr, onClose, onBeleg }: { internenr: string | null; onClose: () => void; onBeleg: (internenr: string) => void }) {
  return createPortal(
    <Dialog open={!!internenr} headerText={`T-Konten zur Buchung ${internenr ?? ''}`} onClose={onClose} style={{ width: 'min(56rem, 95vw)' }}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <TKontenSicht filter={internenr ? { internenr } : null} onBeleg={onBeleg} />
    </Dialog>,
    document.body,
  );
}
