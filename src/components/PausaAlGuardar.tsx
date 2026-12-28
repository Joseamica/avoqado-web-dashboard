import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { getConnectionStatus, subscribeToConnection } from '@/api'
import { Button } from '@/components/ui/button'

/** Lo que tarda casi siempre en resolverse solo: antes no se ve nada, para no asustar con un parpadeo. */
const SE_VE_MS = 2000
const LO_DE_LA_PERSONA = [
  ...['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click'],
  // Sin esto, un campo que guarda al perder el foco mandaría lo que va a medias, y Radix seleccionaría todo lo escrito.
  ...['focusin', 'focusout'],
]

/** Nada de lo de abajo se entera de lo que pase aquí: Radix cierra sus ventanas con un clic o un Escape de fuera, y el panel tiene atajos. */
function callar(e: Event) {
  if (e.type === 'click' && (e.target as Element).closest?.('button')) return
  e.stopImmediatePropagation()
  if (e instanceof KeyboardEvent && e.key === 'Escape') e.preventDefault()
}

/**
 * La página en pausa mientras no se sabe si un cambio quedó guardado (hz:dffff673:D9; `lib/guardadoSeguro.ts`).
 *
 * Se perdió la respuesta de un guardado y todavía se está averiguando. Si la persona siguiera tocando, lo viejo caería encima de lo nuevo: un precio que
 * ya descartó, una ventana que se cierra sola, algo que escribió y se borra. Es lo que hace un documento de Google sin conexión: se ve, no se edita.
 * Se quita sola. Para no esperar, se recarga: muere lo que estaba en memoria y al volver un aviso dice en qué quedó.
 */
export function PausaAlGuardar() {
  const pausa = useSyncExternalStore(subscribeToConnection, () => getConnectionStatus().pausa)
  // En `body` y hasta que hace falta: al abrirse, las ventanas de Radix esconden de los lectores de pantalla lo que ya estaba ahí.
  return pausa ? createPortal(<Pausa />, document.body) : null
}

function Pausa() {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  const [seVe, setSeVe] = useState(false)

  useLayoutEffect(() => {
    const dialogo = ref.current!
    if (!dialogo.showModal) return // Safari de antes de 2022: sin pausa, como antes de esto
    LO_DE_LA_PERSONA.forEach(que => window.addEventListener(que, callar, true))
    dialogo.showModal()
    dialogo.focus() // y no su botón: quien estaba escribiendo recargaría con un espacio
    return () => {
      dialogo.close() // regresa el foco a donde estaba
      LO_DE_LA_PERSONA.forEach(que => window.removeEventListener(que, callar, true))
    }
  }, [])
  useEffect(() => {
    const reloj = setTimeout(() => setSeVe(true), SE_VE_MS)
    return () => clearTimeout(reloj)
  }, [])

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby="pausa-al-guardar"
      onCancel={e => e.preventDefault()}
      // `pointer-events`: una ventana de Radix abierta los apaga en todo `body`.
      className={`pointer-events-auto m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-transparent p-0 text-foreground outline-none ${
        seVe ? 'backdrop:bg-background/80' : 'backdrop:bg-transparent'
      }`}
    >
      {seVe && (
        <div className="space-y-4 rounded-2xl border border-input bg-background p-6 shadow-lg" role="status">
          <h2 id="pausa-al-guardar" className="flex items-center gap-2 text-lg font-semibold">
            <Loader2 className="h-5 w-5 animate-spin" />
            {t('guardado.pausa')}
          </h2>
          <p className="text-sm">{t('guardado.pausaPorque')}</p>
          <p className="text-sm text-muted-foreground">{t('guardado.pausaSalida')}</p>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            {t('guardado.pausaRecargar')}
          </Button>
        </div>
      )}
    </dialog>
  )
}
