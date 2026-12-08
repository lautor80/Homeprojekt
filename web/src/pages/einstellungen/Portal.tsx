import { useEffect, useState } from 'react';
import { Button, Input, MessageStrip, Option, Panel, Select, Switch, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '../../components/DialogFuss';
import { api } from '../../api';
import { useLoad } from '../../components/useLoad';
import { FieldBox, FormGrid, TextField } from '../../components/FormFields';
import { ChangeHistoryButton } from '../../components/ChangeHistory';
import { useCan, useFunktion, useSession } from '../../session';
import { enabledModules } from '../../modules';
import { logoVerwendungen } from '../../einstellungen';
import { applyBranding } from '../../branding';
import { toast } from '../../toast';
import { SperrHinweis, useSperre } from '../../sperre';
import { AblageFlaeche } from '../../ablage';
import { Nachladen } from '../../shell/SeitenRahmen';
import { heute } from '../../datum';
import {
  BILDER, SAISONS, SAISON_NAME, SAISON_VORGABE, auftritt, saisonEinstellung, tagAnzeige, tagAusEingabe, type SaisonEinstellung,
} from '../../saison';
import { dateiLesen } from '../../datei';

/**
 * Kapitel „Portal“ der App Einstellungen (#232, E1): Allgemein (Name, Anschrift, Portal-Adresse) und Erscheinungsbild
 * (Akzentfarbe, Logo der Oberfläche). Jedes Kapitel sichert nur seine eigenen Schlüssel und sperrt nur diese.
 */
type S = Record<string, string | null>;

const readAsDataUrl = dateiLesen;

/** Laden, Sperren und Sichern einer festen Liste von Einstellungen */
function useEinstellungen(schluessel: readonly string[], wert: (s: S) => Record<string, string | null | undefined>) {
  const { reload } = useSession();
  const loaded = useLoad(() => api.get<S>('/api/settings'));
  const [s, setS] = useState<S>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (loaded.data) setS(loaded.data); }, [loaded.data]);
  // eslint-disable-next-line react-hooks/rules-of-hooks -- feste Liste, Reihenfolge stabil
  const sperren = schluessel.map((k) => useSperre('SETTING', k, true, { bezeichnung: 'Einstellungen' }));
  const sperre = sperren.find((x) => !x.eigen) ?? sperren[0];
  const darf = sperren.every((x) => x.eigen);
  const set = (k: string) => (v: string | null) => setS((alt) => ({ ...alt, [k]: v }));
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const saved = await api.put<S>('/api/settings', wert(s));
      setS(saved);
      applyBranding(saved);
      toast('Einstellungen gesichert');
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const kopf = (
    <>
      <SperrHinweis s={{ ...sperre, erneut: () => sperren.forEach((x) => x.erneut()) }} />
      {(error || loaded.error) && <MessageStrip design="Negative" style={{ marginBottom: '1rem' }}>{error ?? loaded.error}</MessageStrip>}
    </>
  );
  const fuss = (beleg: string) => (
    <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
      <ChangeHistoryButton objectType="SETTING" objectKey={beleg} />
      <Button design="Emphasized" loading={busy} disabled={!darf} onClick={save}>Sichern</Button>
    </>} />
  );
  return { s, set, setS, setError, kopf, fuss };
}

/** Portal › Allgemein */
export function PortalAllgemein() {
  // Die frühere „Anschrift (für Ausdrucke)“ ist entfallen (#232, E3): kein Ausdruck las sie – die Anschrift steht bei der
  // jeweiligen Anwendung (Verein und Bank, Firma und Bank). Ein gespeicherter Wert bleibt unberührt in core.settings.
  const e = useEinstellungen(['org.name', 'portal.url'], (s) => ({
    'org.name': s['org.name'] ?? '', 'portal.url': s['portal.url'] ?? '',
  }));
  const an = useFunktion();
  return (
    <>
      {e.kopf}
      {!an('core.sicherheit.csp') && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '1rem' }}>
          Die Content-Security-Policy ist abgeschaltet – der Schutz des Browsers gegen eingeschleuste Skripte fehlt. Einschalten unter
          Administration → Einstellungen → Funktionen („Content-Security-Policy“).
        </MessageStrip>
      )}
      <Panel headerText="Organisation" fixed>
        <FormGrid>
          <TextField label="Name" required value={e.s['org.name']} onChange={e.set('org.name')} />
        </FormGrid>
      </Panel>
      <Panel headerText="Portal" fixed style={{ marginTop: '1rem' }}>
        <FormGrid>
          <TextField label="Portal-Adresse (für Links in E-Mails)" value={e.s['portal.url']} onChange={e.set('portal.url')} placeholder="https://portal.tc-oberthal.de" />
        </FormGrid>
        <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
          Angeschlossene Systeme (Paperless, n8n) werden unter Administration → Schnittstellen gepflegt.
        </Text>
      </Panel>
      {e.fuss('org.name')}
    </>
  );
}

