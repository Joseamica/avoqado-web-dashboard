import { Loader2 } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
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
import { usable } from '@/pages/StaffPay/foco'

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

type Lugares = (Element | null)[]
/** El encabezado más cercano: el de su sección o, sin uno, el que siga hacia afuera. */
const encabezadoDe = (el: Element | null): Element | null => el && (el.querySelector('h1, h2, h3') ?? encabezadoDe(el.parentElement))

/** Los de la ventana que está abierta: si ella abre otra («Devolver» desde «Cancelar»), ahí se regresa al cerrar la segunda. */
let deLaAbierta: Lugares = []
function aDondeRegresar(): Lugares {
  const activo = document.activeElement
  if (!activo || activo === document.body) return []
  // El renglón de un menú se va con él: se vuelve a su botón.
  const menu = activo.closest('[role="menu"]')
  const quien = menu ? document.getElementById(menu.getAttribute('aria-labelledby') ?? '') : activo
  return [quien, encabezadoDe(quien), ...deLaAbierta, document.querySelector('h1')]
}

/**
 * Al cerrar, el foco regresa a quien la abrió o, si ya no está, a su encabezado. Se abren con estado, sin el `Trigger` de Radix, y el foco caía al
 * <body>: con el teclado, el siguiente Tab empezaba desde el principio de la página.
 */
function useFocoDeVuelta(abierta: boolean) {
  const lugares = useRef<Lugares>([])
  const estaba = useRef(false)
  // Al pintar y no en un efecto: ahí el botón ya se apagó (al abrir se relee) o el menú ya se fue, y el navegador les quitó el foco.
  if (abierta && !estaba.current) lugares.current = deLaAbierta = aDondeRegresar()
  estaba.current = abierta
  return (e: Event) => {
    e.preventDefault()
    if (deLaAbierta === lugares.current) deLaAbierta = []
    // Ya lo tiene otra ventana.
    if (document.activeElement !== document.body) return
    const quien = lugares.current.find(el => el?.isConnected)
    const destino = lugares.current.find(usable)
    if (!quien || !destino) return
    if (destino.tabIndex < 0) destino.tabIndex = -1 // un encabezado no recibe el foco sin él
    destino.focus({ preventScroll: true })
    if (destino === quien) return
    // Apagado mientras se relee lo que se guardó: vuelve cuando se prenda, si la persona no se ha ido a otro lado.
    new MutationObserver((_, espera) => {
      if (!usable(quien)) return
      espera.disconnect()
      if (document.activeElement === destino) quien.focus({ preventScroll: true })
    }).observe(quien, { attributeFilter: ['disabled'] })
  }
}

/** Como las otras confirmaciones de la ficha: mientras el SERVIDOR no contesta, se queda abierta con su botón apagado. */
export function Ventana(props: VentanaProps) {
  const { tour, abierta, onCerrar, titulo, descripcion, boton, esperando, ocupado, falta, apagado, onAceptar } = props
  const { destructivo, salir, conCampos, aviso, children } = props
  const { t: tCommon } = useTranslation()
  const estilo = useLoQueSeVe(conCampos && abierta)
  const alCerrarse = useFocoDeVuelta(abierta)
  return (
    <AlertDialog open={abierta} onOpenChange={open => !open && !ocupado && onCerrar()}>
      <AlertDialogContent className={cn(conCampos && 'flex flex-col')} style={estilo} onCloseAutoFocus={alCerrarse}>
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
