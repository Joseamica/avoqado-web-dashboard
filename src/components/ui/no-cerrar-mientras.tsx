import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'

interface EstadoDelCandado {
  guardando: boolean
  contar: React.Dispatch<React.SetStateAction<number>>
  /** El contenido de la ventana: lo pone `conQuieta`. */
  ventana: React.MutableRefObject<HTMLElement | null>
  /** Lo último de la ventana que tuvo el foco. */
  enfocado: React.MutableRefObject<HTMLElement | null>
  aquietar: () => () => void
}

const Candado = React.createContext<EstadoDelCandado>({
  guardando: false,
  contar: () => {},
  ventana: { current: null },
  enfocado: { current: null },
  aquietar: () => () => {},
})

interface PropsDelCandado {
  guarda: boolean
  sePuedeSalir?: boolean
  tambienAlAbrir?: boolean
}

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
 * se cierra, pero sus campos siguen quietos porque se manda lo que ya se confirmó. Un «Cancelar» hecho a mano lleva ahí `data-cierra-ventana`.
 *
 * No ofrece salida aunque tarde: soltarla deja viva una respuesta que toca lo que la persona haga después, y recargar corta a la mitad lo que manda
 * varias peticiones. De un guardado en duda se encarga el guardado seguro (hz:dffff673:D9). Lo que ya se estaba guardando cuando la ventana se abrió es
 * de otra cosa y no la frena; con `tambienAlAbrir` sí, para la que se cierra a medio guardar y al reabrirla enseña lo mismo.
 *
 * No va en lo que se puede dejar corriendo (exportar, subir fotos; importar sí lo lleva si puede preguntar algo, como el menú) ni en interruptores que guardan solos.
 * La ventana tiene que llevar `open`: una que Radix abre y cierra por su cuenta no se frena desde aquí.
 */
