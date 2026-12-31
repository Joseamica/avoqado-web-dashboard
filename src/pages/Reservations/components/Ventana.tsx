import { Loader2 } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

interface VentanaProps {
  /** `data-tour` del botón que la abre; el de aceptar lleva `-confirm`. */
  tour: string
  abierta: boolean
  onCerrar: () => void
  titulo: string
  descripcion: string
  boton: string
  esperando: string
  ocupado: boolean
  /** Falta contestar algo: todavía no se puede aceptar. */
  falta?: boolean
  /** Se ve apagado, pero se puede tocar: `onAceptar` lleva a la persona a lo que falta. */
  apagado?: boolean
  onAceptar: () => void
  /** El botón en rojo: lo que hace no se deshace. */
  destructivo?: boolean
  /** En vez de «Cancelar»: lo que ya se mandó no se cancela al salir. */
  salir?: string
  /** Para llenar campos: lo de adentro se recorre, y `aviso` y los botones se quedan a la vista, también con el teclado del teléfono abierto. */
  conCampos?: boolean
  aviso?: ReactNode
  children?: ReactNode
}

/** Centra la ventana en lo que se ve y no la deja pasar de ahí: `dvh` no descuenta el teclado del teléfono. Con la pantalla ampliada no se toca. */
function useLoQueSeVe(activo?: boolean) {
  const [estilo, setEstilo] = useState<CSSProperties>()
  useEffect(() => {
    const seVe = window.visualViewport
    if (!activo || !seVe) return
    const medir = () =>
      setEstilo(
        seVe.scale > 1.01
          ? undefined
          : { top: seVe.offsetTop + seVe.height / 2, maxHeight: Math.floor(seVe.height) - 16, transition: 'none' },
      )
    medir()
    seVe.addEventListener('resize', medir)
    seVe.addEventListener('scroll', medir)
    return () => {
      seVe.removeEventListener('resize', medir)
      seVe.removeEventListener('scroll', medir)
    }
  }, [activo])
  // El teclado sube después de tocar el campo: al encogerse la ventana, podía quedar debajo de lo que se ve. Sin `transition` ya mide lo final.
  const alto = estilo?.maxHeight
  useEffect(() => {
    if (alto) document.activeElement?.scrollIntoView({ block: 'nearest' })
  }, [alto])
  return estilo
}

/** Como las otras confirmaciones de la ficha: mientras el SERVIDOR no contesta, se queda abierta con su botón apagado. */
export function Ventana(props: VentanaProps) {
  const { tour, abierta, onCerrar, titulo, descripcion, boton, esperando, ocupado, falta, apagado, onAceptar } = props
  const { destructivo, salir, conCampos, aviso, children } = props
  const { t: tCommon } = useTranslation()
  const estilo = useLoQueSeVe(conCampos && abierta)
  return (
    <AlertDialog open={abierta} onOpenChange={open => !open && !ocupado && onCerrar()}>
      <AlertDialogContent className={cn(conCampos && 'flex flex-col')} style={estilo}>
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription>{descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        {aviso}
        {conCampos && children ? (
          // El margen y su relleno: sin ellos, lo que se recorre corta el anillo del campo enfocado.
          <div className="-mx-6 -my-1 flex min-h-24 scroll-py-1 flex-col gap-4 overflow-y-auto px-6 py-1">{children}</div>
        ) : (
          children
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={ocupado}>{salir ?? tCommon('cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={e => {
              e.preventDefault()
              onAceptar()
            }}
            disabled={ocupado || falta}
            aria-disabled={apagado || undefined}
            className={cn(
              'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
              destructivo && 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
            )}
            data-tour={`${tour}-confirm`}
          >
            {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {ocupado ? esperando : boton}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
