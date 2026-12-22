import { useMemo } from 'react';
import { Button, CheckBox, FlexBox, Panel, Text } from '@ui5/webcomponents-react';

/**
 * Auswahl der Rechte eines Claude-Zugriffs (OAuth, server/src/oauth.ts): je App Anzeigen / Anlegen / Ändern / Löschen anhaken.
 * Gemeinsam für die Freigabeseite (OAuthFreigabePage) und „Rechte ändern“ bei einem erteilten Zugriff (McpProtokollPage).
 * Anlegen, Ändern oder Löschen haken Anzeigen mit an; Anzeigen abhaken leert die Zeile. Arten, die der Server für eine Funktion
 * nicht anbietet (beim Einschränken eines fremden Zugriffs), sind gesperrt.
 */
export type Art = 'anzeigen' | 'anlegen' | 'aendern' | 'loeschen';
export const ARTEN: { art: Art; text: string }[] = [
  { art: 'anzeigen', text: 'Anzeigen' }, { art: 'anlegen', text: 'Anlegen' }, { art: 'aendern', text: 'Ändern' }, { art: 'loeschen', text: 'Löschen' },
];
export interface Funktion { modul: string; modulName: string; bereich: string; app: string; objekte: string[]; arten: Art[] }
export type Rechte = Record<string, Art[]>;
export type Wahl = Record<string, Set<Art>>;

const schluessel = (f: Funktion) => `${f.modul}|${f.bereich}|${f.app}`;

/** gespeicherte Rechte (je Objekt) → Haken je App */
export function wahlAus(funktionen: Funktion[], rechte: Rechte | null | undefined): Wahl {
  const w: Wahl = {};
  for (const f of funktionen) {
    const v = new Set<Art>();
    for (const o of f.objekte) for (const x of rechte?.[o] ?? []) if (f.arten.includes(x)) v.add(x);
    if (v.size) w[schluessel(f)] = v;
  }
  return w;
}

/** Haken je App → Rechte je Objekt (zum Senden) */
export function rechteAus(funktionen: Funktion[], wahl: Wahl): Rechte {
  const rechte: Rechte = {};
  for (const f of funktionen) {
    const v = [...(wahl[schluessel(f)] ?? [])];
    if (v.length) for (const o of f.objekte) rechte[o] = v;
  }
  return rechte;
}

export const anzahlFunktionen = (wahl: Wahl) => Object.values(wahl).filter((v) => v.size).length;

/**
 * zuerst: die bisher freigegebenen Rechte – deren Bereiche stehen oben, damit man bei langen Listen (Administrator) gleich sieht,
 * was Claude heute darf. Die Reihenfolge bleibt beim Anhaken stehen.
 */
export function ClaudeRechteAuswahl({ funktionen, wahl, onChange, zuerst }: {
  funktionen: Funktion[]; wahl: Wahl; onChange: (w: Wahl) => void; zuerst?: Rechte | null;
}) {
  const gruppen = useMemo(() => {
    const m = new Map<string, Funktion[]>();
    for (const f of funktionen) m.set(`${f.modulName} · ${f.bereich}`, [...(m.get(`${f.modulName} · ${f.bereich}`) ?? []), f]);
    const frei = (fs: Funktion[]) => fs.some((f) => f.objekte.some((o) => zuerst?.[o]?.length));
    return [...m].sort((a, b) => Number(frei(b[1])) - Number(frei(a[1])));
  }, [funktionen, zuerst]);

  function umschalten(f: Funktion, art: Art, an: boolean) {
    const k = schluessel(f);
    const neu = new Set(wahl[k] ?? []);
    if (an) { neu.add(art); neu.add('anzeigen'); } else if (art === 'anzeigen') neu.clear(); else neu.delete(art);
    onChange({ ...wahl, [k]: neu });
  }
  function alleAnzeigen() {
    const w = { ...wahl };
    for (const f of funktionen) w[schluessel(f)] = new Set([...(w[schluessel(f)] ?? []), 'anzeigen' as Art]);
    onChange(w);
  }

  return (
    <>
      <FlexBox style={{ gap: '0.5rem', marginBottom: '0.5rem' }}>
        <Button design="Transparent" onClick={alleAnzeigen}>Überall „Anzeigen“</Button>
        <Button design="Transparent" onClick={() => onChange({})}>Nichts</Button>
      </FlexBox>
      {gruppen.map(([titel, fs]) => (
        <Panel key={titel} headerText={titel} collapsed={false} style={{ marginBottom: '0.5rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {fs.map((f) => (
                <tr key={schluessel(f)} style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                  <td style={{ padding: '0.25rem 0', minWidth: 180 }}><Text>{f.app}</Text></td>
                  {ARTEN.map(({ art, text }) => (
                    <td key={art}>
                      <CheckBox text={text} checked={wahl[schluessel(f)]?.has(art) ?? false} disabled={!f.arten.includes(art)}
                                accessibleName={`${f.app}: ${text}`}
                                onChange={(e) => umschalten(f, art, (e.target as unknown as { checked: boolean }).checked)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ))}
    </>
  );
}