/**
 * Portal › Erscheinungsbild: Akzentfarbe und alle Logos an einer Stelle (#232, E2) – das Logo der Oberfläche und die Logos
 * der Anwendungen (WebModule.logos). Jeder Block sichert für sich; man sieht die Blöcke, die man pflegen darf.
 */
export function PortalErscheinungsbild() {
  const { me } = useSession();
  const can = useCan();
  const logos = logoVerwendungen(enabledModules(me.modules), can);
  return (
    <>
      {can('core.settings:edit') && <PortalOberflaeche />}
      {can('core.settings:edit') && <PortalSaison />}
      {logos.map(({ modul, name, logo }) => {
        const Formular = logo.component;
        return <Panel key={`${modul}.${logo.id}`} headerText={`Logo ${name}: ${logo.text}`} fixed style={{ marginTop: '1rem' }}><Nachladen><Formular /></Nachladen></Panel>;
      })}
    </>
  );
}

function PortalOberflaeche() {
  const e = useEinstellungen(['org.color', 'org.logo'], (s) => ({ 'org.color': s['org.color'] || undefined, 'org.logo': s['org.logo'] || null }));
  async function onLogo(files: FileList | File[] | null) {
    const file = files?.[0];
    if (!file) return;
    if (file.size > 300_000) return e.setError('Logo ist zu groß (max. 300 KB).');
    e.set('org.logo')(await readAsDataUrl(file));
  }
  return (
    <>
      {e.kopf}
      <Panel headerText="Oberfläche des Portals" fixed>
        <FormGrid>
          <FieldBox label="Akzentfarbe">
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input type="color" value={e.s['org.color'] || '#0a6ed1'} onChange={(ev) => e.set('org.color')(ev.target.value)}
                     style={{ width: 44, height: 32, border: 'none', background: 'none' }} />
              <Input value={e.s['org.color'] ?? ''} placeholder="#0a6ed1" onInput={(ev) => e.set('org.color')(ev.target.value)} />
            </div>
          </FieldBox>
          <FieldBox label="Logo der Oberfläche (PNG/JPEG/SVG, max. 300 KB)" wide>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {e.s['org.logo'] && <img src={e.s['org.logo']} alt="Logo" style={{ maxHeight: 64, maxWidth: 200 }} />}
              <div style={{ flex: 1, minWidth: '14rem', maxWidth: '28rem' }}>
                <AblageFlaeche ziel={{ titel: 'Logo', annehmen: (f) => { onLogo(f); } }} accept="image/png,image/jpeg,image/svg+xml" multiple={false}
                               groesse="Dot" titel="Logo hier ablegen" text="PNG, JPEG oder SVG hierher ziehen oder klicken zum Auswählen" />
              </div>
              {e.s['org.logo'] && <Button design="Transparent" icon="delete" onClick={() => e.set('org.logo')(null)}>Entfernen</Button>}
            </div>
          </FieldBox>
        </FormGrid>
      </Panel>
      {e.fuss('org.color')}
    </>
  );
}

/** Tag „1.12.“ – gespeichert als MM-TT; ungültige Eingaben bleiben stehen und werden rot markiert */
function TagFeld({ label, wert, onChange }: { label: string; wert: string; onChange: (t: string) => void }) {
  const [text, setText] = useState(tagAnzeige(wert));
  useEffect(() => { setText(tagAnzeige(wert)); }, [wert]);
  const ok = tagAusEingabe(text) !== null;
  return (
    <FieldBox label={label}>
      <Input value={text} placeholder="T.M." valueState={ok ? 'None' : 'Negative'} style={{ width: '100%' }}
             onInput={(e) => { setText(e.target.value); const t = tagAusEingabe(e.target.value); if (t) onChange(t); }} />
    </FieldBox>
  );
}

/**
 * Portal › Erscheinungsbild › Saisonale Gestaltung (web/src/saison.ts): an/aus, automatisch nach Datum oder fest,
 * Starttage und Grüße der Jahreszeiten, Zeiträume der Anlässe (Weihnachten überlagert den Winter).
 */
