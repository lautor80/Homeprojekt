import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button, DatePicker, Dialog, FlexBox, Input, MessageStrip, ObjectStatus, Option, ProgressIndicator, Select, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox, type AuswahlEintrag } from '@core/components/AuswahlBox';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO, dat, eur } from '../util';

const P = `${TCO}/pauschalen`;
type Art = 'UL' | 'EA';
const ARTEN: Record<Art, string> = { UL: 'Übungsleiterpauschale', EA: 'Ehrenamtspauschale' };
type Stand = 'OK' | 'BALD' | 'UEBER';
const STAND: Record<Stand, { text: string; state: 'Positive' | 'Critical' | 'Negative' }> = {
  OK: { text: 'im Rahmen', state: 'Positive' }, BALD: { text: 'bald erreicht', state: 'Critical' }, UEBER: { text: 'überschritten', state: 'Negative' },
};

interface Zahlung { id: number | null; quelle: 'JT' | 'HAND'; datum: string; betrag: number; text: string; erfasst_von: string | null }
interface Erklaerung { anderweitig: number; eingang: string | null; bemerkung: string }
interface Zeile {
  key: string; adrnr: string; name: string; art: Art; art_text: string; grenze: number; anderweitig: number; gezahlt: number;
  verfuegbar: number; rest: number; ueber: number; anteil: number; stand: Stand; hinweis: string;
  erklaerung: Erklaerung | null; zahlungen: Zahlung[];
}
interface Daten { jahr: number; grenzen: { UL: number; EA: number }; zeilen: Zeile[] }
interface Grenze { jahr: number; uebungsleiter: number; ehrenamt: number }
type Erfassen = { id?: number; adrnr: string; art: Art; datum: string; betrag: string; text: string };

const heute = () => new Date().toISOString().slice(0, 10);
const zahl = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const betragFeld = (n: number) => String(n).replace('.', ',');

/**
 * App „Übungsleiter- und Ehrenamtspauschale“ (Finanzen): je Person und Jahr, wie viel sie als Übungsleiter- bzw.
 * Ehrenamtspauschale bekommen hat (bezahlte Zeitnachweise Jugendtraining und erfasste Auszahlungen), wie viel sie laut Erklärung
 * anderswo nutzt und wie viel noch steuerfrei ist. Überschreitungen erscheinen auch im Arbeitsvorrat des Kassenwarts.
 */
