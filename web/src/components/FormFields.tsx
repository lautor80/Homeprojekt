import { useEffect, useState, type ReactNode } from 'react';
import { CheckBox, Input, Label, TextArea } from '@ui5/webcomponents-react';
import { tagAnzeige, tagAusEingabe } from '../datum';

/** Einfaches, responsives Formularraster (Label oben, 1–2 Spalten). */
export function FormGrid({ children, columns = 2 }: { children: ReactNode; columns?: 1 | 2 }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: columns === 2 ? 'repeat(auto-fit, minmax(260px, 1fr))' : '1fr',
      gap: '0.75rem 1.5rem',
    }}>
      {children}
    </div>
  );
}

export function FieldBox({ label, required, children, wide }: { label: string; required?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', gridColumn: wide ? '1 / -1' : undefined }}>
      <Label required={required} showColon>{label}</Label>
      {children}
    </div>
  );
}

interface TextFieldProps {
  label: string;
  value: string | null | undefined;
  onChange?: (v: string) => void;
  required?: boolean;
  readonly?: boolean;
  type?: 'Text' | 'Email' | 'Tel' | 'Password' | 'Number';
  wide?: boolean;
  multiline?: boolean;
  /** Zeilen bei `multiline` */
  rows?: number;
  placeholder?: string;
}

export function TextField({ label, value, onChange, required, readonly, type = 'Text', wide, multiline, rows = 4, placeholder }: TextFieldProps) {
  return (
    <FieldBox label={label} required={required} wide={wide}>
      {multiline ? (
        <TextArea rows={rows} value={value ?? ''} readonly={readonly} placeholder={placeholder}
                  onInput={(e) => onChange?.(e.target.value)} />
      ) : (
        <Input style={{ width: '100%' }} type={type} value={value ?? ''} readonly={readonly} placeholder={placeholder} data-kein-autofill
               onInput={(e) => onChange?.(e.target.value)} />
      )}
    </FieldBox>
  );
}

export function CheckField({ label, checked, onChange, readonly }: { label: string; checked: boolean; onChange?: (v: boolean) => void; readonly?: boolean }) {
  return (
    <FieldBox label={label}>
      <CheckBox accessibleName={label} checked={checked} readonly={readonly} onChange={(e) => onChange?.(e.target.checked)} />
    </FieldBox>
  );
}

/**
 * Tag im Jahr „1.12.“ – gespeichert als MM-TT (datum.ts); ungültige Eingaben bleiben stehen und werden rot markiert.
 * Für alles, was sich jedes Jahr wiederholt: Saisonale Gestaltung, Zeitraum einer App (Funktionen).
 */
export function TagFeld({ label, wert, onChange }: { label: string; wert: string; onChange: (t: string) => void }) {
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
