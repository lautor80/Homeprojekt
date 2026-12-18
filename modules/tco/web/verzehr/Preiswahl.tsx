import { useState, type ReactNode } from 'react';
import { Button, CheckBox, Dialog, RadioButton, Text, ToggleButton } from '@ui5/webcomponents-react';
import { createPortal } from 'react-dom';
import { FussLeiste } from '@core/components/DialogFuss';
import { istKlein } from '@core/geraet';
import { eur } from '../util';
import { BILD, korbPreis, korbSchluessel, korbZerlegen, optionenText, summe, wuensche, type Auswahl, type Gruppe, type Mengen, type Preisliste, type Produkt } from './typen';

/**
 * Preisliste mit Kacheln und Warenkorb – gemeinsam für „Mein Verzehr“ und die Theke (wie in einem Kassensystem).
 * Reiter = Anzeigegruppen mit Symbol (Pflege unter Produkte und Preise → Speisen); ohne eigene Gruppe steht ein Produkt in der
 * Standardgruppe seiner Rubrik. „Häufig“ (vorne, sobald es mindestens drei gibt) zeigt die zuletzt meistgebuchten Produkte.
 * Ein Tipp auf die Kachel zählt eins mehr; Speisen mit Beilage/Extras öffnen erst die Auswahl. Im Warenkorb jede Zeile mit − und +.
 * `ort` blendet Produkte aus, die dort nicht erscheinen sollen; `onAusverkauft` (Theke) erlaubt das Markieren ausverkaufter Produkte.
 * `seitlich` = Warenkorb rechts neben den Kacheln (Tablet quer an der Theke).
 */
type Reiter = number | 'H';

