import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, Icon, Input, type InputDomRef, Menu, MenuItem } from '@ui5/webcomponents-react';
import type { HomeTile, NavEntry } from '../platform';
import { Tile, type TileStern } from './Tile';
import { einstellung, einstellungSetzen, useEinstellung } from '../benutzerEinstellungen';
import {
  alsBehaelter, anordnen, ausOrdner, behaelterSetzen, einblenden, imOrdnerSetzen, ordnerAufloesen, ordnerNameVorschlag,
  ordnerUmbenennen, schluessel, setzenBei, zusammenlegen, ORDNERNAME_MAX, type Anordnung, type Element as KElement,
} from '../anordnung-regel';
import { toast } from '../toast';

/**
 * Kacheln der Startseite selbst anordnen (Wunsch Torsten 16.12.2026) – ohne Bearbeiten-Knopf, alles per Drag & Drop:
 *  - Kachel ziehen (Maus: ab 8 px Bewegung, sonst ist es ein Klick; Handy: lange drücken, dann wackeln alle Kacheln)
 *  - auf eine andere Kachel fallen lassen → Ordner (Name gleich eingeben), auf einen Ordner → hinein, dazwischen → verschieben
 *  - Ordner antippen → Fenster mit den Apps; Kachel hinausziehen nimmt sie heraus
 *  - Rechtsklick / Kontextmenü-Taste (auch Tastatur): Nach vorn/hinten, In Ordner, Ausblenden, Ordner auflösen
 *  - jede Änderung mit „Rückgängig“; gespeichert als persönliche Einstellung `startseite.anordnung` (alle Geräte)
 * Regeln ohne Oberfläche: anordnung-regel.ts.
 */

type Wo = 'vor' | 'nach' | 'ordner' | 'heraus';
export interface ZiehZiel { behaelter: string; schluessel: string | null; wo: Wo }
interface ZiehInfo { behaelter: string; schluessel: string; text: string; icon: string; ordner?: string; fallen: (z: ZiehZiel | null) => void }
interface Ziehen extends ZiehInfo { x: number; y: number; ziel: ZiehZiel | null }

interface Kontext {
  ziehen: Ziehen | null;
  wackeln: boolean;
  setWackeln: (w: boolean) => void;
  beginnen: (ev: React.PointerEvent, info: ZiehInfo) => void;
  /** true, wenn der Klick zu einem Ziehen bzw. langen Drücken gehörte (einmal abfragen) */
  verbraucht: () => boolean;
  letzteZeigerArt: () => string;
}
const ZiehKontext = createContext<Kontext | null>(null);
const useZiehen = () => useContext(ZiehKontext)!;

const MAUS_SCHWELLE = 8;
const HANDY_LANG_MS = 500;

/** Behälter-Kennung innerhalb eines Ordners (Fenster) */
const imOrdner = (behaelter: string, id: string) => `${behaelter}#${id}`;

function zielBestimmen(x: number, y: number, z: ZiehInfo): ZiehZiel | null {
  const el = document.elementFromPoint(x, y);
  const eigener = z.ordner ? imOrdner(z.behaelter, z.ordner) : z.behaelter;
  if (z.ordner) {
    const dlg = document.querySelector('.portal-ordner-dialog');
    const r = dlg?.getBoundingClientRect();
    if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return { behaelter: z.behaelter, schluessel: null, wo: 'heraus' };
  }
  const kachel = el?.closest<HTMLElement>('[data-zieh-schluessel]');
  if (kachel && kachel.dataset.ziehBehaelter === eigener) {
    const k = kachel.dataset.ziehSchluessel!;
    if (k === z.schluessel) return null;
    const r = kachel.getBoundingClientRect();
    const rx = (x - r.left) / r.width;
    const mitte = rx > 0.28 && rx < 0.72;
    if (!z.ordner && mitte && !z.schluessel.startsWith('ordner:')) return { behaelter: eigener, schluessel: k, wo: 'ordner' };
    return { behaelter: eigener, schluessel: k, wo: rx < 0.5 ? 'vor' : 'nach' };
  }
  const flaeche = el?.closest<HTMLElement>('[data-zieh-flaeche]');
  if (flaeche && flaeche.dataset.ziehFlaeche === eigener) return { behaelter: eigener, schluessel: null, wo: 'nach' };
  return null;
}

