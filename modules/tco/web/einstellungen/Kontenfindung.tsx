import { Fragment, useEffect, useState } from 'react';
import { BusyIndicator, Link, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { einstellungLink } from '@core/einstellungen';
import { TCO } from '../util';
import { KontoBox } from '../fi/FiDialoge';
import type { Konto } from '../fi/typen';

/**
 * Kapitel „Kontenfindung“: welcher Vorgang welches FI-Konto bebucht – und hier gepflegt (20.12.2026, vorher nur Übersicht, #232 E4).
 * Jede Zeile schreibt in die Einstellung, in der ihr Konto steht (Server: fi/kontenfindung.ts), ohne Kopie. Listen (Bankkonten)
 * und Konten am Produkt bleiben an ihrer Stelle – die Spalte „Pflege“ führt dorthin. Man sieht die Zeilen, die man lesen darf,
 * und ändert die, die man im Fachkapitel ändern dürfte.
 */
interface Zeile {
  id: string; gruppe: string; vorgang: string; konto: string; hinweis: string | null; wo: string; ziel: string; pflicht: boolean; aenderbar: boolean;
}
interface Antwort { zeilen: Zeile[]; konten: Konto[]; text?: string }

const ZIEL: Record<string, string> = {
  finanzen: einstellungLink('tco', 'finanzen'),
  beitrag: einstellungLink('tco', 'beitragseinzug'),
  clubhaus: einstellungLink('tco', 'clubhaus'),
  verzehr: einstellungLink('tco', 'verzehr'),
  schluessel: einstellungLink('tco', 'hallenschluessel'),
  online: einstellungLink('tco', 'onlinezahlung'),
  lastschrift: '/tco/hallen-lastschrift',
  gutscheine: '/tco/gutscheine',
  produkte: '/tco/produkte?sicht=alle',
};

const zelle = { padding: '0.4rem 0.75rem', textAlign: 'left' as const, verticalAlign: 'top' as const };

export function Kontenfindung() {
  const [d, setD] = useState<Antwort | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api.get<Antwort>(`${TCO}/fi/kontenfindung`).then(setD).catch((e) => setFehler((e as Error).message));
  }, []);

  async function sichern(z: Zeile, konto: string) {
    if (konto === z.konto) return;
    setBusy(z.id); setFehler(null); setText(null);
    try {
      const r = await api.put<Antwort>(`${TCO}/fi/kontenfindung/${z.id}`, { konto: konto || null });
      setD(r); setText(r.text ?? null);
    } catch (e) {
      setFehler((e as Error).message);
      setD((alt) => (alt ? { ...alt } : alt));   // Auswahl auf den gespeicherten Stand zurück
    } finally { setBusy(null); }
  }

  if (!d && !fehler) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const zeilen = d?.zeilen ?? [];
  const gruppen = [...new Set(zeilen.map((z) => z.gruppe))];
  return (
    <>
      <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
        Welcher Vorgang bebucht welches Konto der FI-Belege. Ändern kannst du hier jedes Konto, das du auch im Fachkapitel ändern dürftest –
        es wird dort gespeichert. Listen und Konten am Produkt pflegst du an ihrer Stelle (Spalte „Pflege“).
      </Text>
      {text && <MessageStrip design="Positive" onClose={() => setText(null)} style={{ marginBottom: '0.5rem' }}>{text}</MessageStrip>}
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <div className="portal-tabrahmen">
        <table style={{ borderCollapse: 'collapse', width: '100%', maxWidth: '64rem' }}>
          <thead><tr style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
            <th style={zelle}>Vorgang</th><th style={zelle}>Konto</th><th style={zelle}>Pflege</th>
          </tr></thead>
          <tbody>
            {gruppen.map((g) => (
              <Fragment key={g}>
                <tr><td colSpan={3} style={{ ...zelle, paddingTop: '0.9rem', fontWeight: 'bold' }}>{g}</td></tr>
                {zeilen.filter((z) => z.gruppe === g).map((z) => (
                  <tr key={z.id} style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                    <td style={zelle}>
                      {z.vorgang}
                      {z.hinweis && <Text className="portal-muted portal-small" style={{ display: 'block' }}>{z.hinweis}</Text>}
                    </td>
                    <td style={{ ...zelle, minWidth: '14rem' }}>
                      {z.aenderbar
                        ? <KontoBox key={`${z.id}|${z.konto}`} konten={d?.konten ?? []} value={z.konto} disabled={busy === z.id}
                            placeholder={z.pflicht ? 'Konto suchen …' : 'kein Konto'} onChange={(k) => { void sichern(z, k); }} style={{ width: '18rem', maxWidth: '100%' }} />
                        : z.konto || <span className="portal-muted">nicht hinterlegt</span>}
                    </td>
                    <td style={zelle}>{z.ziel && ZIEL[z.ziel]
                      ? <Link onClick={() => { window.location.assign(ZIEL[z.ziel]); }}>{z.wo}</Link>
                      : <span className="portal-muted">hier</span>}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {!zeilen.length && <tr><td style={zelle} colSpan={3}><span className="portal-muted">Keine Angaben, die du lesen darfst.</span></td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
