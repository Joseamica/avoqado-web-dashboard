import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useTranslation } from 'react-i18next'

const Candado = React.createContext<{ guardando: boolean; contar: React.Dispatch<React.SetStateAction<number>> }>({
  guardando: false,
  contar: () => {},
})

/** Lo más que una ventana hace esperar. Más que el plazo del guardado seguro (20 s, hz:dffff673:D9): del guardado decide él; lo que se cuelga es releer. */
const TOPE_MS = 30_000

export const useVentanaGuardando = () => React.useContext(Candado).guardando

/**
 * Va adentro de una ventana que se cierra sola al guardar: `<NoCerrarMientras guarda={mutation.isPending} />` (hz:fefe1a4f:D4).
 *
 * Con internet lento, la persona cerraba la ventana mientras guardaba y abría otra; la respuesta de la primera cerraba la segunda y se perdía lo escrito.
 * Mientras guarda no se cierra con Escape, la ✕ ni un clic afuera; si falla, vuelve a cerrarse y lo escrito sigue ahí. La pantalla sí la cierra
 * siempre (`setOpen(false)` no pasa por aquí). Un «Cancelar» que llama a `setOpen(false)` a mano lleva su `disabled`.
 *
 * Nadie se queda encerrado: a los 30 s se puede salir, y ahí mismo dice que salir no cancela lo que ya se mandó. Lo que ya se estaba guardando cuando la
 * ventana se abrió es de otra cosa y no la frena.
 *
 * No va en lo que se puede dejar corriendo (importar, exportar, subir fotos) ni en interruptores que guardan solos.
 * La ventana tiene que llevar `open`: una que Radix abre y cierra por su cuenta no se frena desde aquí.
 */
export function NoCerrarMientras({ guarda }: { guarda: boolean }) {
  const { t } = useTranslation()
  const { contar } = React.useContext(Candado)
  const [vencio, setVencio] = React.useState(false)
  const deOtraCosa = React.useRef(guarda)
  React.useLayoutEffect(() => {
    if (!guarda) deOtraCosa.current = false
    if (!guarda || deOtraCosa.current) return
    let puesto = true
    const soltar = () => {
      if (puesto) contar(n => n - 1)
      puesto = false
    }
    contar(n => n + 1)
    const tope = setTimeout(() => {
      soltar()
      setVencio(true)
    }, TOPE_MS)
    return () => {
      clearTimeout(tope)
      soltar()
      setVencio(false)
    }
  }, [guarda, contar])
  if (!vencio) return null
  return (
    <p
      role="status"
      className="mb-2 mr-8 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground [[data-fsm-content]>&]:m-4 [[data-fsm-content]>&]:mb-0"
    >
      {t('common:stillSaving')}
    </p>
  )
}

interface PropsDeVentana {
  onOpenChange?: (abierta: boolean) => void
  children?: React.ReactNode
}

/** La raíz de Radix que respeta a `NoCerrarMientras`. Radix sólo avisa por `onOpenChange` de lo que hace la persona. */
export function conCandado<P extends PropsDeVentana>(Raiz: React.ComponentType<P>) {
  return function VentanaConCandado({ onOpenChange, ...props }: P) {
    const [cuantos, contar] = React.useState(0)
    const guardando = cuantos > 0
    const candado = React.useMemo(() => ({ guardando, contar }), [guardando])
    return (
      <Candado.Provider value={candado}>
        <Raiz {...(props as P)} onOpenChange={abierta => (abierta || !guardando) && onOpenChange?.(abierta)} />
      </Candado.Provider>
    )
  }
}

export const RaizDeVentana = conCandado(DialogPrimitive.Root)

/** El botón que cierra (la ✕, «Cancelar»), apagado mientras se guarda. */
export const CerrarVentana = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Close>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Close>
>(({ disabled, ...props }, ref) => <DialogPrimitive.Close ref={ref} disabled={useVentanaGuardando() || disabled} {...props} />)
CerrarVentana.displayName = DialogPrimitive.Close.displayName
