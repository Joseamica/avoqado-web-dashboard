import type { ReactNode } from 'react'
import { RadioGroupItem } from '@/components/ui/radio-group'

/** Una de varias, dentro de un `RadioGroup`: se toca el renglón entero. */
export function Opcion({ id, valor, children }: { id: string; valor: string; children: ReactNode }) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-input px-3 py-2 text-sm has-data-[state=checked]:border-primary has-data-[state=checked]:bg-muted"
    >
      <RadioGroupItem id={id} value={valor} className="shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  )
}
