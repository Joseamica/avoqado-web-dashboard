import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import type { AvisosDeCampo } from '@/pages/Settings/components/workOrders/borrador'

/** Un campo del Cotizador: su etiqueta, lo que se escribe y su error justo debajo. `campo` es su llave en `revisar` y su `id`. */
export function CampoDeTexto({
  campo,
  etiqueta,
  junto,
  ayuda,
  valor,
  onChange,
  avisos,
  tipo = 'text',
  decimal,
  className,
}: {
  campo: string
  etiqueta: string
  /** Al lado de la etiqueta, sin ser parte de su nombre. */
  junto?: ReactNode
  ayuda?: ReactNode
  valor: string
  onChange: (valor: string) => void
  avisos: AvisosDeCampo
  tipo?: 'text' | 'date' | 'time'
  decimal?: boolean
  className?: string
}) {
  const props = avisos.props(campo)
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Label htmlFor={props.id}>{etiqueta}</Label>
        {junto}
      </div>
      <Input
        type={tipo}
        inputMode={decimal ? 'decimal' : undefined}
        autoComplete="off"
        className="h-12 text-base"
        value={valor}
        onChange={e => onChange(e.target.value)}
        data-tour={`work-order-quote-${campo}`}
        {...props}
      />
      {avisos.texto(campo)}
      {ayuda}
    </div>
  )
}