function PortalSaison() {
  const e = useEinstellungen(['portal.saison'], (s) => ({ 'portal.saison': s['portal.saison'] as never }));
  const w: SaisonEinstellung = saisonEinstellung(e.s['portal.saison']);
  const setze = (neu: Partial<SaisonEinstellung>) => e.set('portal.saison')({ ...w, ...neu } as never);
  const jetzt = auftritt(w, heute());
  const fest = [
    { id: '', text: 'Automatisch nach Datum' },
    ...SAISONS.map((s) => ({ id: s, text: SAISON_NAME[s] })),
    ...w.anlaesse.map((a) => ({ id: a.id, text: a.name })),
  ];
  return (
    <>
      {e.kopf}
      <Panel headerText="Saisonale Gestaltung" fixed style={{ marginTop: '1rem' }}>
        <Text style={{ display: 'block', marginBottom: '0.75rem', color: 'var(--sapContent_LabelColor)' }}>
          Dezente Akzente je Jahreszeit in der Kopfzeile und auf der Startseite. Anlässe wie Weihnachten überlagern die
          Jahreszeit in ihrem Zeitraum. Tabellen und Formulare bleiben unverändert.
          {jetzt ? ` Heute gilt: ${jetzt.anlass?.name ?? SAISON_NAME[jetzt.saison]}.` : ' Zurzeit ausgeschaltet.'}
        </Text>
        <FormGrid>
          <FieldBox label="Saisonale Gestaltung">
            <Switch checked={w.an} onChange={(ev) => setze({ an: ev.target.checked })} accessibleName="Saisonale Gestaltung" />
          </FieldBox>
          <FieldBox label="Zeitraum">
            <Select style={{ width: '100%' }} disabled={!w.an}
                    onChange={(ev) => setze({ fest: (ev.detail.selectedOption as HTMLElement).dataset.id ?? '' })}>
              {fest.map((f) => <Option key={f.id} data-id={f.id} selected={f.id === w.fest}>{f.text}</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="Bewegung (fallender Schnee, Blätter)">
            <Switch checked={w.bewegung} disabled={!w.an} onChange={(ev) => setze({ bewegung: ev.target.checked })} accessibleName="Bewegung" />
          </FieldBox>
          <FieldBox label={`Bildwechsel (${BILDER} Motive je Zeitraum) alle … Tage`}>
            <Input type="Number" value={String(w.wechsel)} disabled={!w.an} style={{ width: '100%' }}
                   onInput={(ev) => { const n = Number(ev.target.value); if (Number.isInteger(n) && n >= 1 && n <= 30) setze({ wechsel: n }); }} />
          </FieldBox>
        </FormGrid>
        <h4 style={{ margin: '1.25rem 0 0.5rem' }}>Jahreszeiten</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(24rem, 100%), 1fr))', gap: '0.75rem 1.5rem' }}>
          {SAISONS.map((s) => (
            <div key={s} style={{ display: 'grid', gridTemplateColumns: '7rem 1fr', gap: '0.75rem' }}>
              <TagFeld label={`${SAISON_NAME[s]} ab`} wert={w.saisons[s].start}
                       onChange={(t) => setze({ saisons: { ...w.saisons, [s]: { ...w.saisons[s], start: t } } })} />
              <TextField label="Gruß" value={w.saisons[s].gruss}
                         onChange={(g) => setze({ saisons: { ...w.saisons, [s]: { ...w.saisons[s], gruss: g } } })} />
            </div>
          ))}
        </div>
        <h4 style={{ margin: '1.25rem 0 0.5rem' }}>Anlässe</h4>
        <FormGrid columns={1}>
          {w.anlaesse.map((a, i) => {
            const aendern = (neu: Partial<typeof a>) => setze({ anlaesse: w.anlaesse.map((x, k) => (k === i ? { ...x, ...neu } : x)) });
            return (
              <div key={a.id} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(7rem, max-content)) minmax(14rem, 1fr)', gap: '0.75rem', alignItems: 'end' }}>
                <FieldBox label={a.name}>
                  <Switch checked={a.an} onChange={(ev) => aendern({ an: ev.target.checked })} accessibleName={a.name} />
                </FieldBox>
                <TagFeld label="von" wert={a.von} onChange={(t) => aendern({ von: t })} />
                <TagFeld label="bis" wert={a.bis} onChange={(t) => aendern({ bis: t })} />
                <TextField label="Gruß" value={a.gruss} onChange={(g) => aendern({ gruss: g })} />
              </div>
            );
          })}
        </FormGrid>
        <Button design="Transparent" icon="reset" style={{ marginTop: '0.75rem' }}
                onClick={() => e.set('portal.saison')(SAISON_VORGABE as never)}>Vorgaben übernehmen</Button>
      </Panel>
      {e.fuss('portal.saison')}
    </>
  );
}
