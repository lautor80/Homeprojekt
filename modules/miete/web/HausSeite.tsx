import { useCallback, type ComponentType } from 'react';
import { Button, IllustratedMessage } from '@ui5/webcomponents-react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { BereichsSeite } from '@core/components/BereichsSeite';
import { nachSeite } from '@core/nachladen';
import { useCan } from '@core/session';
import { Nachladen } from '@core/shell/SeitenRahmen';
import { alteAdresse, appPfad, bereichWaehlen, einstellungenFuer, hausEinstieg, hausPfad, reiterFuer } from './bereiche';
import { HausRahmen, hausText, useHaeuser, zuletztGewaehlt } from './haus';

const HausUeberblick = nachSeite(() => import('./Uebersicht'), 'HausUeberblick');
const JahrInZahlen = nachSeite(() => import('./Uebersicht'), 'JahrInZahlen');
const Einnahmen = nachSeite(() => import('./Einnahmen'), 'Einnahmen');
const LaufendeKosten = nachSeite(() => import('./Kosten'), 'LaufendeKosten');
const ZaehlerSeite = nachSeite(() => import('./Zaehler'), 'ZaehlerSeite');
const ZaehlerAuswerten = nachSeite(() => import('./ZaehlerAuswerten'), 'ZaehlerAuswerten');
const VersorgungSeite = nachSeite(() => import('./Versorgung'), 'VersorgungSeite');
const BalkonkraftwerkSeite = nachSeite(() => import('./Balkonkraftwerk'), 'BalkonkraftwerkSeite');
const Abrechnung = nachSeite(() => import('./Abrechnung'), 'Abrechnung');
const HausUndMieter = nachSeite(() => import('./HausUndMieter'), 'HausUndMieter');

/** Inhalt je Bereich (bereiche.ts) – die bisherigen Apps, eingebettet */
const INHALT: Record<string, ComponentType> = {
  ueberblick: HausUeberblick, zahlen: JahrInZahlen, zaehler: ZaehlerSeite, auswertung: ZaehlerAuswerten, balkonkraftwerk: BalkonkraftwerkSeite, kosten: LaufendeKosten, wiederkehrend: LaufendeKosten,
  versorgung: VersorgungSeite, mieter: HausUndMieter, einnahmen: Einnahmen, abrechnung: Abrechnung, haus: HausUndMieter, wohnungen: HausUndMieter, kostenarten: HausUndMieter,
};

/** Ein Haus mit allem, was dazugehört: /miete/h/<Haus>/<Bereich> */
export function HausSeite() {
  const { haus: id, bereich } = useParams();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const can = useCan();
  const { haeuser, neuLaden } = useHaeuser();
  const oeffnen = useCallback((h: number, b?: string) => navigate(hausPfad(h, b)), [navigate]);
  const nachladen = useCallback(async (waehlen?: number) => { await neuLaden(); if (waehlen) oeffnen(waehlen, 'haus'); }, [neuLaden, oeffnen]);
  if (!haeuser) return null;
  // Mieter kennen nur ihre eigenen Seiten – eine Hausadresse führt dorthin
  if (!hausEinstieg(can)) return <Navigate to={`${appPfad(pathname) ?? '/'}?haus=${Number(id)}`} replace />;
  const haus = haeuser.find((h) => h.id === Number(id));
  // gelöscht oder kein Zugriff (mehr)
  if (!haus) return <IllustratedMessage name="NoData" titleText="Haus nicht gefunden" subtitleText="Das Haus gibt es nicht mehr, oder du hast keinen Zugriff darauf.">
    <Button onClick={() => navigate('/')}>Zur Startseite</Button>
  </IllustratedMessage>;
  const teil = bereichWaehlen(bereich ?? 'ueberblick', can, haus);
  if (!teil) return <IllustratedMessage name="UnableToLoad" titleText="Keine Berechtigung" subtitleText="Für dieses Haus fehlt dir die Berechtigung." />;
  if (teil !== (bereich ?? 'ueberblick')) return <Navigate to={`${hausPfad(haus.id, teil)}${search}`} replace />;
  const reiter = reiterFuer(can, haus);
  const einst = einstellungenFuer(can, haus);
  const inEinst = !!einst?.teile.some((t) => t.key === teil);
  const Inhalt = INHALT[teil];
  return (
    <HausRahmen haus={haus} haeuser={haeuser} wechseln={(h) => oeffnen(h, teil)} neuLaden={nachladen} teil={teil}>
      <BereichsSeite titel={haus.bezeichnung} aktiv={teil} onBereich={(b) => oeffnen(haus.id, b)} reiter={reiter}
        teile={(inEinst ? einst : reiter.find((r) => r.teile.some((t) => t.key === teil)))?.teile ?? []} ueberschrift={inEinst ? 'Einstellungen' : undefined}
        zurueck={can('miete.uebersicht:display') && haeuser.length > 1 ? { text: 'Alle Häuser', onClick: () => navigate('/miete/uebersicht') } : undefined}
        wechsel={{ tooltip: 'Anderes Haus öffnen', aktiv: haus.id, onWahl: (h) => oeffnen(h, teil), liste: haeuser.map((h) => ({ id: h.id, text: hausText(h), icon: h.nutzung === 'eigen' ? 'home' : 'building' })) }}
        aktionen={einst && <Button icon="action-settings" design={inEinst ? 'Emphasized' : 'Transparent'} tooltip={`Einstellungen: ${haus.bezeichnung}`} accessibleName="Einstellungen des Hauses" onClick={() => oeffnen(haus.id, inEinst ? undefined : 'haus')} />}>
        <Nachladen><Inhalt key={`${haus.id}/${teil}`} /></Nachladen>
      </BereichsSeite>
    </HausRahmen>
  );
}

/**
 * Bisherige Adresse einer App (Push-Nachrichten, Arbeitsvorrat, Lesezeichen, QR-Codes): führt in den Bereich des Hauses. Ohne
 * `?haus=` gilt das zuletzt geöffnete. Mieter und wer nur Zählerstände erfasst, bleiben auf der eigenständigen Seite.
 */
function weiterleitung(Seite: ComponentType) {
  return function AlteAdresse() {
    const can = useCan();
    const { pathname, search } = useLocation();
    const { haeuser } = useHaeuser();
    const ziel = alteAdresse(pathname, search);
    if (!hausEinstieg(can) || !ziel || (ziel.bereich === 'zaehler' && !can('miete.zaehler:display'))) return <Seite />;
    if (!haeuser) return null;
    // „Alle Häuser“ hat nur Sinn mit mehreren
    if (pathname === '/miete/uebersicht' && ziel.bereich === 'ueberblick' && haeuser.length !== 1) return <Seite />;
    const h = haeuser.find((x) => x.id === (ziel.haus ?? zuletztGewaehlt())) ?? haeuser[0];
    return h ? <Navigate to={`${hausPfad(h.id, ziel.bereich)}${ziel.rest}`} replace /> : <Seite />;
  };
}
export const UebersichtAdresse = weiterleitung(nachSeite(() => import('./Uebersicht'), 'Uebersicht'));
export const EinnahmenAdresse = weiterleitung(Einnahmen);
export const KostenAdresse = weiterleitung(LaufendeKosten);
export const ZaehlerAdresse = weiterleitung(ZaehlerSeite);
export const VersorgungAdresse = weiterleitung(VersorgungSeite);
export const BalkonkraftwerkAdresse = weiterleitung(BalkonkraftwerkSeite);
export const AbrechnungAdresse = weiterleitung(Abrechnung);
export const HausUndMieterAdresse = weiterleitung(HausUndMieter);
