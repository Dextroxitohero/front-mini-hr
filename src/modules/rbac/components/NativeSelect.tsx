import { cn } from '@/shared/ui/lib/utils';

export interface NativeSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
  'aria-describedby'?: string;
}

/** `<select>` nativo con el estilo de `Input`; `src/shared/ui` no tiene todavía un componente de selección. */
export function NativeSelect({ value, onChange, placeholder, options, ...props }: NativeSelectProps) {
  return (
    <select
      {...props}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1 text-base text-foreground shadow-xs outline-none md:text-sm',
        'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
