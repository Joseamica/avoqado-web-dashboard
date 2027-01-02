import type { ReactNode, SyntheticEvent } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import type { AvisosDeCampo } from '@/pages/Settings/components/workOrders/borrador'
import { A_MEDIAS } from './borrador'

/** El navegador da '' igual si un día está vacío que si quedó a medias o no existe. */
const leer = (campo: HTMLInputElement) => (campo.validity.badInput ? A_MEDIAS : campo.value)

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
  /** De vacío a medias, y al revés, el navegador no manda ningún cambio. */
  const releer = ({ currentTarget }: SyntheticEvent<HTMLInputElement>) => {
    if (leer(currentTarget) !== valor) onChange(leer(currentTarget))
  }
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
        className="h-12 text-base md:text-base" // `Input` baja a 14 px desde 768
        value={valor === A_MEDIAS ? '' : valor}
        onChange={e => onChange(leer(e.target))}
        onBlur={tipo === 'text' ? undefined : releer}
        // Vaciarlo se nota con el foco todavía adentro: quitar el aviso al salir le daría el foco a la ventana y se perdería el siguiente toque.
        onKeyUp={valor === A_MEDIAS ? releer : undefined}
        data-tour={`work-order-quote-${campo}`}
        {...props}
      />
      {avisos.texto(campo)}
      {ayuda}
    </div>
  )
}
