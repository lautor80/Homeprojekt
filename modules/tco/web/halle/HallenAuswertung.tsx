import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Label, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Tab, TabContainer, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FARBE as DFARBE } from '@core/components/diagramm';
import { Heatmap } from '@core/components/Heatmap';
import { Saeulen, type SaeulenStapel } from '@core/components/Saeulen';
import { Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { KpiTile } from '../dashboard/KpiTile';
import type { Kpi } from '../dashboard/typen';
import { TCO, dat, eur } from '../util';
import { HB_ART_TEXT, WT, type HbArt, type HbAuswertung, type HbVorhersage, type HbZellBucher, type HbZelle } from '../../server/halle/auswertung-regeln';
import '../dashboard/dashboard.css';
import '../werte/werte.css';
import './hallenauswertung.css';

/**
 * Hallenauswertung (Konzept 17.12.2026, Variante B): wer bucht wann die Halle. Reiter Überblick (Kennzahlen, Verlauf je Woche
 * mit Vorjahr, Auffälligkeiten), Wann (Heatmap Wochentag × Uhrzeit mit Auslastung, Stunden, Betrag oder Vorlauf), Wer (Rangliste,
 * Gruppen, Bewegung), Vorhersage (nächste Wochen: schon gebucht + typischer Nachlauf). Umschalter Stunden/Euro. Namen nur mit dem Recht „Einzelwerte sehen“ – sonst „Bucher 1, 2 …“.
 * Gerechnet wird auf dem Server (halle/auswertung.ts, auswertung-regeln.ts).
 */
type Daten = HbAuswertung & { saisons: number[]; vorhersage: HbVorhersage | null };
type Mass = 'STD' | 'EUR';
type HmMass = 'QUOTE' | 'WERT' | 'VORLAUF';
type HmArt = 'ALLE' | HbArt;

const r2 = (v: number) => Math.round(v * 100) / 100;
const zahl = (v: number, s = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: s });
const ARTEN: HbArt[] = ['ABO', 'EINZEL', 'JUGEND', 'TRAINING'];
/** feste Farben je Art – wie das Diagramm „Hallenbuchungen je Monat“ der Vereinsübersicht (Abo blau, Einzel orange, Jugendtraining grün) */
const FARBE: Record<string, number> = { ABO: 1, EINZEL: 2, JUGEND: 3, TRAINING: 4 };
const NEUTRAL = 'var(--sapNeutralColor, #788fa6)';
const artFarbe = (a: string) => (FARBE[a] ? DFARBE(FARBE[a]) : NEUTRAL);
/** Farbe eines Buchers nach seiner Art (Abo, Einzel, Abo+Einzel, Mannschaft) */
const bucherFarbe = (art: string) => (art.startsWith('Abo') ? artFarbe('ABO') : art === 'Einzel' ? artFarbe('EINZEL') : NEUTRAL);
/** Farbe einer Gruppe unter „Wer bucht?“ */
const gruppeFarbe = (name: string) => artFarbe(name.startsWith('mit Abo') ? 'ABO' : name.startsWith('nur Einzel') ? 'EINZEL' : name.startsWith('Jugend') ? 'JUGEND' : name.startsWith('Training') ? 'TRAINING' : '');
const Punkt = ({ farbe }: { farbe: string }) => <span className="hb-punkt" style={{ background: farbe }} aria-hidden="true" />;

function delta(jetzt: number, vor: number): { text: string; trend: Kpi['trend']; state: Kpi['state'] } {
  if (!vor) return { text: '', trend: 'None', state: 'None' };
  const d = Math.round(((jetzt - vor) / vor) * 100);
  return { text: `${d > 0 ? '+' : ''}${d} %`, trend: d > 0 ? 'Up' : d < 0 ? 'Down' : 'None', state: d >= 0 ? 'Positive' : 'Critical' };
}
const kpi = (x: Partial<Kpi> & Pick<Kpi, 'key' | 'title' | 'value'>): Kpi => ({
  subtitle: '', unit: '', trend: 'None', state: 'None', details: '', icon: '', hasDetail: false, todo: false, ...x,
});

