import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'

interface EstadoDelCandado {
  guardando: boolean
  contar: React.Dispatch<React.SetStateAction<number>>
  /** El contenido de la ventana: lo pone `conQuieta`. */
  ventana: React.MutableRefObject<HTMLElement | null>
  aquietar: () => () => void
}

const Candado = React.createContext<EstadoDelCandado>({
  guardando: false,
  contar: () => {},
  ventana: { current: null },
  aquietar: () => () => {},
})

export const useVentanaGuardando = () => React.useContext(Candado).guardando

/**
 * Va adentro de una ventana que se cierra sola al guardar: `<NoCerrarMientras guarda={mutation.isPending} />` (hz:fefe1a4f:D4).
 *
 * Con internet lento, la persona cerraba la ventana mientras guardaba y abría otra; la respuesta de la primera cerraba la segunda y se perdía lo escrito.
 * Mientras guarda no se cierra con Escape, la ✕ ni un clic afuera; si falla, vuelve a cerrarse y lo escrito sigue ahí. La pantalla sí la cierra
 * siempre (`setOpen(false)` no pasa por aquí). Un «Cancelar» que llama a `setOpen(false)` a mano lleva su `disabled`.
 *
 * Y tampoco se puede cambiar nada adentro (hz:3558a552:D2): lo que se escribía mientras decía «Guardando...» no iba en ese guardado, y al cerrarse la
 * ventana se perdía. Si falla, todo vuelve a responder con lo escrito. `sePuedeSalir`: el guardado no ha salido (espera la red), así que la ventana sí
 * se cierra, pero sus campos siguen quietos porque se manda lo que ya se confirmó.
 *
 * No ofrece salida aunque tarde: soltarla deja viva una respuesta que toca lo que la persona haga después, y recargar corta a la mitad lo que manda
 * varias peticiones. De un guardado en duda se encarga el guardado seguro (hz:dffff673:D9). Lo que ya se estaba guardando cuando la ventana se abrió es
 * de otra cosa y no la frena.
 *
 * No va en lo que se puede dejar corriendo (importar, exportar, subir fotos) ni en interruptores que guardan solos.
 * La ventana tiene que llevar `open`: una que Radix abre y cierra por su cuenta no se frena desde aquí.
 */
export function NoCerrarMientras({ guarda, sePuedeSalir = false }: { guarda: boolean; sePuedeSalir?: boolean }) {
  const { contar, aquietar } = React.useContext(Candado)
  const deOtraCosa = React.useRef(guarda)
  React.useLayoutEffect(() => {
    if (!guarda) deOtraCosa.current = false
    if (guarda && !deOtraCosa.current) return aquietar()
  }, [guarda, aquietar])
  React.useLayoutEffect(() => {
    if (!guarda || deOtraCosa.current || sePuedeSalir) return
    contar(n => n + 1)
    return () => contar(n => n - 1)
  }, [guarda, sePuedeSalir, contar])
  return null
}

/** Los pedazos de la ventana que se quedan quietos: todos, menos los botones que la cierran. El `main` se abre para que se pueda seguir recorriendo. */
const pedazos = (de: Element): Element[] =>
  [...de.children].flatMap(e =>
    e.matches('[data-cierra-ventana]')
      ? []
      : e.matches('[data-fsm-content]') || e.querySelector('[data-cierra-ventana]')
        ? pedazos(e)
        : [e],
  )

/** `inert` y no `<fieldset disabled>`: también frena los selectores de Radix, los calendarios, arrastrar una foto y lo que no es un control nativo. */
function useQuieta() {
  const ventana = React.useRef<HTMLElement | null>(null)
  const cuantos = React.useRef(0)
  const soltar = React.useRef(() => {})
  const aquietar = React.useCallback(() => {
    const contenido = ventana.current
    if (contenido && cuantos.current++ === 0) {
      const quietos = pedazos(contenido).filter(e => !e.hasAttribute('inert'))
      const foco = document.activeElement
      const loPierde = foco instanceof HTMLElement && quietos.some(e => e.contains(foco))
      quietos.forEach(e => ['inert', 'data-quieto'].forEach(a => e.setAttribute(a, '')))
      // El foco se queda en la ventana, no en la página de atrás; si el guardado falla, regresa a donde estaba.
      if (loPierde) contenido.focus({ preventScroll: true })
      soltar.current = () => {
        quietos.forEach(e => ['inert', 'data-quieto'].forEach(a => e.removeAttribute(a)))
        // Un turno después: el botón de guardar todavía está apagado aquí.
        if (loPierde)
          queueMicrotask(
            () => [contenido, document.body].includes(document.activeElement as HTMLElement) && foco.focus({ preventScroll: true }),
          )
      }
    }
    return () => {
      if (contenido && --cuantos.current === 0) soltar.current()
    }
  }, [])
  return { ventana, aquietar }
}

/** El contenido de Radix que le dice a `NoCerrarMientras` qué dejar quieto. */
export function conQuieta<C extends React.ElementType>(Contenido: C) {
  const ContenidoQuieto = React.forwardRef<React.ElementRef<C>, React.ComponentPropsWithoutRef<C>>((props, ref) => {
    const { ventana } = React.useContext(Candado)
    const poner = React.useCallback(
      (nodo: HTMLElement | null) => {
        // No se borra al soltarlo: si `ref` cambia, React lo suelta y lo vuelve a poner después de los efectos de los hijos.
        if (nodo) ventana.current = nodo
        if (typeof ref === 'function') ref(nodo as React.ElementRef<C>)
        else if (ref) ref.current = nodo as React.ElementRef<C>
      },
      [ref, ventana],
    )
    return React.createElement(Contenido, { ...props, ref: poner } as React.ComponentProps<C>)
  })
  ContenidoQuieto.displayName = 'ContenidoDeVentana'
  return ContenidoQuieto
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
    const { ventana, aquietar } = useQuieta()
    const candado = React.useMemo(() => ({ guardando, contar, ventana, aquietar }), [guardando, ventana, aquietar])
    return (
      <Candado.Provider value={candado}>
        <Raiz {...(props as P)} onOpenChange={abierta => (abierta || !guardando) && onOpenChange?.(abierta)} />
      </Candado.Provider>
    )
  }
}

export const RaizDeVentana = conCandado(DialogPrimitive.Root)
export const ContenidoDeVentana = conQuieta(DialogPrimitive.Content)

/** El botón que cierra (la ✕, «Cancelar»), apagado mientras se guarda. */
export const CerrarVentana = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Close>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Close>
>(({ disabled, ...props }, ref) => (
  <DialogPrimitive.Close ref={ref} data-cierra-ventana="" disabled={useVentanaGuardando() || disabled} {...props} />
))
CerrarVentana.displayName = DialogPrimitive.Close.displayName
