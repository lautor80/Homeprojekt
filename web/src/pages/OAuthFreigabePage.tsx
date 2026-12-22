import { useEffect, useMemo, useState } from 'react';
import { Button, CheckBox, FlexBox, MessageStrip, Panel, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '../components/DialogFuss';
import { api } from '../api';
import { SeitenRahmen } from '../shell/SeitenRahmen';

/**
 * Freigabeseite für den Claude-Zugriff über OAuth (server/src/oauth.ts): Claude möchte auf das Portal zugreifen; der angemeldete
 * Benutzer hakt je Funktion Anzeigen / Anlegen / Ändern / Löschen an. Standard: nur Anzeigen. Der Zugriff kann nie mehr als der
 * Benutzer selbst. Danach geht es zurück zu Claude. Konzept: docs/portal/konzept-sicherheit-und-claude-zugriff.md, Abschnitt 2.
 */
type Art = 'anzeigen' | 'anlegen' | 'aendern' | 'loeschen';
const ARTEN: { art: Art; text: string }[] = [
  { art: 'anzeigen', text: 'Anzeigen' }, { art: 'anlegen', text: 'Anlegen' }, { art: 'aendern', text: 'Ändern' }, { art: 'loeschen', text: 'Löschen' },
];
interface Funktion { modul: string; modulName: string; bereich: string; app: string; objekte: string[]; arten: Art[] }
interface Anfrage { client: string; ruecksprung: string; funktionen: Funktion[]; vorher: Record<string, Art[]> | null }

const schluessel = (f: Funktion) => `${f.modul}|${f.bereich}|${f.app}`;

export function OAuthFreigabePage() {
  const id = new URLSearchParams(window.location.search).get('anfrage') ?? '';
  const [a, setA] = useState<Anfrage | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [wahl, setWahl] = useState<Record<string, Set<Art>>>({});
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    api.get<Anfrage>(`/api/oauth/anfrage/${encodeURIComponent(id)}`).then((r) => {
      setA(r);
      // Vorbelegung: was beim letzten Mal freigegeben war, sonst nichts
      const w: Record<string, Set<Art>> = {};
      for (const f of r.funktionen) {
        const v = new Set<Art>();
        for (const o of f.objekte) for (const x of r.vorher?.[o] ?? []) v.add(x);
        if (v.size) w[schluessel(f)] = v;
      }
      setWahl(w);
    }).catch((e) => setFehler((e as Error).message));
  }, [id]);

  const gruppen = useMemo(() => {
    const m = new Map<string, Funktion[]>();
    for (const f of a?.funktionen ?? []) m.set(`${f.modulName} · ${f.bereich}`, [...(m.get(`${f.modulName} · ${f.bereich}`) ?? []), f]);
    return [...m];
  }, [a]);

  function umschalten(f: Funktion, art: Art, an: boolean) {
    const k = schluessel(f);
    const neu = new Set(wahl[k] ?? []);
    if (an) { neu.add(art); neu.add('anzeigen'); } else if (art === 'anzeigen') neu.clear(); else neu.delete(art);
    setWahl({ ...wahl, [k]: neu });
  }
  function alleAnzeigen() {
    const w = { ...wahl };
    for (const f of a?.funktionen ?? []) w[schluessel(f)] = new Set([...(w[schluessel(f)] ?? []), 'anzeigen' as Art]);
    setWahl(w);
  }

  async function senden(erlauben: boolean) {
    setLaeuft(true);
    try {
      const rechte: Record<string, Art[]> = {};
      for (const f of a?.funktionen ?? []) {
        const v = [...(wahl[schluessel(f)] ?? [])];
        if (v.length) for (const o of f.objekte) rechte[o] = v;
      }
      const r = await api.post<{ ruecksprung: string }>(`/api/oauth/anfrage/${encodeURIComponent(id)}`, { erlauben, rechte });
      window.location.assign(r.ruecksprung);
    } catch (e) {
      setFehler((e as Error).message);
      setLaeuft(false);
    }
  }

  const anzahl = Object.values(wahl).filter((v) => v.size).length;
  return (
    <SeitenRahmen>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '1rem' }}>
        <Title level="H2">Claude-Zugriff freigeben</Title>
        {fehler && <MessageStrip design="Negative" hideCloseButton style={{ margin: '0.75rem 0' }}>{fehler}</MessageStrip>}
        {a && (
          <>
            <Text style={{ display: 'block', margin: '0.5rem 0 1rem' }}>
              <b>{a.client}</b> möchte in deinem Namen auf das Portal zugreifen (Rücksprung zu {a.ruecksprung}). Hake an, was erlaubt ist.
              Der Zugriff kann nie mehr als du selbst. Jede Änderung steht in den Änderungsbelegen als „über Claude“. Zahlungen gibt immer ein
              Mensch frei. Du kannst den Zugriff jederzeit unter Administration → Schnittstellen → Claude-Zugriff entziehen.
            </Text>
            <FlexBox style={{ gap: '0.5rem', marginBottom: '0.5rem' }}>
              <Button design="Transparent" onClick={alleAnzeigen}>Überall „Anzeigen“</Button>
              <Button design="Transparent" onClick={() => setWahl({})}>Nichts</Button>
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
                            <CheckBox text={text} checked={wahl[schluessel(f)]?.has(art) ?? false}
                                      onChange={(e) => umschalten(f, art, (e.target as unknown as { checked: boolean }).checked)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            ))}
            {!a.funktionen.length && <MessageStrip design="Critical" hideCloseButton>Du hast in keinem Modul Rechte, die du freigeben könntest.</MessageStrip>}
            <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
              <Button design="Emphasized" disabled={laeuft || !anzahl} onClick={() => senden(true)}>{`Erlauben (${anzahl} Funktion${anzahl === 1 ? '' : 'en'})`}</Button>
              <Button design="Transparent" disabled={laeuft} onClick={() => senden(false)}>Ablehnen</Button>
            </>} />
          </>
        )}
      </div>
    </SeitenRahmen>
  );
}
