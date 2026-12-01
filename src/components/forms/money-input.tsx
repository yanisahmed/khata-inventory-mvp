'use client';

import * as React from 'react';
import { Input } from '@/components/ui/form';
import { cn } from '@/lib/utils';
import { formatPoishaPlain, parseMoneyInput } from '@/modules/common/money';
import type { Locale } from '@/types/domain';

/**
 * Money input (plan §5.3, D4).
 *
 * The field works in taka as text but converts to integer poisha on change —
 * no float ever reaches the form state. The caller receives poisha.
 */

export interface MoneyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  /** Value in poisha. */
  valueP: number;
  onValueChange: (poisha: number) => void;
  locale?: Locale;
  /** Text shown when the field is empty. */
  placeholder?: string;
}

export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  ({ valueP, onValueChange, className, placeholder, ...props }, ref) => {
    const [text, setText] = React.useState(() =>
      valueP === 0 ? '' : formatPoishaPlain(valueP),
    );
    const [focused, setFocused] = React.useState(false);

    // Keep the displayed text in sync when the value changes externally
    // (e.g. a cart total recalculating) unless the user is typing.
    React.useEffect(() => {
      if (focused) return;
      setText(valueP === 0 ? '' : formatPoishaPlain(valueP));
    }, [valueP, focused]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const next = event.target.value;
      setText(next);

      if (next.trim() === '') {
        onValueChange(0);
        return;
      }

      try {
        onValueChange(parseMoneyInput(next));
      } catch {
        // Invalid intermediate text (e.g. "12."): keep the text, do not
        // update the value. The field is validated on blur.
      }
    };

    const handleBlur = () => {
      setFocused(false);
      try {
        const parsed = parseMoneyInput(text);
        setText(parsed === 0 ? '' : formatPoishaPlain(parsed));
      } catch {
        setText(valueP === 0 ? '' : formatPoishaPlain(valueP));
      }
    };

    return (
      <Input
        ref={ref}
        inputMode="decimal"
        dir="ltr"
        className={cn('tnum text-right', className)}
        value={text}
        placeholder={placeholder ?? '0.00'}
        onChange={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={handleBlur}
        aria-label={props['aria-label'] ?? 'Amount'}
        {...props}
      />
    );
  },
);
MoneyInput.displayName = 'MoneyInput';
