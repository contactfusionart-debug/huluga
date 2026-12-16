import { cn } from '../../utils/cn';

export interface SegmentedChoiceProps<T extends string> {
  label: string;
  /** Unique radio group name within the page. */
  name: string;
  value: T;
  options: Array<{ value: T; label: string; testId?: string }>;
  onChange: (value: T) => void;
}

/** Two or three short choices side by side, backed by real radio buttons. */
export function SegmentedChoice<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
}: SegmentedChoiceProps<T>) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">{label}</legend>
      <div className="flex rounded-lg border border-zinc-300 dark:border-zinc-700 divide-x divide-zinc-300 dark:divide-zinc-700 overflow-hidden">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'relative flex-1 min-h-[42px] px-3 py-2 flex items-center justify-center text-center text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-emerald-500',
              option.value === value
                ? 'bg-emerald-50 dark:bg-emerald-950/40 font-semibold text-emerald-900 dark:text-emerald-200'
                : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700'
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              data-testid={option.testId}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
