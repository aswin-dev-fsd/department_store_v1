import type { ButtonHTMLAttributes } from 'react';
import { Button, KeyHint } from '../../components/ui';

interface BigButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The key that does the same, shown after the label. */
  keyHint: string;
}

/** The counter's main button (Pay, then Save and print): large, and plain grey while disabled. */
export function BigButton({ keyHint, disabled, children, ...rest }: BigButtonProps) {
  return (
    <Button
      {...rest}
      disabled={disabled}
      className="h-15 w-full gap-2 text-[1.375rem] font-semibold disabled:bg-slate-200! disabled:text-slate-600!"
    >
      {children}
      <KeyHint onPrimary={!disabled}>{keyHint}</KeyHint>
    </Button>
  );
}