/** Rahmen der Startseite: Ziehen, Wackeln (Handy), Geist-Kachel unter dem Finger */
export function KachelZiehen({ children }: { children: ReactNode }) {
  const [ziehen, setZiehen] = useState<Ziehen | null>(null);
  const [wackeln, setWackeln] = useState(false);
  const zRef = useRef<Ziehen | null>(null);
  const wackelnRef = useRef(false);
  const verbrauchtRef = useRef(false);
  const zeigerArt = useRef('mouse');
  const aufraeumen = useRef<(() => void) | null>(null);
  wackelnRef.current = wackeln;

  const setzen = (z: Ziehen | null) => { zRef.current = z; setZiehen(z); };

  const beginnen = useCallback((ev: React.PointerEvent, info: ZiehInfo) => {
    zeigerArt.current = ev.pointerType;
    if (ev.button !== 0 || (ev.target as Element).closest('.portal-tile__stern, input, ui5-input')) return;
    aufraeumen.current?.();
    const touch = ev.pointerType !== 'mouse';
    const sx = ev.clientX; const sy = ev.clientY;
    let x = sx; let y = sy;
    let lang = false;
    const start = () => { verbrauchtRef.current = true; setzen({ ...info, x, y, ziel: null }); };
    const timer = touch && !wackelnRef.current ? window.setTimeout(() => {
      lang = true; verbrauchtRef.current = true; setWackeln(true);
      navigator.vibrate?.(20);
      start();
    }, HANDY_LANG_MS) : 0;
    const bewegen = (e: PointerEvent) => {
      x = e.clientX; y = e.clientY;
      const weg = Math.hypot(x - sx, y - sy);
      if (!zRef.current) {
        if (touch && !wackelnRef.current && !lang) { if (weg > 10) ende(); return; } // normales Wischen: rollen
        if (weg > (touch ? 4 : MAUS_SCHWELLE)) start();
        return;
      }
      setzen({ ...zRef.current, x, y, ziel: zielBestimmen(x, y, zRef.current) });
    };
    const loslassen = () => {
      const z = zRef.current;
      ende();
      // der Klick nach dem Loslassen gehört noch zum Ziehen; landet er woanders (oder gar nicht), gilt der nächste wieder
      window.setTimeout(() => { verbrauchtRef.current = false; }, 0);
      if (z) z.fallen(z.ziel);
    };
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape' && zRef.current) { e.preventDefault(); ende(); } };
    // solange gezogen wird, darf das Handy nicht rollen (touch-action greift nur ab Beginn der Berührung)
    const wischen = (e: TouchEvent) => { if (zRef.current || lang) e.preventDefault(); };
    const ende = () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', bewegen);
      window.removeEventListener('pointerup', loslassen);
      window.removeEventListener('pointercancel', ende);
      window.removeEventListener('keydown', taste, true);
      document.removeEventListener('touchmove', wischen);
      aufraeumen.current = null;
      setzen(null);
    };
    window.addEventListener('pointermove', bewegen);
    window.addEventListener('pointerup', loslassen);
    window.addEventListener('pointercancel', ende);
    window.addEventListener('keydown', taste, true);
    document.addEventListener('touchmove', wischen, { passive: false });
    aufraeumen.current = ende;
  }, []);

  useEffect(() => () => aufraeumen.current?.(), []);
  // Wackeln beenden: Tippen auf eine freie Fläche (nicht auf eine Kachel) oder „Fertig“
  useEffect(() => {
    if (!wackeln) return;
    const tippen = (e: PointerEvent) => { if (!(e.target as Element).closest?.('[data-zieh-schluessel], .portal-ordner-dialog, ui5-menu, .portal-anordnung-fertig')) setWackeln(false); };
    window.addEventListener('pointerdown', tippen);
    return () => window.removeEventListener('pointerdown', tippen);
  }, [wackeln]);

  const wert = useMemo<Kontext>(() => ({
    ziehen, wackeln, setWackeln, beginnen,
    verbraucht: () => { const v = verbrauchtRef.current; verbrauchtRef.current = false; return v; },
    letzteZeigerArt: () => zeigerArt.current,
  }), [ziehen, wackeln, beginnen]);

  return (
    <ZiehKontext.Provider value={wert}>
      <div className={`portal-anordnung${wackeln ? ' portal-anordnung--wackeln' : ''}${ziehen ? ' portal-anordnung--zieht' : ''}`}>
        {wackeln && (
          <Button className="portal-anordnung-fertig" design="Emphasized" icon="accept" onClick={() => setWackeln(false)}>Fertig</Button>
        )}
        {children}
      </div>
      {ziehen && (
        // eigene Ebene ganz oben (Popover), damit die Kachel auch über dem geöffneten Ordner (Dialog) zu sehen ist
        <div className="portal-zieh-geist" style={{ left: ziehen.x, top: ziehen.y }} aria-hidden popover="manual"
             ref={(el) => { if (el && !el.matches(':popover-open')) { try { el.showPopover(); } catch { /* ältere Browser: ohne eigene Ebene */ } } }}>
          <Icon name={ziehen.icon} /><span>{ziehen.text}</span>
          {ziehen.ziel?.wo === 'ordner' && <em>Loslassen = Ordner anlegen</em>}
          {ziehen.ziel?.wo === 'heraus' && <em>Loslassen = aus dem Ordner nehmen</em>}
        </div>
      )}
    </ZiehKontext.Provider>
  );
}

