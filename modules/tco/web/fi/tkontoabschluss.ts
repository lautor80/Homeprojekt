/**
 * Abschluss eines T-Kontos für die Anzeige: je Seite die Summe der Buchungen (Vortrag eingeschlossen, Saldo
 * nicht) und der Saldo als eigene Zeile unter den Summen – auf der kleineren Seite, wo er das Konto ausgleicht.
 */
export interface TKontoWerte { vortrag: number | null; summeSoll: number; summeHaben: number; saldo: number }
export interface TKontoAbschluss {
  /** Vortrag auf der Soll- bzw. Habenseite (0 = keiner) */
  vortragSoll: number; vortragHaben: number;
  /** Summe je Seite: Vortrag + Buchungen, ohne Saldo */
  summeSoll: number; summeHaben: number;
  /** Saldo, auf der Seite, auf der er steht; null = ausgeglichen */
  saldo: { seite: 'soll' | 'haben'; betrag: number } | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function tkontoAbschluss(k: TKontoWerte): TKontoAbschluss {
  const vortragSoll = r2(Math.max(k.vortrag ?? 0, 0));
  const vortragHaben = r2(Math.max(-(k.vortrag ?? 0), 0));
  const summeSoll = r2(k.summeSoll + vortragSoll);
  const summeHaben = r2(k.summeHaben + vortragHaben);
  const saldo = r2(summeSoll - summeHaben);
  return {
    vortragSoll, vortragHaben, summeSoll, summeHaben,
    // Sollsaldo gleicht die Habenseite aus und steht dort, Habensaldo umgekehrt
    saldo: saldo === 0 ? null : saldo > 0 ? { seite: 'haben', betrag: saldo } : { seite: 'soll', betrag: -saldo },
  };
}
