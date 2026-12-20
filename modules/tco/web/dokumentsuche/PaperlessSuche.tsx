import type { ComponentProps } from 'react';
import { PaperlessSuche as Suche } from '@core/components/PaperlessSuche';
import { DS, dokumentPfad } from './api';

/** Paperless-Livesuche im TCO-Paperless: gemeinsame Suche (@core/components/PaperlessSuche) mit der Dokumentensuche als Standardquelle */
export function PaperlessSuche({ quelle = DS, ansehen = dokumentPfad, ...rest }: Omit<ComponentProps<typeof Suche>, 'quelle' | 'ansehen'> & { quelle?: string; ansehen?: (id: number) => string }) {
  return <Suche quelle={quelle} ansehen={ansehen} {...rest} />;
}