export function Preiswahl({ liste, mengen, setMengen, gast, aktion, aktionText, busy, zusatz, zweiteAktion, ort = 'THEKE', onAusverkauft, seitlich }: {
  liste: Preisliste; mengen: Mengen; setMengen: (m: Mengen) => void; gast: boolean;
  aktion: () => void; aktionText: string; busy: boolean; zusatz?: ReactNode; zweiteAktion?: ReactNode;
  ort?: 'THEKE' | 'MEIN'; onAusverkauft?: (p: Produkt, wert: boolean) => void; seitlich?: boolean;
}) {
  const produkte = liste.produkte.filter((p) => (ort === 'MEIN' ? p.mein_verzehr !== false : p.theke !== false));
  const gruppen = gruppenMitProdukten(liste, produkte);
  const haeufig = (liste.haeufig ?? []).filter((k) => produkte.some((p) => p.prod_key === k && !p.ausverkauft));
  const reiter: Reiter[] = [...(haeufig.length >= 3 ? ['H' as const] : []), ...gruppen.map((g) => g.gruppe.id)];
  const [aktiv, setAktiv] = useState<Reiter>(reiter[0] ?? 'H');
  const [markieren, setMarkieren] = useState(false);
  const [extras, setExtras] = useState<Produkt | null>(null);
  const reiterAktiv = reiter.includes(aktiv) ? aktiv : reiter[0];
  const sichtbar = reiterAktiv === 'H' ? haeufig.map((k) => produkte.find((p) => p.prod_key === k)!) : (gruppen.find((g) => g.gruppe.id === reiterAktiv)?.produkte ?? []);
  const preis = (p: Produkt) => (gast && p.preis_gast != null ? p.preis_gast : p.preis);
  const anzahl = (prod: string) => Object.entries(mengen).reduce((s, [k, n]) => s + (korbZerlegen(k).prod_key === prod ? n : 0), 0);
  const setze = (key: string, n: number) => { const m = { ...mengen, [key]: Math.max(0, Math.min(99, n)) }; if (!m[key]) delete m[key]; setMengen(m); };
  const hatExtras = (p: Produkt) => (p.auswahlen ?? []).some((id) => (liste.auswahlen ?? []).some((a) => a.id === id && a.optionen.length));
  function tippen(p: Produkt) {
    if (busy) return;
    if (markieren && onAusverkauft) { onAusverkauft(p, !p.ausverkauft); return; }
    if (p.ausverkauft) return;
    if (hatExtras(p)) { setExtras(p); return; }
    setze(p.prod_key, (mengen[p.prod_key] ?? 0) + 1);
  }
  const zeilen = Object.entries(mengen).filter(([, n]) => n > 0);
  const gesamt = summe(liste, mengen, gast);
  const symbolVon = (p: Produkt) => gruppen.find((g) => g.produkte.includes(p))?.gruppe.symbol || '🍽️';
  const reiterText = (r: Reiter) => (r === 'H' ? '⭐ Häufig' : (() => { const g = gruppen.find((x) => x.gruppe.id === r)!.gruppe; return `${g.symbol ? `${g.symbol} ` : ''}${g.name}`; })());
  const imReiter = (r: Reiter) => (r === 'H' ? haeufig : gruppen.find((g) => g.gruppe.id === r)?.produkte.map((p) => p.prod_key) ?? []).some((k) => anzahl(k) > 0);

  const korb = (
    <div className={`portal-vz__warenkorb${seitlich ? ' portal-vz__warenkorb--seite' : ''}`}>
      {zeilen.length ? zeilen.map(([k, n]) => {
        const { prod_key, optionen } = korbZerlegen(k);
        const p = liste.produkte.find((x) => x.prod_key === prod_key);
        const o = optionenText(liste, optionen);
        return (
          <div key={k} className="portal-vz__korbzeile">
            <div style={{ minWidth: 0 }}>
              <div>{n} × {p?.text ?? prod_key}</div>
              {o.text && <div className="portal-vz__korbzusatz">mit {o.text}{o.aufpreis ? ` (+${eur(o.aufpreis)})` : ''}</div>}
            </div>
            <span className="portal-vz__korbmenge">
              <Button icon="less" design="Transparent" disabled={busy} onClick={() => setze(k, n - 1)} tooltip="eins weniger" accessibleName={`${p?.text ?? ''} eins weniger`} />
              <Button icon="add" design="Transparent" disabled={busy} onClick={() => setze(k, n + 1)} tooltip="eins mehr" accessibleName={`${p?.text ?? ''} eins mehr`} />
            </span>
            <span className="portal-vz__korbbetrag">{eur(n * korbPreis(liste, k, gast))}</span>
          </div>
        );
      }) : <Text className="portal-muted">Noch nichts gewählt – Kachel antippen.</Text>}
      <div className="portal-vz__zeile portal-vz__zeile--summe"><span>Summe</span><span>{eur(gesamt)}</span></div>
      {zusatz}
      <div className={`portal-vz__aktionen${zweiteAktion ? ' portal-vz__aktionen--3' : ''}${seitlich ? ' portal-vz__aktionen--stapel' : ''}`}>
        <Button design="Emphasized" icon="cart" disabled={!wuensche(mengen).length || busy} onClick={aktion}>{aktionText}</Button>
        {zweiteAktion}
        <Button design="Transparent" disabled={!zeilen.length || busy} onClick={() => setMengen({})}>Leeren</Button>
      </div>
    </div>
  );

  return (
    <>
      {reiter.length > 1 && (
        <div className="portal-vz__gruppen" role="tablist">
          {reiter.map((r) => (
            <ToggleButton key={r} pressed={reiterAktiv === r} design={reiterAktiv === r ? 'Emphasized' : 'Default'} onClick={() => setAktiv(r)}>
              {reiterText(r)}{imReiter(r) ? ' •' : ''}
            </ToggleButton>
          ))}
        </div>
      )}
      <div className={seitlich ? 'portal-vz__wahl portal-vz__wahl--seite' : 'portal-vz__wahl'}>
        <div>
          {onAusverkauft && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
              <ToggleButton icon="locked" pressed={markieren} onClick={() => setMarkieren(!markieren)} design={markieren ? 'Attention' : 'Transparent'}>
                {markieren ? 'Fertig – Ausverkauft markieren beenden' : 'Ausverkauft markieren'}
              </ToggleButton>
            </div>
          )}
          {markieren && <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>Kachel antippen = ausverkauft bzw. wieder verfügbar.</Text>}
          <div className="portal-vz__kacheln">
            {sichtbar.map((p) => {
              const n = anzahl(p.prod_key);
              return (
                <button type="button" key={p.prod_key} disabled={busy}
                        className={`portal-vz__kachel${n ? ' portal-vz__kachel--aktiv' : ''}${p.ausverkauft ? ' portal-vz__kachel--aus' : ''}${markieren ? ' portal-vz__kachel--markieren' : ''}`}
                        onClick={() => tippen(p)} aria-label={`${p.text}, ${eur(preis(p))}${p.ausverkauft ? ', ausverkauft' : ''}`}>
                  <span className="portal-vz__kachel-bild">
                    {p.bild ? <img src={BILD(p.bild)} alt="" loading="lazy" /> : <span className="portal-vz__kachel-symbol" aria-hidden>{symbolVon(p)}</span>}
                    {p.ausverkauft && <span className="portal-vz__kachel-aus">ausverkauft</span>}
                    {n > 0 && <span className="portal-vz__kachel-zahl">{n}</span>}
                  </span>
                  <span className="portal-vz__kachel-text">
                    <span className="portal-vz__produkt-name">{p.text}</span>
                    <span className="portal-vz__produkt-preis">{eur(preis(p))}{gast && p.preis_gast != null && p.preis_gast !== p.preis ? ' · Gast' : ''}{hatExtras(p) && <span className="portal-vz__kachel-extras"> + Auswahl</span>}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {!sichtbar.length && <Text className="portal-muted">Keine Produkte in dieser Gruppe.</Text>}
        </div>
        {korb}
      </div>
      {extras && <ExtrasDialog p={extras} liste={liste} gast={gast} onClose={() => setExtras(null)}
                               onWahl={(optionen) => { const k = korbSchluessel(extras.prod_key, optionen); setze(k, (mengen[k] ?? 0) + 1); setExtras(null); }} />}
    </>
  );
}

/** Gruppen in Reihenfolge mit ihren Produkten (ohne Gruppe: Standardgruppe der Rubrik; ohne die: „Weitere“) */
export function gruppenMitProdukten(liste: Preisliste, produkte: Produkt[]) {
  const gruppen: Gruppe[] = liste.gruppen?.length ? liste.gruppen
    : (Object.entries(liste.rubriken) as [Produkt['rubrik'], string][]).map(([r, name], i) => ({ id: -(i + 1), name, symbol: '', reihenfolge: i, rubrik: r }));
  const gruppeVon = (p: Produkt) => gruppen.find((g) => g.id === p.gruppe_id) ?? gruppen.find((g) => g.rubrik === p.rubrik) ?? null;
  const sort = (a: Produkt, b: Produkt) => (a.reihenfolge ?? 0) - (b.reihenfolge ?? 0) || a.text.localeCompare(b.text, 'de');
  const out = gruppen.map((g) => ({ gruppe: g, produkte: produkte.filter((p) => gruppeVon(p)?.id === g.id).sort(sort) }));
  const ohne = produkte.filter((p) => !gruppeVon(p));
  if (ohne.length) out.push({ gruppe: { id: 0, name: 'Weitere', symbol: '', reihenfolge: 999, rubrik: null }, produkte: ohne.sort(sort) });
  return out.filter((g) => g.produkte.length);
}

/** Beilage und Extras wählen: Gruppe ohne „mehrfach“ = genau eine (Pflicht) bzw. höchstens eine Option, sonst beliebig viele */
function ExtrasDialog({ p, liste, gast, onClose, onWahl }: { p: Produkt; liste: Preisliste; gast: boolean; onClose: () => void; onWahl: (optionen: number[]) => void }) {
  const gruppen = (p.auswahlen ?? []).map((id) => (liste.auswahlen ?? []).find((a) => a.id === id)).filter((a): a is Auswahl => !!a && a.optionen.length > 0);
  const [wahl, setWahl] = useState<number[]>(() => gruppen.filter((g) => g.pflicht && !g.mehrfach).map((g) => g.optionen[0].id));
  const fehlt = gruppen.filter((g) => g.pflicht && !g.optionen.some((o) => wahl.includes(o.id)));
  const grund = gast && p.preis_gast != null ? p.preis_gast : p.preis;
  const preis = grund + optionenText(liste, wahl).aufpreis;
  const umschalten = (g: Auswahl, id: number) => {
    if (g.mehrfach) setWahl(wahl.includes(id) ? wahl.filter((x) => x !== id) : [...wahl, id]);
    else {
      const ohne = wahl.filter((x) => !g.optionen.some((o) => o.id === x));
      setWahl(wahl.includes(id) && !g.pflicht ? ohne : [...ohne, id]);
    }
  };
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={p.text} onClose={onClose}
            footer={<FussLeiste endContent={<><Button design="Emphasized" icon="cart" disabled={!!fehlt.length} onClick={() => onWahl(wahl)}>Hinzufügen · {eur(preis)}</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-vz__form" style={{ maxWidth: '28rem' }}>
        {gruppen.map((g) => (
          <div key={g.id} className="portal-vz__feld">
            <Text style={{ fontWeight: 700 }}>{g.name}{g.pflicht ? (g.mehrfach ? ' (mindestens eins)' : ' (bitte wählen)') : g.mehrfach ? ' (beliebig)' : ' (optional)'}</Text>
            <div className="portal-vz__optionen">
              {g.optionen.map((o) => {
                const an = wahl.includes(o.id);
                const text = `${o.text}${o.aufpreis ? ` +${eur(o.aufpreis)}` : ''}`;
                return g.mehrfach
                  ? <CheckBox key={o.id} text={text} checked={an} onChange={() => umschalten(g, o.id)} />
                  : <RadioButton key={o.id} name={`vz-aw-${g.id}`} text={text} checked={an} onClick={() => umschalten(g, o.id)} />;
              })}
            </div>
          </div>
        ))}
      </div>
    </Dialog>,
    document.body,
  );
}
