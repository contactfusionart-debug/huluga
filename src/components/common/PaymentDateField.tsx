import React from 'react';
import { toISODateString } from '../../utils/formatters';
import { cn } from '../../utils/cn';

export interface PaymentDateFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: string;
  testId?: string;
}

/** Day money changed hands. Past days are allowed, future ones are not. */
export const PaymentDateField: React.FC<PaymentDateFieldProps> = ({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  testId,
}) => (
  <div className="space-y-1">
    <label htmlFor={id} className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
      {label}
    </label>
    <input
      id={id}
      type="date"
      value={value}
      max={toISODateString(new Date())}
      onChange={(e) => onChange(e.target.value)}
      data-testid={testId ?? id}
      aria-invalid={Boolean(error)}
      aria-describedby={error || hint ? `${id}-help` : undefined}
      className={cn(
        'w-full h-11 px-3 text-sm tabular-nums rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500',
        error ? 'border-rose-500' : 'border-zinc-300 dark:border-zinc-700'
      )}
    />
    {(error || hint) && (
      <p
        id={`${id}-help`}
        role={error ? 'alert' : undefined}
        className={cn(
          'text-xs',
          error ? 'text-rose-700 dark:text-rose-400' : 'text-zinc-600 dark:text-zinc-400'
        )}
      >
        {error || hint}
      </p>
    )}
  </div>
);