export function Pauschalen() {
  const can = useCan();
  const darf = can('tco.pauschalen:edit');
  const [such, setSuch] = useSearchParams();
  const dieses = new Date().getFullYear();
  const [jahr, setJahr] = useState(Number(such.get('jahr')) || dieses);
  const [d, setD] = useState<Daten | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [personen, setPersonen] = useState<AuswahlEintrag[]>([]);
  const [offen, setOffen] = useState<string | null>(such.get('person'));
  const [erfassen, setErfassen] = useState<Erfassen | null>(null);
  const [loeschen, setLoeschen] = useState<Zahlung | null>(null);
  const [grenzenOffen, setGrenzenOffen] = useState(false);

  const laden = async (j = jahr) => {
    setBusy(true);
    try { setD(await api.get<Daten>(`${P}?jahr=${j}`)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { laden(jahr); }, [jahr]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (darf) api.get<AuswahlEintrag[]>(`${P}/personen`).then(setPersonen, () => undefined); }, [darf]);

  const zeile = d?.zeilen.find((z) => z.key === offen) ?? null;
  const zaehl = useMemo(() => ({
    ueber: d?.zeilen.filter((z) => z.stand === 'UEBER').length ?? 0,
    bald: d?.zeilen.filter((z) => z.stand === 'BALD').length ?? 0,
    ohne: d?.zeilen.filter((z) => !z.erklaerung && z.gezahlt > 0).length ?? 0,
  }), [d]);

  const schliessen = () => { setOffen(null); if (such.get('person')) { such.delete('person'); setSuch(such, { replace: true }); } };

  async function sichern() {
    const e = erfassen!;
    const body = { adrnr: e.adrnr, art: e.art, datum: e.datum, betrag: zahl(e.betrag), text: e.text };
    try {
      if (e.id) await api.put(`${P}/zahlungen/${e.id}`, body); else await api.post(`${P}/zahlungen`, body);
      toast(e.id ? 'Auszahlung geändert' : 'Auszahlung erfasst');
      setErfassen(null);
      const j = Number(e.datum.slice(0, 4));
      if (j !== jahr) setJahr(j); else laden();
    } catch (err) { setError((err as Error).message); }
  }

  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Person', accessor: 'name', minWidth: 180 },
    { Header: 'Pauschale', accessor: 'art_text', width: 190 },
    { Header: 'Gezahlt', accessor: 'gezahlt', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Anderswo genutzt', accessor: 'anderweitig', width: 140, hAlign: 'End', Cell: ({ value }: Cell) => (value ? eur(value) : '–') },
    { Header: 'Noch frei', accessor: 'rest', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Genutzt', accessor: 'anteil', width: 170,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        const p = Math.round(z.anteil * 100);
        return (
          <FlexBox alignItems="Center" style={{ gap: '0.5rem', width: '100%' }}>
            <ProgressIndicator value={Math.min(100, p)} hideValue valueState={STAND[z.stand].state} style={{ flex: 1 }} />
            <Text style={{ width: '3rem', textAlign: 'end' }}>{p} %</Text>
          </FlexBox>
        );
      } },
    { Header: 'Stand', accessor: 'stand', width: 130, Cell: ({ value }: Cell) => <ObjectStatus state={STAND[value as Stand].state}>{STAND[value as Stand].text}</ObjectStatus> },
    { Header: 'Erklärung', id: 'erklaerung', width: 130,
      accessor: (r: Record<string, any>) => (r.erklaerung ? (r.erklaerung.eingang ? dat(r.erklaerung.eingang) : 'liegt vor') : 'fehlt'),
      Cell: ({ value }: Cell) => <ObjectStatus state={value === 'fehlt' ? 'Critical' : 'None'}>{value}</ObjectStatus> },
  ];

  return (
    <AppPage title="Übungsleiter- und Ehrenamtspauschale"
             subtitle="Wer hat im Jahr wie viel bekommen – und wie viel ist noch steuerfrei (§ 3 Nr. 26 und 26a EStG)"
             actions={<>
               {darf && <Button design="Emphasized" icon="add" onClick={() => setErfassen({ adrnr: '', art: 'EA', datum: heute(), betrag: '', text: '' })}>Auszahlung erfassen</Button>}
               <Button design="Transparent" icon="action-settings" onClick={() => setGrenzenOffen(true)}>Freibeträge</Button>
             </>}
             header={(
               <Filters>
                 <Filter label="Jahr der Zahlung" width="9rem">
                   <Select style={{ width: '100%' }} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
                     {Array.from({ length: 6 }, (_x, i) => dieses - i).map((j) => <Option key={j} data-j={j} selected={j === jahr}>{j}</Option>)}
                   </Select>
                 </Filter>
                 <HeaderKpi label="Freibetrag Übungsleiter" value={d ? eur(d.grenzen.UL) : '–'} />
                 <HeaderKpi label="Freibetrag Ehrenamt" value={d ? eur(d.grenzen.EA) : '–'} />
                 <HeaderKpi label="Überschritten" value={zaehl.ueber} state={zaehl.ueber ? 'Negative' : 'None'} />
                 <HeaderKpi label="Bald erreicht" value={zaehl.bald} state={zaehl.bald ? 'Critical' : 'None'} />
                 <HeaderKpi label="Erklärung fehlt" value={zaehl.ohne} state={zaehl.ohne ? 'Critical' : 'None'} />
               </Filters>
             )}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.75rem' }}>
        Gezählt wird nach dem Tag der Zahlung: bezahlte Zeitnachweise Jugendtraining als Übungsleiterpauschale und hier erfasste Auszahlungen.
        Der Freibetrag gilt je Person für alle Vereine zusammen – darum die Erklärung, wie viel davon schon anderswo genutzt wird.
      </Text>
      <ResponsiveTable minRows={1} columns={spalten} data={d?.zeilen ?? []} loading={busy} sortable filterable
                       visibleRows={Math.min(Math.max(d?.zeilen.length ?? 1, 1), 18)}
                       noDataText={`Für ${jahr} gibt es noch keine Auszahlungen.`}
                       onRowClick={(e) => setOffen((e.detail.row.original as Zeile).key)} />

      {zeile && (
        <PersonDialog zeile={zeile} jahr={jahr} darf={darf} onClose={schliessen} onFehler={setError}
                      onGeaendert={() => laden()} onBearbeiten={(z) => setErfassen({ id: z.id!, adrnr: zeile.adrnr, art: zeile.art, datum: z.datum, betrag: betragFeld(z.betrag), text: z.text })}
                      onLoeschen={setLoeschen}
                      onNeu={() => setErfassen({ adrnr: zeile.adrnr, art: zeile.art, datum: heute(), betrag: '', text: '' })} />
      )}

      <Dialog open={!!erfassen} headerText={erfassen?.id ? 'Auszahlung ändern' : 'Auszahlung erfassen'} style={{ width: DIALOG_BREITE.M }}
              onClose={() => setErfassen(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={!erfassen?.adrnr || !(zahl(erfassen?.betrag ?? '') > 0)} onClick={sichern}>Sichern</Button>
                <Button onClick={() => setErfassen(null)}>Abbrechen</Button>
              </>} />}>
        {erfassen && (
          <FormGrid>
            <FieldBox label="Person" required wide>
              <AuswahlBox eintraege={personen} wert={erfassen.adrnr} leerErlaubt={false} placeholder="Name eingeben …" max={200} style={{ width: '100%' }}
                          onWaehle={(k) => setErfassen({ ...erfassen, adrnr: k ?? '' })} />
            </FieldBox>
            <FieldBox label="Pauschale" required>
              <Select style={{ width: '100%' }} onChange={(e) => setErfassen({ ...erfassen, art: (e.detail.selectedOption as HTMLElement).dataset.a as Art })}>
                {(Object.keys(ARTEN) as Art[]).map((a) => <Option key={a} data-a={a} selected={a === erfassen.art}>{ARTEN[a]}</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Tag der Zahlung" required>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={erfassen.datum} style={{ width: '100%' }}
                          onChange={(e) => setErfassen({ ...erfassen, datum: e.detail.value || heute() })} />
            </FieldBox>
            <FieldBox label="Betrag in €" required>
              <Input value={erfassen.betrag} style={{ width: '100%' }} onInput={(e) => setErfassen({ ...erfassen, betrag: e.target.value })} />
            </FieldBox>
            <TextField label="Wofür (z. B. Platzwart April–Juni)" value={erfassen.text} wide onChange={(v) => setErfassen({ ...erfassen, text: v })} />
          </FormGrid>
        )}
      </Dialog>

      <ConfirmDialog open={!!loeschen} danger title="Auszahlung löschen"
                     text={loeschen ? `Auszahlung vom ${dat(loeschen.datum)} über ${eur(loeschen.betrag)} löschen? Sie zählt danach nicht mehr zur Pauschale.` : ''}
                     confirmText="Löschen" onCancel={() => setLoeschen(null)}
                     onConfirm={async () => {
                       const z = loeschen!;
                       setLoeschen(null);
                       try { await api.del(`${P}/zahlungen/${z.id}`); toast('Auszahlung gelöscht'); laden(); } catch (e) { setError((e as Error).message); }
                     }} />

      <GrenzenDialog open={grenzenOffen} darf={darf} onClose={() => { setGrenzenOffen(false); laden(); }} />
    </AppPage>
  );
}

/** Eine Person und Pauschale: Zahlungen des Jahres, Erklärung, Rest */
function PersonDialog({ zeile, jahr, darf, onClose, onGeaendert, onBearbeiten, onLoeschen, onNeu, onFehler }: {
  zeile: Zeile; jahr: number; darf: boolean; onClose: () => void; onGeaendert: () => void; onFehler: (t: string) => void;
  onBearbeiten: (z: Zahlung) => void; onLoeschen: (z: Zahlung) => void; onNeu: () => void;
}) {
  const [e, setE] = useState({ anderweitig: betragFeld(zeile.erklaerung?.anderweitig ?? 0), eingang: zeile.erklaerung?.eingang ?? '', bemerkung: zeile.erklaerung?.bemerkung ?? '' });
  useEffect(() => {
    setE({ anderweitig: betragFeld(zeile.erklaerung?.anderweitig ?? 0), eingang: zeile.erklaerung?.eingang ?? '', bemerkung: zeile.erklaerung?.bemerkung ?? '' });
  }, [zeile.key, zeile.erklaerung]);

  async function erklaerungSichern() {
    try {
      await api.put(`${P}/erklaerung`, { adrnr: zeile.adrnr, jahr, art: zeile.art, anderweitig: zahl(e.anderweitig) || 0, eingang: e.eingang || null, bemerkung: e.bemerkung });
      toast('Erklärung gesichert');
      onGeaendert();
    } catch (err) { onFehler((err as Error).message); }
  }

  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Tag der Zahlung', accessor: 'datum', width: 130, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Wofür', accessor: 'text', minWidth: 200 },
    { Header: 'Herkunft', accessor: (r: Record<string, any>) => (r.quelle === 'JT' ? 'Zeitnachweis Jugendtraining' : `erfasst von ${r.erfasst_von ?? '?'}`), id: 'quelle', width: 220 },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    ...(darf ? [{
      Header: '', id: 'aktion', width: 100, disableSortBy: true,
      Cell: ({ row }: Cell) => ((row.original as Zahlung).quelle === 'HAND' ? (
        <FlexBox style={{ gap: '0.25rem' }}>
          <Button design="Transparent" icon="edit" tooltip="Ändern" onClick={() => onBearbeiten(row.original as Zahlung)} />
          <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => onLoeschen(row.original as Zahlung)} />
        </FlexBox>
      ) : null),
    }] : []),
  ];

  return (
    <Dialog open headerText={`${zeile.name} – ${zeile.art_text} ${jahr}`} style={{ width: DIALOG_BREITE.XL }} onClose={onClose}
            footer={<FussLeiste startContent={<ChangeHistoryButton objectType="PAUSCHALE_ERKLAERUNG" objectKey={`${zeile.adrnr}/${jahr}/${zeile.art}`} />}
                                endContent={<>
                                  {darf && <Button icon="add" onClick={onNeu}>Auszahlung erfassen</Button>}
                                  <Button onClick={onClose}>Schließen</Button>
                                </>} />}>
      <MessageStrip design={zeile.stand === 'UEBER' ? 'Negative' : zeile.stand === 'BALD' ? 'Critical' : 'Positive'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Freibetrag {eur(zeile.grenze)}{zeile.anderweitig ? `, davon anderswo genutzt ${eur(zeile.anderweitig)}` : ''} · im Verein gezahlt {eur(zeile.gezahlt)} · {zeile.hinweis}
      </MessageStrip>
      <Section title="Zahlungen" count={zeile.zahlungen.length} flush>
        <ResponsiveTable minRows={1} columns={spalten} data={zeile.zahlungen} visibleRows={Math.min(Math.max(zeile.zahlungen.length, 1), 8)} noDataText="Keine Zahlungen in diesem Jahr" />
      </Section>
      <Section title="Erklärung der Person">
        <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
          Die Person erklärt schriftlich, ob und in welcher Höhe sie die {zeile.art_text} {jahr} schon bei einem anderen Verein oder Arbeitgeber nutzt.
          Den Vordruck legst du wie jeden Beleg in Paperless ab.
        </Text>
        <FormGrid>
          <FieldBox label="Anderswo genutzt (€)">
            <Input value={e.anderweitig} readonly={!darf} style={{ width: '100%' }} onInput={(x) => setE({ ...e, anderweitig: x.target.value })} />
          </FieldBox>
          <FieldBox label="Erklärung eingegangen am">
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={e.eingang} readonly={!darf} style={{ width: '100%' }}
                        onChange={(x) => setE({ ...e, eingang: x.detail.value })} />
          </FieldBox>
          <TextField label="Bemerkung" value={e.bemerkung} readonly={!darf} wide onChange={(v) => setE({ ...e, bemerkung: v })} />
        </FormGrid>
        {darf && <FlexBox justifyContent="End" style={{ marginTop: '0.5rem' }}><Button icon="save" onClick={erklaerungSichern}>Erklärung sichern</Button></FlexBox>}
      </Section>
    </Dialog>
  );
}

