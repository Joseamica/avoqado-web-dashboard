import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useTranslation } from 'react-i18next'
import { Button } from './button'

const Candado = React.createContext<{ guardando: boolean; contar: React.Dispatch<React.SetStateAction<number>> }>({
  guardando: false,
  contar: () => {},
})

/** Lo mismo que el guardado seguro (hz:dffff673:D9) espera la primera respuesta. */
const TARDA_MS = 20_000

export const useVentanaGuardando = () => React.useContext(Candado).guardando

/**
 * Va adentro de una ventana que se cierra sola al guardar: `<NoCerrarMientras guarda={mutation.isPending} />` (hz:fefe1a4f:D4).
 *
 * Con internet lento, la persona cerraba la ventana mientras guardaba y abría otra; la respuesta de la primera cerraba la segunda y se perdía lo escrito.
 * Mientras guarda no se cierra con Escape, la ✕ ni un clic afuera; si falla, vuelve a cerrarse y lo escrito sigue ahí. La pantalla sí la cierra
 * siempre (`setOpen(false)` no pasa por aquí). Un «Cancelar» que llama a `setOpen(false)` a mano lleva su `disabled`.
 *
 * Nadie se queda encerrado: a los 20 s ofrece recargar la página. No se deja cerrar sin más porque la respuesta sigue viva y, al llegar, tocaría lo que
 * la persona haga después; al recargar se acaba, y se ve cómo quedó. Lo que ya se estaba guardando cuando la ventana se abrió es de otra cosa y no la
 * frena.
 *
 * No va en lo que se puede dejar corriendo (importar, exportar, subir fotos) ni en interruptores que guardan solos.
 * La ventana tiene que llevar `open`: una que Radix abre y cierra por su cuenta no se frena desde aquí.
 */
export function NoCerrarMientras({ guarda }: { guarda: boolean }) {
  const { t } = useTranslation()
  const { contar } = React.useContext(Candado)
  const [tarda, setTarda] = React.useState(false)
  const deOtraCosa = React.useRef(guarda)
  React.useLayoutEffect(() => {
    if (!guarda) deOtraCosa.current = false
    if (!guarda || deOtraCosa.current) return
    contar(n => n + 1)
    const reloj = setTimeout(() => setTarda(true), TARDA_MS)
    return () => {
      clearTimeout(reloj)
      setTarda(false)
      contar(n => n - 1)
    }
  }, [guarda, contar])
  if (!tarda) return null
  return (
    // Pegado arriba: en un formulario largo la persona está hasta abajo.
    <div
      role="status"
      className="sticky top-0 z-10 mb-2 space-y-2 rounded-lg border border-input bg-background p-3 text-sm [[data-fsm-content]>&]:top-4 [[data-fsm-content]>&]:mx-4 [[data-fsm-content]>&]:mt-4"
    >
      <p>{t('common:savingSlow')}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
        {t('common:reloadPage')}
      </Button>
    </div>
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
