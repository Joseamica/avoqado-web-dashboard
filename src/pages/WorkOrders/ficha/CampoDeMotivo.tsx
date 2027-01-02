import type { ComponentProps } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export const ID_DEL_MOTIVO = 'work-order-reason'

/** Lo que se escribe y lo que está mal viven en `useMotivo`. */
export function CampoDeMotivo({ etiqueta, error, ...campo }: ComponentProps<typeof Textarea> & { etiqueta: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={ID_DEL_MOTIVO}>{etiqueta}</Label>
      <Textarea
        id={ID_DEL_MOTIVO}
        rows={3}
        aria-invalid={!!error}
        aria-describedby={error ? `${ID_DEL_MOTIVO}-error` : undefined}
        data-tour={ID_DEL_MOTIVO}
        {...campo}
      />
      {error && (
        <p id={`${ID_DEL_MOTIVO}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