/** Freibeträge je Jahr (Gesetzesstand; seit 2026: 3.300 € und 960 €) */
function GrenzenDialog({ open, darf, onClose }: { open: boolean; darf: boolean; onClose: () => void }) {
  const [g, setG] = useState<Grenze[]>([]);
  const [neu, setNeu] = useState({ jahr: String(new Date().getFullYear() + 1), ul: '', ea: '' });
  const laden = () => api.get<Grenze[]>(`${P}/grenzen`).then(setG, () => undefined);
  useEffect(() => { if (open) laden(); }, [open]);
  async function sichern(x: Grenze) {
    try { await api.put(`${P}/grenzen`, x); toast(`Freibeträge ${x.jahr} gesichert`); laden(); } catch (e) { toast((e as Error).message); }
  }
  return (
    <Dialog open={open} headerText="Freibeträge je Jahr" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Ohne Eintrag gilt das letzte frühere Jahr. Ändert der Gesetzgeber die Beträge, trägst du das neue Jahr hier ein.
      </Text>
      {g.slice().reverse().map((x) => (
        <FlexBox key={x.jahr} alignItems="Center" style={{ gap: '0.5rem', marginBottom: '0.25rem' }}>
          <Text style={{ width: '3.5rem' }}>{x.jahr}</Text>
          <Text style={{ flex: 1 }}>Übungsleiter {eur(x.uebungsleiter)} · Ehrenamt {eur(x.ehrenamt)}</Text>
        </FlexBox>
      ))}
      {darf && (
        <FlexBox alignItems="End" wrap="Wrap" style={{ gap: '0.5rem', marginTop: '0.75rem' }}>
          <FieldBox label="Jahr"><Input value={neu.jahr} style={{ width: '5rem' }} onInput={(e) => setNeu({ ...neu, jahr: e.target.value })} /></FieldBox>
          <FieldBox label="Übungsleiter €"><Input value={neu.ul} style={{ width: '7rem' }} onInput={(e) => setNeu({ ...neu, ul: e.target.value })} /></FieldBox>
          <FieldBox label="Ehrenamt €"><Input value={neu.ea} style={{ width: '7rem' }} onInput={(e) => setNeu({ ...neu, ea: e.target.value })} /></FieldBox>
          <Button icon="save" disabled={!neu.ul || !neu.ea} onClick={() => sichern({ jahr: Number(neu.jahr), uebungsleiter: zahl(neu.ul), ehrenamt: zahl(neu.ea) })}>Sichern</Button>
        </FlexBox>
      )}
    </Dialog>
  );
}