export function HallenAuswertung() {
  const can = useCan();
  const [saison, setSaison] = useState<number | null>(null);
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [tab, setTab] = useState('ueb');
  const [mass, setMass] = useState<Mass>('STD');

  useEffect(() => {
    setFehler(null);
    api.get<Daten>(`${TCO}/halle/auswertung${saison ? `?saison=${saison}` : ''}`).then(setD).catch((e) => setFehler((e as Error).message));
  }, [saison]);

  const titel = d ? `Hallenauswertung ${d.saison.text}` : 'Hallenauswertung';
  return (
    <AppPage title={titel}
             subtitle={d ? `${dat(d.saison.von)}–${dat(d.saison.bis)}${d.saison.laufend ? ` · Stand ${dat(d.saison.stand)} (Woche ${d.saison.woche} von ${d.saison.wochen})` : ''}` : 'Wer bucht wann die Halle'}
             actions={<>
               <Label>Saison</Label>
               <Select accessibleName="Saison" style={{ width: '9rem' }} onChange={(e) => setSaison(Number((e.detail.selectedOption as HTMLElement).dataset.s))}>
                 {(d?.saisons ?? []).map((s) => <Option key={s} data-s={s} selected={s === d?.saison.start}>{`${s}/${String(s + 1).slice(2)}`}</Option>)}
               </Select>
               <SegmentedButton accessibleName="Stunden oder Euro" onSelectionChange={(e) => setMass((e.detail.selectedItems[0] as HTMLElement).dataset.m as Mass)}>
                 <SegmentedButtonItem data-m="STD" selected={mass === 'STD'}>Stunden</SegmentedButtonItem>
                 <SegmentedButtonItem data-m="EUR" selected={mass === 'EUR'}>Euro</SegmentedButtonItem>
               </SegmentedButton>
             </>}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {!d && !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      {d && (
        <TabContainer tabLayout="Inline" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key!)}>
          <Tab data-key="ueb" text="Überblick" icon="overview-chart" selected={tab === 'ueb'}>{tab === 'ueb' && <Ueberblick key={d.saison.start} d={d} mass={mass} />}</Tab>
          <Tab data-key="wann" text="Wann wird gebucht?" icon="heatmap-chart" selected={tab === 'wann'}>{tab === 'wann' && <Wann d={d} mass={mass} />}</Tab>
          <Tab data-key="wer" text="Wer bucht?" icon="group" selected={tab === 'wer'}>{tab === 'wer' && <Wer d={d} mass={mass} darfNamen={can('tco.werte:einzeln')} />}</Tab>
          <Tab data-key="vor" text="Vorhersage" icon="trend-up" selected={tab === 'vor'}>{tab === 'vor' && <Vorhersage d={d} mass={mass} />}</Tab>
        </TabContainer>
      )}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Überblick
/** Schnellwahl für den Zeitraum des Wochenverlaufs (Indizes in d.wochen, `heute` = erste künftige Woche bzw. Anzahl) */
function zeitraumVorschlaege(n: number, heute: number): { key: string; text: string; von: number; bis: number }[] {
  const z = [{ key: 'SAISON', text: 'Ganze Saison', von: 0, bis: n - 1 }];
  if (heute > 0 && heute < n) z.push({ key: 'BISHER', text: 'Bisher', von: 0, bis: heute - 1 });
  if (heute > 8) z.push({ key: 'LETZTE8', text: 'Letzte 8 Wochen', von: heute - 8, bis: heute - 1 });
  if (heute > 0 && heute < n) z.push({ key: 'KOMMEND', text: 'Ab jetzt', von: heute, bis: n - 1 });
  return z;
}

function Ueberblick({ d, mass }: { d: Daten; mass: Mass }) {
  const k = d.kennzahlen;
  const eurM = mass === 'EUR';
  const dw = eurM ? delta(k.betrag, k.vorjahr.betrag) : delta(k.stunden, k.vorjahr.stunden);
  const kpis: Kpi[] = [
    kpi({
      key: 'w', title: eurM ? 'Betrag bisher' : 'Gebuchte Stunden bisher', subtitle: 'ohne storniert/entfallen', value: eurM ? eur(k.betrag) : zahl(k.stunden), unit: eurM ? '' : 'Std',
      delta: dw.text, trend: dw.trend, state: dw.state, details: `Vorjahr gleicher Stand: ${eurM ? `${eur(k.vorjahr.betrag)}` : `${zahl(k.vorjahr.stunden)} Std`}`, icon: eurM ? 'money-bills' : 'time-entry-request',
    }),
    kpi({
      key: 'q', title: 'Auslastung', subtitle: 'belegt / buchbar (Platzverwaltung)', value: k.quote === null ? '–' : zahl(k.quote), unit: '%',
      details: k.quoteVorjahr === null ? 'keine Buchungszeiten der Hallenplätze gepflegt' : `Vorjahr: ${zahl(k.quoteVorjahr)} %`, icon: 'performance',
      state: k.quote === null ? 'None' : k.quote >= 60 ? 'Positive' : k.quote >= 30 ? 'Critical' : 'Negative',
    }),
    kpi({ key: 'b', title: 'Aktive Bucher', subtitle: 'mindestens eine Buchung', value: String(k.bucher), unit: 'Bucher', details: `davon ${k.neu} neu (letzte Saison nicht gebucht)`, icon: 'group' }),
    kpi({
      key: 's', title: 'Storno-Quote Einzel', subtitle: 'stornierte Einzelbuchungen', value: k.storno === null ? '–' : zahl(k.storno), unit: '%',
      details: k.stornoVorjahr === null ? 'Vorjahr ohne Einzelbuchungen' : `Vorjahr: ${zahl(k.stornoVorjahr)} %`, icon: 'cancel',
    }),
    kpi({
      key: 'z', title: 'Schon gebucht', subtitle: 'nach heute bis Saisonende', value: eurM ? eur(k.zukunft.betrag) : zahl(k.zukunft.stunden), unit: eurM ? '' : 'Std',
      details: 'Abos, Jugendtraining, feste Belegungen und Einzelbuchungen, die schon im Kalender stehen', icon: 'future',
    }),
  ];
  // Zeitraum des Wochenverlaufs: Schnellwahl oder freie Wochen von–bis (nur innerhalb der gewählten Saison)
  const n = d.wochen.length;
  const heute = (() => { const i = d.wochen.findIndex((w) => w.zukunft); return i < 0 ? n : i; })();
  const zeitraeume = zeitraumVorschlaege(n, heute);
  const [bereich, setBereich] = useState<[number, number]>([0, Math.max(0, n - 1)]);
  const [von, bis] = [Math.min(bereich[0], n - 1), Math.min(bereich[1], n - 1)];
  const vorschlag = zeitraeume.find((z) => z.von === von && z.bis === bis)?.key;
  const wochen = d.wochen.slice(von, bis + 1);
  const punkte = wochen.map((w) => ({ key: w.key, label: w.label }));
  // Abo, Jugendtraining und feste Belegungen stehen auch für künftige Wochen fest und erscheinen in ihrer Farbe; nur Einzelbuchungen
  // sind ungewiss – was davon schon im Kalender steht, zeigt die blasse Säule „Einzel schon gebucht (künftig)“
  const einzelEur = (w: Daten['wochen'][number]) => w.betragArten?.EINZEL ?? 0;
  const stapel: SaeulenStapel[] = eurM
    ? [
      { name: 'Betrag', farbe: 2, werte: wochen.map((w) => (w.zukunft ? r2(w.betrag - einzelEur(w)) : w.betrag)) },
      ...(wochen.some((w) => w.zukunft && einzelEur(w)) ? [{ name: 'Einzel schon gebucht (künftig)', farbe: 2, blass: true, werte: wochen.map((w) => (w.zukunft ? einzelEur(w) : 0)) }] : []),
    ]
    : [
      ...ARTEN.filter((a) => wochen.some((w) => (a !== 'EINZEL' || !w.zukunft) && w.arten[a]))
        .map((a) => ({ name: HB_ART_TEXT[a], farbe: FARBE[a], werte: wochen.map((w) => (a === 'EINZEL' && w.zukunft ? 0 : w.arten[a] ?? 0)) })),
      ...(wochen.some((w) => w.zukunft && w.arten.EINZEL) ? [{ name: 'Einzel schon gebucht (künftig)', farbe: FARBE.EINZEL, blass: true, werte: wochen.map((w) => (w.zukunft ? w.arten.EINZEL ?? 0 : 0)) }] : []),
    ];
  const wocheText = (i: number) => `${d.wochen[i].label} (ab ${dat(d.wochen[i].von)})`;
  return (
    <>
      <div className="hb-kpis">{kpis.map((x) => <KpiTile key={x.key} kpi={x} />)}</div>
      <div className="hb-zwei">
        <Section title={`Verlauf je Woche: ${eurM ? 'Betrag' : 'gebuchte Stunden'}, Vorjahr`}>
          <div className="hb-leiste">
            <SegmentedButton accessibleName="Zeitraum" onSelectionChange={(e) => {
              const z = zeitraeume.find((x) => x.key === (e.detail.selectedItems[0] as HTMLElement).dataset.z);
              if (z) setBereich([z.von, z.bis]);
            }}>
              {zeitraeume.map((z) => <SegmentedButtonItem key={z.key} data-z={z.key} selected={vorschlag === z.key}>{z.text}</SegmentedButtonItem>)}
            </SegmentedButton>
            <div className="hb-zeitraum">
              <Label for="hb-von">von</Label>
              <Select id="hb-von" accessibleName="Zeitraum von Woche" style={{ width: '11rem' }}
                      onChange={(e) => { const i = Number((e.detail.selectedOption as HTMLElement).dataset.i); setBereich([i, Math.max(i, bis)]); }}>
                {d.wochen.map((w, i) => <Option key={w.key} data-i={i} selected={i === von}>{wocheText(i)}</Option>)}
              </Select>
              <Label for="hb-bis">bis</Label>
              <Select id="hb-bis" accessibleName="Zeitraum bis Woche" style={{ width: '11rem' }}
                      onChange={(e) => { const i = Number((e.detail.selectedOption as HTMLElement).dataset.i); setBereich([Math.min(von, i), i]); }}>
                {d.wochen.map((w, i) => <Option key={w.key} data-i={i} selected={i === bis}>{wocheText(i)}</Option>)}
              </Select>
            </div>
          </div>
          <Saeulen titel="Verlauf je Woche" punkte={punkte} stapel={stapel}
                   linie={{ name: 'Vorjahr (gleiche Saisonwoche)', werte: wochen.map((w) => (eurM ? w.vorjahr.betrag : w.vorjahr.stunden)) }}
                   achsenText={(v) => (eurM ? `${zahl(v, 0)} €` : zahl(v, 0))}
                   tooltip={(i) => {
                     const w = wochen[i];
                     const teile = w.zukunft && !eurM ? ` (${ARTEN.filter((a) => w.arten[a]).map((a) => `${HB_ART_TEXT[a]}${a === 'EINZEL' ? ' bisher' : ''} ${zahl(w.arten[a]!)}`).join(', ')})` : '';
                     return `${w.label} (ab ${dat(w.von)}): ${eurM ? `${eur(w.betrag)}` : `${zahl(w.stunden)} Std`}${w.zukunft ? ` schon gebucht${teile}` : ''} · Vorjahr ${eurM ? `${eur(w.vorjahr.betrag)}` : `${zahl(w.vorjahr.stunden)} Std`}`;
                   }} />
          <Text className="portal-muted portal-small">Gleiche Arten wie das Diagramm „Hallenbuchungen je Monat“ der Vereinsübersicht, dazu feste Belegungen (Training, Veranstaltung) aus der Platzverwaltung. Künftige Wochen zeigen Abo, Jugendtraining und feste Belegungen schon in ihrer Farbe; nur Einzelbuchungen sind blass, weil bis zum Spieltag noch welche dazukommen.</Text>
        </Section>
        <Section title="Auffälligkeiten">
          {d.hinweise.length ? d.hinweise.map((h, i) => (
            <MessageStrip key={i} hideCloseButton className="hb-hinweis" design={h.art === 'voll' ? 'Positive' : h.art === 'leer' ? 'Critical' : 'Information'}>{h.text}</MessageStrip>
          )) : <Text className="portal-muted">Noch nichts Auffälliges.</Text>}
          <Text className="portal-muted portal-small">Die Hinweise entstehen aus festen Regeln (90 %, 15 %, ±5 % zum Vorjahr), nicht von einer KI.</Text>
        </Section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Wann
function wertVon(z: HbZelle, art: HmArt, mass: HmMass, eurM: boolean): number | null {
  if (mass === 'VORLAUF') return z.vorlauf;
  if (mass === 'QUOTE') {
    if (z.quote === null) return null;
    if (art === 'ALLE') return z.quote;
    // Anteil der Art an der Auslastung
    return z.stunden > 0 ? Math.round(((z.arten[art] ?? 0) / z.stunden) * z.quote * 10) / 10 : 0;
  }
  // Betrag einer Art: anteilig nach ihren Stunden in der Zelle
  if (eurM) return art === 'ALLE' ? z.betrag : z.stunden ? Math.round((z.betrag * (z.arten[art] ?? 0)) / z.stunden) : 0;
  return art === 'ALLE' ? z.stunden : z.arten[art] ?? 0;
}

function Wann({ d, mass }: { d: Daten; mass: Mass }) {
  const [art, setArt] = useState<HmArt>('ALLE');
  const [hm, setHm] = useState<HmMass>('QUOTE');
  const [wahl, setWahl] = useState<[number, number] | null>(null);
  const eurM = mass === 'EUR';
  const werte = d.heatmap.zellen.map((z) => z.map((c) => wertVon(c, art, hm, eurM)));
  const text = (v: number) => (hm === 'QUOTE' ? `${zahl(v, 0)}` : hm === 'VORLAUF' ? `${zahl(v, 0)} T` : eurM ? `${zahl(v, 0)}` : zahl(v, 0));
  const z = wahl ? d.heatmap.zellen[wahl[0]][wahl[1]] : null;
  // Buchungsvorlauf: angeklicktes Feld, sonst die ganze Saison
  const feldText = wahl ? `${WT[wahl[0]]} ${d.heatmap.stunden[wahl[1]]}–${d.heatmap.stunden[wahl[1]] + 1} Uhr` : null;
  const vl = z ? z.vorlaufVerteilung : d.vorlauf;
  const vorlaufPunkte = vl.tage.map((_, i) => ({ key: String(i), label: i === 15 ? '15+' : String(i), wert: vl.tage[i] }));
  // Heatmap in der Farbe der gewählten Art; „Vorlauf“ betrifft nur Einzelbuchungen. Bei „Alle“ zeigt jedes Feld die Arten
  // als farbige Streifen im Verhältnis ihrer Stunden – so sieht man ohne Filtern, welche Stunde welche Art hat.
  const hmFarbe = hm === 'VORLAUF' ? artFarbe('EINZEL') : artFarbe(art);
  const jeArt = art === 'ALLE' && hm !== 'VORLAUF';
  const anteile = jeArt ? (i: number, j: number) => ARTEN.map((a) => ({ farbe: artFarbe(a), anteil: d.heatmap.zellen[i][j].arten[a] ?? 0 })) : undefined;
  const legende = jeArt ? ARTEN.filter((a) => d.heatmap.zellen.some((r) => r.some((c) => c.arten[a]))).map((a) => ({ text: HB_ART_TEXT[a], farbe: artFarbe(a) })) : undefined;
  const massText = hm === 'QUOTE' ? 'Auslastung in %' : hm === 'VORLAUF' ? 'Ø Tage zwischen Buchen und Spielen (Einzel)' : eurM ? 'Betrag in Euro' : 'gebuchte Stunden';
  return (
    <div className="hb-zwei" style={{ ['--hb-farbe' as string]: hmFarbe }}>
      <Section title={`${massText} je Wochentag und Uhrzeit`}>
        <div className="hb-leiste">
          <SegmentedButton accessibleName="Art" onSelectionChange={(e) => setArt((e.detail.selectedItems[0] as HTMLElement).dataset.a as HmArt)}>
            {(['ALLE', ...ARTEN] as HmArt[]).map((a) => <SegmentedButtonItem key={a} data-a={a} selected={art === a}>{a === 'ALLE' ? 'Alle' : HB_ART_TEXT[a as HbArt]}</SegmentedButtonItem>)}
          </SegmentedButton>
          <SegmentedButton accessibleName="Maß" onSelectionChange={(e) => setHm((e.detail.selectedItems[0] as HTMLElement).dataset.m as HmMass)}>
            <SegmentedButtonItem data-m="QUOTE" selected={hm === 'QUOTE'}>Auslastung %</SegmentedButtonItem>
            <SegmentedButtonItem data-m="WERT" selected={hm === 'WERT'}>{eurM ? 'Euro' : 'Stunden'}</SegmentedButtonItem>
            <SegmentedButtonItem data-m="VORLAUF" selected={hm === 'VORLAUF'}>Vorlauf</SegmentedButtonItem>
          </SegmentedButton>
        </div>
        <Heatmap titel={massText} zeilen={WT} spalten={d.heatmap.stunden.map(String)} werte={werte} text={text} farbe={hmFarbe} anteile={anteile} legende={legende}
                 min={0} max={hm === 'QUOTE' ? 100 : undefined} skala={hm === 'QUOTE' ? ['0 %', '100 %'] : undefined}
                 gewaehlt={wahl} onKlick={(i, j) => setWahl(wahl && wahl[0] === i && wahl[1] === j ? null : [i, j])}
                 tooltip={(i, j, v) => `${WT[i]} ${d.heatmap.stunden[j]}–${d.heatmap.stunden[j] + 1} Uhr: ${v === null ? 'außerhalb der Buchungszeiten' : text(v)}`} />
        <Text className="portal-muted portal-small">{`${jeArt ? 'Farbe = Art (gemischte Felder als Streifen im Verhältnis der Stunden), Intensität = Wert. ' : ''}Schraffiert = außerhalb der Buchungszeiten der Hallenplätze. Ein Klick zeigt die Einzelheiten.`}</Text>
      </Section>
      <div>
        <Section title={feldText ?? 'Einzelheiten'}>
          {z ? (
            <div className="hb-detail">
              <div><b>{z.quote === null ? 'außerhalb der Buchungszeiten' : `${zahl(z.quote)} % belegt`}</b> · {zahl(z.stunden)} Platzstunden · {eur(z.betrag)}</div>
              <div className="hb-arten">{ARTEN.some((a) => z.arten[a])
                ? ARTEN.filter((a) => z.arten[a]).map((a) => <span key={a}><Punkt farbe={artFarbe(a)} />{`${HB_ART_TEXT[a]} ${zahl(z.arten[a]!)} Std`}</span>)
                : 'keine Buchungen'}</div>
              <div>{z.vorlauf === null ? 'Vorlauf unbekannt' : `Einzelbuchungen im Schnitt ${zahl(z.vorlauf)} Tage im Voraus`}{z.vormerkungen ? ` · ${z.vormerkungen} Vormerkung${z.vormerkungen === 1 ? '' : 'en'} „Bescheid geben, wenn frei“` : ''}</div>
            </div>
          ) : <Text className="portal-muted">Ein Feld der Heatmap anklicken – dann siehst du auch, wer die Stunden gebucht hat.</Text>}
        </Section>
        {z && (
          <Section title={`Wer hat gebucht? · ${feldText}${art === 'ALLE' ? '' : ` · nur ${HB_ART_TEXT[art]}`}`}>
            <FeldBucher key={`${wahl}|${art}`} liste={z.bucher.filter((b) => art === 'ALLE' || b.art === art)} eurM={eurM} namen={d.namen} />
          </Section>
        )}
        <Section title={feldText ? `Buchungsvorlauf (Einzel) · ${feldText}` : 'Buchungsvorlauf (Einzel) · ganze Saison'}>
          {vl.median === null ? <Text className="portal-muted">{feldText ? 'In diesem Feld keine Einzelbuchungen mit Buchungsdatum.' : 'Keine Einzelbuchungen mit Buchungsdatum.'}</Text> : <>
            <Saeulen titel="Buchungsvorlauf" punkte={vorlaufPunkte} farbe={2} achsenText={(v) => `${zahl(v, 0)} %`}
                     tooltip={(i) => `${i === 15 ? '15 und mehr' : i} Tage vorher: ${zahl(vl.tage[i])} % der Einzelbuchungen`} />
            <Text className="portal-muted portal-small">{`${vl.anzahl} Einzelbuchung${vl.anzahl === 1 ? '' : 'en'}${feldText ? ` ${feldText}` : ''}: Die Hälfte entsteht höchstens ${vl.median} Tage vorher; ${vl.siebenTage} % mindestens 7 Tage vorher.${feldText ? ' Erneuter Klick auf das Feld zeigt wieder die ganze Saison.' : ' Grundlage der späteren Vorhersage.'}`}</Text>
          </>}
        </Section>
      </div>
    </div>
  );
}

/** Bucher eines Felds: die ersten 10, auf Wunsch alle. Namen kommen nur mit dem Recht „Einzelwerte sehen“ vom Server. */
const FELD_ZEILEN = 10;
function FeldBucher({ liste, eurM, namen }: { liste: HbZellBucher[]; eurM: boolean; namen: boolean }) {
  const [alle, setAlle] = useState(false);
  if (!liste.length) return <Text className="portal-muted">Hier hat in dieser Saison bisher niemand gebucht.</Text>;
  const wert = (b: HbZellBucher) => (eurM ? b.betrag : b.stunden);
  const summe = liste.reduce((a, b) => a + wert(b), 0);
  const sortiert = eurM ? [...liste].sort((a, b) => b.betrag - a.betrag || b.stunden - a.stunden) : liste;
  return (
    <div>
      <div className="portal-tabrahmen"><table className="portal-ew__tabelle hb-tabelle">
        <thead><tr><th>Bucher</th><th className="portal-ew__zahl">Tage</th><th className="portal-ew__zahl">{eurM ? 'Euro' : 'Std'}</th><th className="portal-ew__zahl">Anteil</th></tr></thead>
        <tbody>{(alle ? sortiert : sortiert.slice(0, FELD_ZEILEN)).map((b, i) => (
          <tr key={i}>
            <td><Punkt farbe={artFarbe(b.art)} />{b.name} <span className="portal-muted portal-small">{b.name === HB_ART_TEXT[b.art] ? '' : HB_ART_TEXT[b.art]}</span></td>
            <td className="portal-ew__zahl">{b.termine}</td>
            <td className="portal-ew__zahl">{eurM ? eur(b.betrag) : zahl(b.stunden)}</td>
            <td className="portal-ew__zahl">{summe ? `${zahl((wert(b) / summe) * 100, 0)} %` : ''}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {!alle && liste.length > FELD_ZEILEN && <Button design="Transparent" onClick={() => setAlle(true)}>{`Alle ${liste.length} anzeigen`}</Button>}
      <Text className="portal-muted portal-small">{namen
        ? 'Namen bitte nur für die Arbeit in der Halle nutzen und nicht weitergeben. „Tage“ = an wie vielen Tagen in diesem Feld gespielt wurde.'
        : 'Anonym: Die Nummern sind dieselben wie unter „Wer bucht?“. Namen sieht nur, wer das Recht „Einzelwerte sehen“ hat.'}</Text>
    </div>
  );
}

// ---------------------------------------------------------------- Wer
function Wer({ d, mass, darfNamen }: { d: Daten; mass: Mass; darfNamen: boolean }) {
  const eurM = mass === 'EUR';
  const max = Math.max(1, ...d.bucher.map((b) => (eurM ? b.betrag : b.stunden)));
  const ges = eurM ? d.kennzahlen.betrag : d.kennzahlen.stunden;
  return (
    <>
      <MessageStrip hideCloseButton design={d.namen ? 'Critical' : 'Information'} className="hb-hinweis">
        {d.namen
          ? 'Du siehst Namen, weil du das Recht „Einzelwerte sehen“ hast. Bitte nur für die Arbeit in der Halle nutzen und nicht weitergeben.'
          : `Anonym: Namen sieht nur, wer das Recht „Einzelwerte sehen“ hat${darfNamen ? '' : ' (z. B. Hallenwart, Kassierer)'}.`}
      </MessageStrip>
      <div className="hb-drei">
          {d.konzentration && (
            <Section title="Wie verteilt sich die Halle?">
              <Text>{`Die aktivsten ${d.konzentration.anteilBucher} % der Bucher belegen ${d.konzentration.anteilStunden} % der gebuchten Stunden.`}</Text>
            </Section>
          )}
          <Section title="Bucher nach Gruppe">
            <div className="portal-tabrahmen"><table className="portal-ew__tabelle">
              <thead><tr><th>Gruppe</th><th className="portal-ew__zahl">Bucher</th><th className="portal-ew__zahl">{eurM ? 'Euro' : 'Std'}</th><th className="portal-ew__zahl">Ø je Bucher</th></tr></thead>
              <tbody>{d.gruppen.map((g) => {
                const v = eurM ? g.betrag : g.stunden;
                return <tr key={g.name}><td><Punkt farbe={gruppeFarbe(g.name)} />{g.name}</td><td className="portal-ew__zahl">{g.bucher || ''}</td><td className="portal-ew__zahl">{eurM ? eur(v) : zahl(v)}</td><td className="portal-ew__zahl">{g.bucher ? (eurM ? eur(v / g.bucher) : zahl(v / g.bucher)) : ''}</td></tr>;
              })}</tbody>
            </table></div>
          </Section>
          <Section title="Bewegung">
            <Text>{`${d.bewegung.neu} neu (letzte Saison nicht gebucht) · ${d.bewegung.fehlen} fehlen (letzte Saison mindestens 10 Stunden, diese Saison noch nicht).`}</Text>
            {d.bewegung.fehlenNamen.length > 0 && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>{`Fehlen: ${d.bewegung.fehlenNamen.join(', ')}`}</Text>}
          </Section>
      </div>
        <Section title="Häufigste Bucher">
          <div className="portal-tabrahmen"><table className="portal-ew__tabelle hb-tabelle">
            <thead><tr><th>#</th><th>Bucher</th><th>Art</th><th className="portal-ew__zahl">{eurM ? 'Euro' : 'Std'}</th><th>Anteil</th><th>meist</th><th className="portal-ew__zahl">Vorjahr</th></tr></thead>
            <tbody>{d.bucher.map((b) => {
              const v = eurM ? b.betrag : b.stunden;
              return (
                <tr key={b.rang}>
                  <td>{b.rang}</td><td>{b.name}</td><td><Punkt farbe={bucherFarbe(b.art)} />{b.art}</td>
                  <td className="portal-ew__zahl">{eurM ? eur(v) : zahl(v)}</td>
                  <td><span className="hb-balken"><i style={{ width: `${(v / max) * 100}%`, background: bucherFarbe(b.art) }} /></span>{ges ? `${zahl((v / ges) * 100)} %` : ''}</td>
                  <td>{b.lieblingszeit ?? ''}</td>
                  <td className="portal-ew__zahl">{b.vorjahr === null ? 'neu' : zahl(b.vorjahr)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
          <Text className="portal-muted portal-small">„meist“ = häufigster Wochentag und Uhrzeit. Beim Doppel zählt die Buchung beim Buchenden. „Vorjahr“ = Stunden der Vorsaison bis zum gleichen Tag.</Text>
        </Section>
    </>
  );
}

// ---------------------------------------------------------------- Vorhersage
const SICHERHEIT: Record<string, { text: string; state: 'Positive' | 'Critical' | 'Negative' }> = {
  hoch: { text: 'hoch', state: 'Positive' }, mittel: { text: 'mittel', state: 'Critical' }, gering: { text: 'gering', state: 'Negative' },
};

function Vorhersage({ d, mass }: { d: Daten; mass: Mass }) {
  const v = d.vorhersage;
  if (!v) {
    return <MessageStrip hideCloseButton design="Information" style={{ marginTop: '1rem' }}>
      Die Saison {d.saison.text} ist vorbei – eine Vorhersage gibt es nur für die laufende Saison. Bitte oben die aktuelle Saison wählen.
    </MessageStrip>;
  }
  if (!v.wochen.length) return <MessageStrip hideCloseButton design="Information" style={{ marginTop: '1rem' }}>Bis zum Saisonende bleibt keine ganze Woche mehr.</MessageStrip>;
  const punkte = v.wochen.map((w) => ({ key: w.key, label: w.label }));
  const stapel: SaeulenStapel[] = [
    { name: 'schon gebucht', farbe: 1, werte: v.wochen.map((w) => w.gebucht) },
    ...(v.zuWenig ? [] : [{ name: 'kommt erfahrungsgemäß noch dazu', farbe: 1, blass: true, werte: v.wochen.map((w) => Math.max(0, (w.erwartet ?? w.gebucht) - w.gebucht)) }]),
  ];
  return (
    <>
      {mass === 'EUR' && <MessageStrip hideCloseButton design="Information" className="hb-hinweis">Die Vorhersage rechnet in Stunden – Beträge hängen von Preis und Tarif ab und werden nicht vorhergesagt.</MessageStrip>}
      {v.zuWenig && (
        <MessageStrip hideCloseButton design="Critical" className="hb-hinweis">
          Zu wenig Daten für eine Vorhersage: Es braucht Einzelbuchungen aus mindestens zwei früheren Hallensaisons (vorhanden: {v.vorsaisons}).
          Gezeigt wird deshalb nur, was schon gebucht ist, und die gleiche Woche des Vorjahrs.
        </MessageStrip>
      )}
      <div>
        <Section title={`Nächste ${v.wochen.length} Wochen: gebucht und erwartet (Stunden)`}>
          <Saeulen titel="Vorhersage je Woche" punkte={punkte} stapel={stapel}
                   linie={{ name: 'Vorjahr (gleiche Saisonwoche)', werte: v.wochen.map((w) => w.vorjahr) }}
                   achsenText={(x) => zahl(x, 0)}
                   tooltip={(i) => {
                     const w = v.wochen[i];
                     return `${w.label} (ab ${dat(w.von)}): schon gebucht ${zahl(w.gebucht)} Std${w.erwartet === null ? '' : ` · erwartet ${zahl(w.erwartet)} Std (${zahl(w.unten ?? 0)}–${zahl(w.oben ?? 0)})`} · Vorjahr ${zahl(w.vorjahr)} Std`;
                   }} />
        </Section>
        <Section title="Je Woche">
          <div className="portal-tabrahmen">
            <table className="portal-ew__tabelle hb-tabelle">
              <thead><tr><th>Woche</th><th className="portal-ew__zahl">schon gebucht</th><th className="portal-ew__zahl">erwartet</th><th className="portal-ew__zahl">Spanne (80 %)</th><th>Sicherheit</th><th className="portal-ew__zahl">Vorjahr</th></tr></thead>
              <tbody>
                {v.wochen.map((w) => (
                  <tr key={w.key}>
                    <td>{w.label} <span className="portal-muted portal-small">ab {dat(w.von)}</span></td>
                    <td className="portal-ew__zahl">{zahl(w.gebucht)}</td>
                    <td className="portal-ew__zahl"><b>{w.erwartet === null ? '–' : zahl(w.erwartet)}</b></td>
                    <td className="portal-ew__zahl">{w.unten === null || w.oben === null ? '–' : `${zahl(w.unten)}–${zahl(w.oben)}`}</td>
                    <td>{w.sicherheit ? <ObjectStatus state={SICHERHEIT[w.sicherheit].state}>{SICHERHEIT[w.sicherheit].text}</ObjectStatus> : '–'}</td>
                    <td className="portal-ew__zahl">{zahl(w.vorjahr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
      <Section title="So wird gerechnet">
        <Text>{v.methode}</Text>
      </Section>
    </>
  );
}