/* ------------------------------------------------------------------ Speichern mit Rückgängig */

function anordnungSpeichern(neu: Anordnung, meldung: string) {
  const alt = einstellung('startseite.anordnung');
  einstellungSetzen('startseite.anordnung', neu).catch((e) => toast((e as Error).message, 6000));
  rueckgaengigZeigen(meldung, () => einstellungSetzen('startseite.anordnung', alt).catch((e) => toast((e as Error).message, 6000)));
}

let rueckgaengigSetzen: ((r: { text: string; zurueck: () => void } | null) => void) | null = null;
function rueckgaengigZeigen(text: string, zurueck: () => void) { rueckgaengigSetzen?.({ text, zurueck }); }

/** Band unten: letzte Änderung mit „Rückgängig“ (8 Sekunden) */
export function AnordnungRueckgaengig() {
  const [r, setR] = useState<{ text: string; zurueck: () => void; nr: number } | null>(null);
  useEffect(() => {
    let nr = 0;
    rueckgaengigSetzen = (x) => setR(x ? { ...x, nr: ++nr } : null);
    return () => { rueckgaengigSetzen = null; };
  }, []);
  useEffect(() => {
    if (!r) return;
    const t = window.setTimeout(() => setR(null), 8000);
    return () => window.clearTimeout(t);
  }, [r]);
  if (!r) return null;
  return (
    <div className="portal-rueckgaengig" role="status">
      <span>{r.text}</span>
      <Button design="Transparent" onClick={() => { r.zurueck(); setR(null); }}>Rückgängig</Button>
    </div>
  );
}

/** Anordnung der ganzen Startseite zurücksetzen (mit Rückgängig) */
export function anordnungZuruecksetzen() {
  anordnungSpeichern({}, 'Startseite wieder in der Standardordnung');
}

/* ------------------------------------------------------------------ Behälter (eine Kachelgruppe) */

export interface FlaecheProps {
  /** Kennung des Behälters, z. B. „Favoriten“, „TC Oberthal“, „TC Oberthal/Finanzen“ */
  behaelter: string;
  /** Name der Gruppe (für den Namensvorschlag neuer Ordner) */
  gruppe: string;
  apps: NavEntry[];
  kachel: (e: NavEntry) => HomeTile;
  oeffnen: (e: NavEntry) => void;
  anker: (pfad: string) => string;
  stern: (pfad: string) => TileStern;
  zusatz?: (pfad: string) => string | undefined;
  /** eigene Darstellung einer App (z. B. breite Zusatzkachel „Claude-Verbrauch“), sonst normale Kachel */
  breit?: (pfad: string) => ReactNode | undefined;
  /** feste Zusatzkacheln hinter einer App – werden nicht mit angeordnet; liegt die App im Ordner, stehen sie am Ende */
  neben?: (pfad: string) => { pfad: string; node: ReactNode }[];
}

