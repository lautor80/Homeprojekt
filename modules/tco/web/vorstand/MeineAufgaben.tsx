import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, CheckBox, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { MasterDetail } from '@core/components/MasterDetail';
import { Empty, Section } from '@core/components/Section';
import { BREITE, useKlein } from '@core/geraet';
import { SCHRITT_STATE, VS, type Anmerkung, type Schritt } from './typen';
import { TerminAnzeige } from './ThemaAufgaben';
import { AufgabeDialog, AufgabePanel, AufgabeZaehler } from './AufgabeDetail';
import { AnlageZiel, ANLAGEN_URL } from './AnlageAblage';
import { MeineAbstimmungen } from './Umlauf';
import './vorstand.css';

/**
 * Mein Bereich → Meine Aufgaben: die Checklistenschritte aus dem Themenparkplatz, für die der angemeldete Benutzer
 * (sein Mitglied) verantwortlich ist – für Helfer und Vorstand. Kompakte Liste je Thema mit Zählern (Antworten, neu, Dateien)
 * und der letzten Antwort; ein Klick öffnet die Aufgaben-Ansicht (AufgabeDetail): am Rechner rechts daneben, auf dem Handy als
 * Dialog. Dort Stand melden, antworten, Dateien anhängen und alles zum Thema lesen (Issue 643).
 * Absprung aus E-Mail und Arbeitsvorrat: /tco/meine-aufgaben?schritt=<id>
 */
interface Daten {
  ich: { adrnr: string; name: string } | null;
  schritte: Schritt[];
  themen: { id: number; titel: string; info: string | null; anmerkungen: Anmerkung[] }[];
}

export function MeineAufgaben() {
  const [params, setParams] = useSearchParams();
  const gewaehlt = Number(params.get('schritt')) || null;
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [alle, setAlle] = useState(false);
  const schmal = useKlein(BREITE.tabletQuer);
  const laden = useCallback(() => api.get<Daten>(`${VS}/meine/schritte`).then(setD).catch((e) => setFehler(e.message)), []);
  useEffect(() => { laden(); }, [laden]);
  // Absprung auf eine erledigte Aufgabe: erledigte mit anzeigen
  useEffect(() => {
    if (d && gewaehlt && d.schritte.some((s) => s.id === gewaehlt && (s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT'))) setAlle(true);
  }, [d, gewaehlt]);

  const waehlen = (id: number | null) => setParams(id ? { schritt: String(id) } : {}, { replace: true });
  const offen = (s: Schritt) => s.status === 'OFFEN' || s.status === 'IN_ARBEIT';
  const sichtbar = useMemo(() => d?.schritte.filter((s) => alle || offen(s) || s.id === gewaehlt) ?? [], [d, alle, gewaehlt]);
  const themen = d?.themen.filter((t) => sichtbar.some((s) => s.thema_id === t.id)) ?? [];
  // Reihenfolge wie angezeigt (je Thema) – zum Blättern in der Aufgaben-Ansicht
  const ids = themen.flatMap((t) => sichtbar.filter((s) => s.thema_id === t.id).map((s) => s.id));
  const anzahlOffen = d?.schritte.filter(offen).length ?? 0;
  const neu = d?.schritte.reduce((n, s) => n + (s.neu ?? 0), 0) ?? 0;
  const letzte = (t: Daten['themen'][number], id: number) => [...t.anmerkungen].reverse().find((a) => a.schritt_id === id && a.art !== 'SYSTEM' && !a.zurueckgenommen);

  const liste = !d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : !d.ich ? (
    <MessageStrip design="Information" hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet – Aufgaben gibt es hier erst, wenn der Vorstand die Zuordnung einträgt.</MessageStrip>
  ) : !sichtbar.length ? (
    <Empty>{d.schritte.length ? 'Keine offenen Aufgaben – danke!' : 'Dir ist noch keine Aufgabe zugewiesen.'}</Empty>
  ) : themen.map((t) => (
    <Section key={t.id} title={t.titel} count={sichtbar.filter((s) => s.thema_id === t.id).length}>
      <div className="portal-vs__aliste" role="list">
        {sichtbar.filter((s) => s.thema_id === t.id).map((s) => {
          const l = letzte(t, s.id);
          // Dateien auf die Aufgabe ziehen: Datei zur Aufgabe (Issue 639), solange sie offen ist
          return (
            <AnlageZiel key={s.id} titel={`Aufgabe „${s.titel}“`} url={ANLAGEN_URL.meineAufgabe(s.id)} aus={!offen(s)} onFertig={laden}>
            <div role="listitem" tabIndex={0} className={`portal-vs__azeile${s.id === gewaehlt ? ' portal-vs__azeile--aktiv' : ''}${offen(s) ? '' : ' portal-vs__schritt--zu'}`}
                 onClick={() => waehlen(s.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); waehlen(s.id); } }}>
              <span className="portal-vs__azeile-kopf"><b>{s.titel}</b><ObjectStatus state={SCHRITT_STATE[s.status]} inverted>{s.status_text}</ObjectStatus></span>
              <span className="portal-vs__azeile-info"><TerminAnzeige s={s} /><AufgabeZaehler s={s} />{s.betreuer && <span className="portal-muted">Ansprechpartner: {s.betreuer}</span>}</span>
              {l && <span className="portal-vs__azeile-letzte">{l.erstellt_von}: {l.text}</span>}
            </div>
            </AnlageZiel>
          );
        })}
      </div>
    </Section>
  ));

  const ansicht = { quelle: 'meine' as const, ids, onWechsel: waehlen, onClose: () => waehlen(null), onGeaendert: laden };
  return (
    <AppPage title="Meine Aufgaben" subtitle={d?.ich ? `${d.ich.name} · ${anzahlOffen} offen${neu ? ` · ${neu} neue Antwort${neu === 1 ? '' : 'en'}` : ''}` : undefined}
             actions={<CheckBox text="auch erledigte" checked={alle} onChange={(e) => setAlle(e.target.checked)} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!gewaehlt && <MeineAbstimmungen />}
      {gewaehlt && !schmal ? (
        <MasterDetail masterWidth="26rem" master={liste} detail={<AufgabePanel schrittId={gewaehlt} {...ansicht} />} />
      ) : liste}
      {gewaehlt && schmal && <AufgabeDialog schrittId={gewaehlt} {...ansicht} />}
      {d?.ich && !gewaehlt && sichtbar.length > 0 && <Text className="portal-muted portal-vs__klein">Tippe auf eine Aufgabe für Details, Antworten und Dateien.</Text>}
    </AppPage>
  );
}
