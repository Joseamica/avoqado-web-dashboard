import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { CampoDeTexto } from '../../cotizador/CampoDeTexto'

interface Props {
  /** También es su `id` y su `data-tour`. */
  campo: string
  etiqueta: string
  valor: string
  onCambio: (valor: string) => void
  error?: string
  /** Un toque que lo llena. */
  toque?: { texto: string; importe: number; apagado?: boolean }
  children?: ReactNode
}

/** «700» o «700.50». */
const escrito = (importe: number) => (Number.isInteger(importe) ? String(importe) : importe.toFixed(2))

/** El importe de una ventana de dinero, con su error debajo. */
export function CampoDeImporte({ campo, etiqueta, valor, onCambio, error, toque, children }: Props) {
  const avisos = {
    props: () => ({ id: campo, 'data-tour': campo, ...(error && { 'aria-invalid': true as const, 'aria-describedby': `${campo}-error` }) }),
    texto: () =>
      error && (
        <p id={`${campo}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ),
  }
  return (
    <CampoDeTexto
      campo={campo}
      etiqueta={etiqueta}
      valor={valor}
      onChange={onCambio}
      avisos={avisos}
      decimal
      ayuda={
        <>
          {toque && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              disabled={toque.apagado}
              onClick={() => onCambio(escrito(toque.importe))}
              data-tour={`${campo}-fill`}
            >
              {toque.texto}
            </Button>
          )}
          {children}
        </>
      }
    />
  )
}
