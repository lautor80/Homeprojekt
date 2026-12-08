import { useEffect, useMemo, useState } from 'react';
import { nachgeladen } from '../nachladen';
import { BusyIndicator, Button, Dialog, Icon, Input, Link, MessageStrip, ObjectStatus, Panel, SegmentedButton, SegmentedButtonItem, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '../components/DialogFuss';
import { datumKurz, datumLang, versionenFiltern, type VersionenDaten } from '../versionen';
import { DIALOG_BREITE } from '../geraet';

/** Versionen (Benutzermenü → „Version 0.n“): aktive Version, je Version neue Apps und Änderungen nach Modul (Logik in ../versionen.ts) */
export function VersionenDialog({ aktiv, titel, onClose, onApp }: {
  aktiv: string; titel: string; onClose: () => void; onApp: (path: string) => void;
}) {
  const [daten, setDaten] = useState<VersionenDaten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [nurNeu, setNurNeu] = useState(false);
  useEffect(() => {
    // nach einem Update kennt eine noch geöffnete Oberfläche den Dateinamen der alten Fassung: einmal neu laden (nachladen.ts)
    nachgeladen(() => import('../versionen.json')).then((m) => setDaten(m.default as unknown as VersionenDaten)).catch((e) => setFehler((e as Error).message));
  }, []);
  const liste = useMemo(() => (daten ? versionenFiltern(daten.versionen, suche, nurNeu) : []), [daten, suche, nurNeu]);
  const prLink = (nr: number | null) => (nr && daten
    ? <Link href={`https://github.com/${daten.repo}/pull/${nr}`} target="_blank" style={{ marginRight: '0.35rem' }}>#{nr}</Link> : null);

  return (
    <Dialog open headerText="Versionen" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <div className="portal-versionen">
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          {titel}. Eine Version je Kalenderwoche seit dem Start am {daten ? datumLang(daten.start) : '07.11.2026'}.
        </MessageStrip>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.75rem' }}>
          <Input placeholder="Suchen (Titel, App, Modul, #PR)" value={suche} onInput={(e) => setSuche(e.target.value)} style={{ flex: '1 1 16rem' }} showClearIcon />
          <SegmentedButton onSelectionChange={(e) => setNurNeu((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.wert === 'neu')}>
            <SegmentedButtonItem data-wert="alle" selected={!nurNeu}>Alle Änderungen</SegmentedButtonItem>
            <SegmentedButtonItem data-wert="neu" selected={nurNeu}>Ohne Fehlerbehebungen</SegmentedButtonItem>
          </SegmentedButton>
        </div>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!daten && !fehler && <BusyIndicator active delay={0} style={{ width: '100%', padding: '2rem 0' }} />}
        {daten && !liste.length && <Text>Keine Änderung passt zur Suche.</Text>}
        {liste.map((v) => (
          <Panel key={v.v} collapsed={v.v !== aktiv && !suche} style={{ marginBottom: '0.5rem' }}
                 header={
                   <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                     <Title level="H5">Version {v.v}</Title>
                     {v.v === aktiv && <ObjectStatus state="Positive" inverted>aktiv</ObjectStatus>}
                     <Text>{datumKurz(v.von)}–{datumLang(v.bis)} · KW {v.kw} · {v.anzahl} Änderungen{v.fehlerbehebungen ? `, ${v.fehlerbehebungen} Fehlerbehebungen` : ''}{v.neueApps.length ? ` · ${v.neueApps.length} neue Apps` : ''}</Text>
                   </div>
                 }>
            {v.neueApps.length > 0 && (
              <section style={{ marginBottom: '0.75rem' }}>
                <Title level="H6" style={{ marginBottom: '0.25rem' }}>Neue Apps</Title>
                <ul className="portal-versionen__liste">
                  {v.neueApps.map((a) => (
                    <li key={a.path}>
                      <Icon name="add-product" style={{ width: '0.9rem', marginRight: '0.35rem', verticalAlign: 'middle' }} />
                      <Link onClick={(e) => { e.preventDefault(); onApp(a.path); }}>{a.text}</Link>
                      <Text style={{ color: 'var(--sapContent_LabelColor)', marginLeft: '0.35rem' }}>{a.modul}</Text>
                      {a.nr ? <span style={{ marginLeft: '0.35rem' }}>{prLink(a.nr)}</span> : null}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {daten!.module.map((m) => {
              const im = v.eintraege.filter((e) => e.modul === m);
              if (!im.length) return null;
              return (
                <section key={m} style={{ marginBottom: '0.75rem' }}>
                  <Title level="H6" style={{ marginBottom: '0.25rem' }}>{m} ({im.length})</Title>
                  <ul className="portal-versionen__liste">
                    {im.map((e, i) => (
                      <li key={`${e.nr ?? 'x'}-${i}`}>
                        <Text style={{ color: 'var(--sapContent_LabelColor)', marginRight: '0.35rem' }}>{datumKurz(e.datum)}</Text>
                        {prLink(e.nr)}
                        <Text>{e.titel}</Text>
                        {e.art === 'Fehlerbehebung' && <ObjectStatus state="Critical" style={{ marginLeft: '0.35rem' }}>Fehlerbehebung</ObjectStatus>}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </Panel>
        ))}
      </div>
    </Dialog>
  );
}
