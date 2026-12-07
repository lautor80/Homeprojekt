import { Fragment } from 'react';
import { textMitLinks } from './linkTeile';

/** Freitext mit anklickbaren Links (öffnen in neuem Tab); Zeilenumbrüche bleiben über white-space: pre-wrap des Containers erhalten */
export function LinkText({ text }: { text: string }) {
  return (
    <>
      {textMitLinks(text).map((t, i) => 'href' in t
        ? <a key={i} href={t.href} target="_blank" rel="noopener noreferrer" title={t.href}>{t.text}</a>
        : <Fragment key={i}>{t.text}</Fragment>)}
    </>
  );
}