/** sichtbare Elemente eines Behälters (für Startseite und Seitenleiste) */
export function useBehaelter(behaelter: string, basis: string[]) {
  const a = useEinstellung('startseite.anordnung');
  return useMemo(() => anordnen(a[behaelter], basis), [a, behaelter, basis.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function KachelFlaeche({ behaelter, gruppe, apps, kachel, oeffnen, anker, stern, zusatz, breit, neben }: FlaecheProps) {
  const z = useZiehen();
  const basis = useMemo(() => apps.map((a) => a.path!), [apps]);
  const jePfad = useMemo(() => new Map(apps.map((a) => [a.path!, a])), [apps]);
  const { elemente, ausgeblendet } = useBehaelter(behaelter, basis);
  const [offen, setOffen] = useState<string | null>(null);
  const [benennen, setBenennen] = useState<string | null>(null);
  const [menue, setMenue] = useState<{ k: string; el: HTMLElement } | null>(null);

  const speichern = (l: KElement[], meldung: string, aus = ausgeblendet) => {
    const a = einstellung('startseite.anordnung');
    anordnungSpeichern(behaelterSetzen(a, behaelter, alsBehaelter(l, aus), basis), meldung);
  };
  const name = (k: string): string => {
    const e = elemente.find((x) => schluessel(x) === k);
    return e?.art === 'ordner' ? e.name : jePfad.get(k)?.text ?? k;
  };
  // im Wackelmodus (Handy) öffnet Antippen das Menü der Kachel statt der App – so geht auch Ausblenden ohne Maus
  const menueAn = (k: string) => {
    const el = document.querySelector<HTMLElement>(`[data-zieh-behaelter="${CSS.escape(behaelter)}"][data-zieh-schluessel="${CSS.escape(k)}"]`);
    if (el) setMenue({ k, el });
  };

  const fallen = (k: string) => (ziel: ZiehZiel | null) => {
    if (!ziel || ziel.behaelter !== behaelter) return;
    if (ziel.wo === 'ordner' && ziel.schluessel) {
      const r = zusammenlegen(elemente, k, ziel.schluessel, ordnerNameVorschlag(elemente, gruppe));
      if (!r) return;
      const neu = !ziel.schluessel.startsWith('ordner:');
      speichern(r.elemente, neu ? `Ordner angelegt aus „${name(ziel.schluessel)}“ und „${name(k)}“` : `„${name(k)}“ in den Ordner „${name(ziel.schluessel)}“ gelegt`);
      if (neu) setBenennen(r.ordner);
      return;
    }
    const l = ziel.schluessel ? setzenBei(elemente, k, ziel.schluessel, ziel.wo === 'vor' ? 'vor' : 'nach')
      : setzenBei(elemente, k, schluessel(elemente[elemente.length - 1]), 'nach');
    if (l.map(schluessel).join() !== elemente.map(schluessel).join()) speichern(l, `„${name(k)}“ verschoben`);
  };

  const zielKlasse = (k: string) => {
    const zz = z.ziehen;
    if (!zz) return '';
    if (zz.schluessel === k && zz.behaelter === behaelter && !zz.ordner) return ' portal-zieh--quelle';
    if (zz.ziel?.behaelter !== behaelter || zz.ziel.schluessel !== k) return '';
    return ` portal-zieh--${zz.ziel.wo}`;
  };

  const ordnerOffen = elemente.find((e) => e.art === 'ordner' && e.id === offen) as Extract<KElement, { art: 'ordner' }> | undefined;
  const menueAktion = (aktion: string) => {
    if (!menue) return;
    const k = menue.k;
    const i = elemente.findIndex((e) => schluessel(e) === k);
    if (aktion === 'vor' && i > 0) speichern(setzenBei(elemente, k, schluessel(elemente[i - 1]), 'vor'), `„${name(k)}“ nach vorn`);
    if (aktion === 'hinten' && i < elemente.length - 1) speichern(setzenBei(elemente, k, schluessel(elemente[i + 1]), 'nach'), `„${name(k)}“ nach hinten`);
    if (aktion === 'aus') speichern(elemente.filter((e) => schluessel(e) !== k), `„${name(k)}“ ausgeblendet`, [...ausgeblendet, k]);
    if (aktion === 'oeffnen') setOffen(k.slice(7));
    if (aktion === 'umbenennen') setBenennen(k.slice(7));
    if (aktion === 'aufloesen') speichern(ordnerAufloesen(elemente, k.slice(7)), `Ordner „${name(k)}“ aufgelöst`);
    if (aktion.startsWith('in:')) {
      const r = zusammenlegen(elemente, k, aktion.slice(3), ordnerNameVorschlag(elemente, gruppe));
      if (r) speichern(r.elemente, `„${name(k)}“ in den Ordner „${name(aktion.slice(3))}“ gelegt`);
    }
    if (aktion === 'neu' && i >= 0) {
      // neuer Ordner nur mit dieser Kachel ist leer nicht sinnvoll: mit der nächsten (bzw. vorigen) Kachel zusammenlegen
      const nachbar = elemente.slice(i + 1).concat(elemente.slice(0, i).reverse()).find((e) => e.art === 'app');
      if (!nachbar) return;
      const r = zusammenlegen(elemente, schluessel(nachbar), k, ordnerNameVorschlag(elemente, gruppe));
      if (r) { speichern(r.elemente, `Ordner angelegt aus „${name(k)}“ und „${name(schluessel(nachbar))}“`); setBenennen(r.ordner); }
    }
  };

  const kachelElement = (e: KElement) => {
    const k = schluessel(e);
    const gemeinsam = {
      className: `portal-zieh${zielKlasse(k)}`,
      'data-zieh-behaelter': behaelter,
      'data-zieh-schluessel': k,
      onContextMenu: (ev: React.MouseEvent<HTMLDivElement>) => {
        ev.preventDefault();
        if (z.letzteZeigerArt() === 'touch') return; // langes Drücken auf dem Handy: Wackeln statt Menü
        setMenue({ k, el: ev.currentTarget });
      },
    };
    if (e.art === 'app') {
      const n = jePfad.get(e.pfad)!;
      const t = kachel(n);
      const eigen = breit?.(e.pfad);
      if (eigen) {
        return (
          <div key={k} {...gemeinsam} onPointerDown={(ev) => z.beginnen(ev, { behaelter, schluessel: k, text: t.text, icon: t.icon, fallen: fallen(k) })}
               onClickCapture={(ev) => { if (z.verbraucht() || z.wackeln) { ev.stopPropagation(); ev.preventDefault(); if (z.wackeln) menueAn(k); } }}>
            {eigen}
          </div>
        );
      }
      return (
        <div key={k} {...gemeinsam} onPointerDown={(ev) => z.beginnen(ev, { behaelter, schluessel: k, text: t.text, icon: t.icon, fallen: fallen(k) })}>
          <Tile tile={t} anker={anker(e.pfad)} zusatz={zusatz?.(e.pfad)} stern={stern(e.pfad)}
                onOpen={() => { if (z.verbraucht()) return; if (z.wackeln) menueAn(k); else oeffnen(n); }} />
        </div>
      );
    }
    return (
      <div key={k} {...gemeinsam} onPointerDown={(ev) => benennen !== e.id && z.beginnen(ev, { behaelter, schluessel: k, text: e.name, icon: 'folder-blank', fallen: fallen(k) })}>
        <OrdnerKachel name={e.name} apps={e.apps.map((p) => jePfad.get(p)!).filter(Boolean)} kachel={kachel}
                      benennen={benennen === e.id}
                      onBenannt={(neu) => { setBenennen(null); if (neu && neu !== e.name) speichern(ordnerUmbenennen(elemente, e.id, neu), `Ordner heißt jetzt „${neu.trim()}“`); }}
                      onOpen={() => { if (!z.verbraucht()) setOffen(e.id); }} />
      </div>
    );
  };

  if (!elemente.length) return null;
  const obenAuf = new Set(elemente.flatMap((e) => (e.art === 'app' ? [e.pfad] : [])));
  const nebenAmEnde = apps.filter((a) => !obenAuf.has(a.path!)).flatMap((a) => neben?.(a.path!) ?? []);
  return (
    <>
      <div className="portal-tiles" data-zieh-flaeche={behaelter}>
        {elemente.flatMap((e) => [kachelElement(e), ...(e.art === 'app' ? neben?.(e.pfad) ?? [] : []).map((x) => <Fragment key={`neben:${x.pfad}`}>{x.node}</Fragment>)])}
        {nebenAmEnde.map((x) => <Fragment key={`neben:${x.pfad}`}>{x.node}</Fragment>)}
      </div>


      {menue && (
        <Menu open opener={menue.el} onClose={() => setMenue(null)} headerText={name(menue.k)}
              onItemClick={(ev) => { const a = (ev.detail.item as HTMLElement).dataset.aktion; if (a) menueAktion(a); setMenue(null); }}>
          {menue.k.startsWith('ordner:') && <MenuItem text="Öffnen" icon="open-folder" data-aktion="oeffnen" />}
          {menue.k.startsWith('ordner:') && <MenuItem text="Umbenennen" icon="edit" data-aktion="umbenennen" />}
          <MenuItem text="Nach vorn" icon="navigation-left-arrow" data-aktion="vor" disabled={elemente.findIndex((x) => schluessel(x) === menue.k) === 0} />
          <MenuItem text="Nach hinten" icon="navigation-right-arrow" data-aktion="hinten" disabled={elemente.findIndex((x) => schluessel(x) === menue.k) === elemente.length - 1} />
          {!menue.k.startsWith('ordner:') && (
            <MenuItem text="In Ordner legen" icon="folder-blank">
              {elemente.filter((x) => x.art === 'ordner').map((o) => (
                <MenuItem key={schluessel(o)} text={(o as { name: string }).name} data-aktion={`in:${schluessel(o)}`} />
              ))}
              <MenuItem text="Neuer Ordner (mit der nächsten Kachel)" icon="add-folder" data-aktion="neu" />
            </MenuItem>
          )}
          {menue.k.startsWith('ordner:') && <MenuItem text="Ordner auflösen" icon="decline" data-aktion="aufloesen" />}
          {!menue.k.startsWith('ordner:') && <MenuItem text="Ausblenden" icon="hide" data-aktion="aus" />}
        </Menu>
      )}

      {ordnerOffen && (
        <OrdnerDialog behaelter={behaelter} ordner={ordnerOffen} jePfad={jePfad} kachel={kachel} anker={anker} stern={stern}
                      onClose={() => setOffen(null)}
                      oeffnen={(n) => { setOffen(null); oeffnen(n); }}
                      umbenennen={(neu) => speichern(ordnerUmbenennen(elemente, ordnerOffen.id, neu), `Ordner heißt jetzt „${neu.trim()}“`)}
                      heraus={(p) => { speichern(ausOrdner(elemente, ordnerOffen.id, p), `„${jePfad.get(p)?.text}“ aus dem Ordner genommen`); if (ordnerOffen.apps.length <= 1) setOffen(null); }}
                      sortieren={(p, ziel, wo) => speichern(imOrdnerSetzen(elemente, ordnerOffen.id, p, ziel, wo), `„${jePfad.get(p)?.text}“ verschoben`)}
                      ausblendenApp={(p) => { speichern(ausOrdner(elemente, ordnerOffen.id, p).filter((x) => schluessel(x) !== p), `„${jePfad.get(p)?.text}“ ausgeblendet`, [...ausgeblendet, p]); if (ordnerOffen.apps.length <= 1) setOffen(null); }} />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ Ordner */

function OrdnerKachel({ name, apps, kachel, benennen, onBenannt, onOpen }: {
  name: string; apps: NavEntry[]; kachel: (e: NavEntry) => HomeTile; benennen: boolean; onBenannt: (name: string | null) => void; onOpen: () => void;
}) {
  // Name markieren, damit man gleich lostippt – nur einmal beim Öffnen: Als Ref-Funktion lief das bei jedem Neuzeichnen (z. B. wenn
  // Kennzahlen eintreffen), markierte das schon Getippte, und der nächste Buchstabe überschrieb es („Planung“ → „ng“)
  const feld = useRef<InputDomRef>(null);
  useEffect(() => {
    if (!benennen) return;
    const n = requestAnimationFrame(() => { feld.current?.focus(); (feld.current as unknown as { nativeInput?: HTMLInputElement } | null)?.nativeInput?.select(); });
    return () => cancelAnimationFrame(n);
  }, [benennen]);
  const inhalt = (
    <>
      <div className="portal-ordner__mini" aria-hidden>
        {apps.slice(0, 4).map((a) => <Icon key={a.path} name={kachel(a).icon} />)}
      </div>
      <div>
        {benennen ? (
          <Input className="portal-ordner__name-feld" value={name} maxlength={ORDNERNAME_MAX} accessibleName="Name des Ordners"
                 ref={feld}
                 onKeyDown={(e) => { if (e.key === 'Enter') onBenannt((e.target as unknown as { value: string }).value); if (e.key === 'Escape') onBenannt(null); }}
                 onChange={(e) => onBenannt((e.target as unknown as { value: string }).value)} />
        ) : (
          <div className="portal-tile__title">{name}</div>
        )}
        <div className="portal-ordner__anzahl">{apps.length} Apps</div>
      </div>
    </>
  );
  return benennen
    ? <div className="portal-tile portal-ordner">{inhalt}</div>
    : <button type="button" className="portal-tile portal-ordner" onClick={onOpen} aria-label={`Ordner ${name}, ${apps.length} Apps`}>{inhalt}</button>;
}

function OrdnerDialog({ behaelter, ordner, jePfad, kachel, anker, stern, onClose, oeffnen, umbenennen, heraus, sortieren, ausblendenApp }: {
  behaelter: string; ordner: Extract<KElement, { art: 'ordner' }>; jePfad: Map<string, NavEntry>; kachel: (e: NavEntry) => HomeTile;
  anker: (p: string) => string; stern: (p: string) => TileStern;
  onClose: () => void; oeffnen: (e: NavEntry) => void; umbenennen: (n: string) => void; heraus: (p: string) => void;
  sortieren: (p: string, ziel: string, wo: 'vor' | 'nach') => void; ausblendenApp: (p: string) => void;
}) {
  const z = useZiehen();
  const [menue, setMenue] = useState<{ p: string; el: HTMLElement } | null>(null);
  const eigener = imOrdner(behaelter, ordner.id);
  const fallen = (p: string) => (ziel: ZiehZiel | null) => {
    if (!ziel) return;
    if (ziel.wo === 'heraus') heraus(p);
    else if (ziel.schluessel && ziel.behaelter === eigener && (ziel.wo === 'vor' || ziel.wo === 'nach')) sortieren(p, ziel.schluessel, ziel.wo);
  };
  return (
    <Dialog open className="portal-ordner-dialog" onClose={onClose} accessibleName={`Ordner ${ordner.name}`}
            header={(
              <div className="portal-ordner-dialog__kopf">
                <Icon name="folder-blank" />
                <Input value={ordner.name} maxlength={ORDNERNAME_MAX} accessibleName="Name des Ordners" className="portal-ordner-dialog__name"
                       onChange={(e) => { const v = (e.target as unknown as { value: string }).value; if (v.trim() && v !== ordner.name) umbenennen(v); }} />
                <Button design="Transparent" icon="decline" tooltip="Schließen" accessibleName="Schließen" onClick={onClose} />
              </div>
            )}>
      <p className="portal-ordner-dialog__hinweis">Kachel aus dem Fenster hinausziehen nimmt sie aus dem Ordner.</p>
      <div className="portal-tiles" data-zieh-flaeche={eigener}>
        {ordner.apps.map((p) => {
          const n = jePfad.get(p);
          if (!n) return null;
          const t = kachel(n);
          const zz = z.ziehen;
          const klasse = zz?.ordner === ordner.id && zz.schluessel === p ? ' portal-zieh--quelle'
            : zz?.ziel?.behaelter === eigener && zz.ziel.schluessel === p ? ` portal-zieh--${zz.ziel.wo}` : '';
          return (
            <div key={p} className={`portal-zieh${klasse}`} data-zieh-behaelter={eigener} data-zieh-schluessel={p}
                 onPointerDown={(ev) => z.beginnen(ev, { behaelter, ordner: ordner.id, schluessel: p, text: t.text, icon: t.icon, fallen: fallen(p) })}
                 onContextMenu={(ev) => { ev.preventDefault(); if (z.letzteZeigerArt() !== 'touch') setMenue({ p, el: ev.currentTarget }); }}>
              <Tile tile={t} anker={anker(p)} stern={stern(p)} onOpen={() => {
                if (z.verbraucht()) return;
                const el = document.querySelector<HTMLElement>(`[data-zieh-behaelter="${CSS.escape(eigener)}"][data-zieh-schluessel="${CSS.escape(p)}"]`);
                if (z.wackeln && el) setMenue({ p, el }); else oeffnen(n);
              }} />
            </div>
          );
        })}
      </div>
      {menue && (
        <Menu open opener={menue.el} onClose={() => setMenue(null)} headerText={jePfad.get(menue.p)?.text}
              onItemClick={(ev) => { const a = (ev.detail.item as HTMLElement).dataset.aktion; if (a === 'heraus') heraus(menue.p); if (a === 'aus') ausblendenApp(menue.p); setMenue(null); }}>
          <MenuItem text="Aus dem Ordner nehmen" icon="move" data-aktion="heraus" />
          <MenuItem text="Ausblenden" icon="hide" data-aktion="aus" />
        </Menu>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Ausgeblendete Apps */

export interface AusgeblendetEintrag { behaelter: string; gruppe: string; app: NavEntry }

/** Fuß der Startseite: Hinweis zum Anordnen, ausgeblendete Apps wieder einblenden, Standardordnung */
export function AnordnungFuss({ ausgeblendet, kachel }: { ausgeblendet: AusgeblendetEintrag[]; kachel: (e: NavEntry) => HomeTile }) {
  const a = useEinstellung('startseite.anordnung');
  const [offen, setOffen] = useState(false);
  const angepasst = Object.keys(a).length > 0;
  const einblendenApp = (x: AusgeblendetEintrag) => {
    const neu = { ...einstellung('startseite.anordnung'), [x.behaelter]: einblenden(einstellung('startseite.anordnung')[x.behaelter], x.app.path!) };
    anordnungSpeichern(neu, `„${x.app.text}“ wieder eingeblendet`);
  };
  useEffect(() => { if (offen && !ausgeblendet.length) setOffen(false); }, [offen, ausgeblendet.length]);
  return (
    <div className="portal-anordnung-fuss">
      <span><Icon name="hint" /> Kacheln lassen sich verschieben: ziehen (Handy: lange drücken). Auf eine andere Kachel gelegt entsteht ein Ordner.</span>
      {ausgeblendet.length > 0 && (
        <Button design="Transparent" icon="show" onClick={() => setOffen(true)}>
          {ausgeblendet.length === 1 ? 'Eine ausgeblendete App' : `${ausgeblendet.length} ausgeblendete Apps`}
        </Button>
      )}
      {angepasst && <Button design="Transparent" icon="reset" onClick={anordnungZuruecksetzen}>Standardordnung</Button>}
      <Dialog open={offen} headerText="Ausgeblendete Apps" onClose={() => setOffen(false)}
              footer={<div className="portal-dialog-fuss"><Button onClick={() => setOffen(false)}>Schließen</Button></div>}>
        <p className="portal-ordner-dialog__hinweis">Ausgeblendete Apps fehlen auf der Startseite und in der Seitenleiste. Die Suche findet sie weiter, die Rechte bleiben gleich.</p>
        <ul className="portal-ausgeblendet">
          {ausgeblendet.map((x) => (
            <li key={`${x.behaelter}|${x.app.path}`}>
              <Icon name={kachel(x.app).icon} />
              <span><strong>{x.app.text}</strong><small>{x.gruppe}</small></span>
              <Button icon="show" onClick={() => einblendenApp(x)}>Einblenden</Button>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}

/** ausgeblendete Apps eines Behälters (für den Fuß der Startseite) */
export function ausgeblendeteIn(a: Anordnung, behaelter: string, gruppe: string, apps: NavEntry[]): AusgeblendetEintrag[] {
  const aus = new Set(a[behaelter]?.aus ?? []);
  return apps.filter((x) => aus.has(x.path!)).map((app) => ({ behaelter, gruppe, app }));
}