export function NoCerrarMientras({ guarda, sePuedeSalir = false, tambienAlAbrir = false }: PropsDelCandado) {
  const { contar, aquietar } = React.useContext(Candado)
  const deOtraCosa = React.useRef(guarda && !tambienAlAbrir)
  // `useEffect` y no `useLayoutEffect`: al montarse junto con la ventana, el `ref` del contenido se pone después de los efectos de adentro.
  React.useEffect(() => {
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

const CONTROLES = 'button, a, input, select, textarea, [contenteditable="true"], [role="button"], [role="combobox"], [role="slider"]'
const SE_RECORREN = '[data-fsm-content], [class*="overflow-y-auto"], [class*="overflow-auto"]'
const AVISOS = '[role="status"], [role="alert"], [aria-live]'
const SE_ABREN = `[data-cierra-ventana], ${SE_RECORREN}, ${AVISOS}`

/**
 * Los pedazos de la ventana que se quedan quietos: todos, menos los botones que la cierran y los avisos («Sin conexión: …»), que un lector de pantalla
 * tiene que seguir leyendo. Lo que se recorre se abre: `inert` en él mismo también frenaría la rueda y el dedo.
 */
const pedazos = (de: Element): Element[] =>
  [...de.children].flatMap(e => {
    if (e.matches('[data-cierra-ventana]')) return []
    if (e.matches(CONTROLES)) return [e]
    if (e.matches(AVISOS)) return [...e.querySelectorAll(CONTROLES)]
    return e.matches(SE_ABREN) || e.querySelector(SE_ABREN) ? pedazos(e) : [e]
  })

/**
 * Deja quieto el contenido y devuelve cómo soltarlo. Es `inert` y no `<fieldset disabled>`: también frena los selectores de Radix, los calendarios, arrastrar
 * una foto y lo que no es un control nativo.
 */
function dejarQuieto(contenido: HTMLElement, enfocado: HTMLElement | null) {
  const quietos = new Set<Element>()
  const soltar = (e: Element) => ['inert', 'data-quieto'].forEach(a => e.removeAttribute(a))
  const repasar = () => {
    const ahora = new Set(pedazos(contenido))
    for (const e of quietos) if (!ahora.has(e) && quietos.delete(e)) soltar(e)
    for (const e of ahora) {
      if (quietos.has(e) || e.hasAttribute('inert')) continue
      quietos.add(e)
      ;['inert', 'data-quieto'].forEach(a => e.setAttribute(a, ''))
    }
  }
  repasar()
  // Lo que aparece mientras guarda (al girar la tableta cambia toda la vista) también se queda quieto.
  const observador = new MutationObserver(repasar)
  observador.observe(contenido, { childList: true, subtree: true })

  // El foco se queda en la ventana y no en la página de atrás. Suele estar en `body`: el botón de guardar ya se apagó.
  // La página de atrás es la que Radix esconde con `aria-hidden`; una ventana encima de ésta no lo está.
  const enfocar = (e: HTMLElement) => e.focus({ preventScroll: true })
  const sinFoco = () => {
    const foco = document.activeElement
    return !foco || foco === document.body || (!contenido.contains(foco) && !!foco.closest('[aria-hidden="true"]'))
  }
  const loPierde = sinFoco() || [...quietos].some(e => e.contains(document.activeElement))
  if (loPierde) enfocar(contenido)
  const alTabular = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !sinFoco()) return
    e.preventDefault()
    enfocar(contenido)
  }
  document.addEventListener('keydown', alTabular, true)
  // Un menú que se cierra regresa el foco a su botón, en la página de atrás: ahí Enter lo volvería a abrir.
  const alEnfocar = () => sinFoco() && enfocar(contenido)
  document.addEventListener('focusin', alEnfocar)

  return () => {
    observador.disconnect()
    document.removeEventListener('keydown', alTabular, true)
    document.removeEventListener('focusin', alEnfocar)
    quietos.forEach(soltar)
    // Si falló, el foco regresa a donde estaba. Un turno después: el botón de guardar todavía está apagado aquí.
    if (loPierde) queueMicrotask(() => (sinFoco() || document.activeElement === contenido) && enfocado && enfocar(enfocado))
  }
}

function useQuieta() {
  const ventana = React.useRef<HTMLElement | null>(null)
  const enfocado = React.useRef<HTMLElement | null>(null)
  const cuantos = React.useRef(0)
  const soltar = React.useRef(() => {})
  const aquietar = React.useCallback(() => {
    const contenido = ventana.current
    if (!contenido) return () => {}
    if (cuantos.current++ === 0) soltar.current = dejarQuieto(contenido, enfocado.current)
    return () => {
      if (--cuantos.current === 0) soltar.current()
    }
  }, [])
  return { ventana, enfocado, aquietar }
}

/** El contenido de Radix que le dice a `NoCerrarMientras` qué dejar quieto. */
export function conQuieta<C extends React.ElementType>(Contenido: C) {
  const ContenidoQuieto = React.forwardRef<React.ElementRef<C>, React.ComponentPropsWithoutRef<C>>((props, ref) => {
    const { ventana, enfocado } = React.useContext(Candado)
    const poner = React.useCallback(
      (nodo: HTMLElement | null) => {
        // No se borra al soltarlo: si `ref` cambia, React lo suelta y lo vuelve a poner después de los efectos de los hijos.
        if (nodo) ventana.current = nodo
        if (typeof ref === 'function') ref(nodo as React.ElementRef<C>)
        else if (ref) ref.current = nodo as React.ElementRef<C>
      },
      [ref, ventana],
    )
    const onFocusCapture = (e: React.FocusEvent<HTMLElement>) => {
      // React también pasa por aquí el foco de una ventana encima, que no es hija de ésta en la página.
      if (e.target !== ventana.current && ventana.current?.contains(e.target)) enfocado.current = e.target
      ;(props as React.HTMLAttributes<HTMLElement>).onFocusCapture?.(e)
    }
    return React.createElement(Contenido, { ...props, onFocusCapture, ref: poner } as React.ComponentProps<C>)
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
    const { ventana, enfocado, aquietar } = useQuieta()
    const candado = React.useMemo(() => ({ guardando, contar, ventana, enfocado, aquietar }), [guardando, ventana, enfocado, aquietar])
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
