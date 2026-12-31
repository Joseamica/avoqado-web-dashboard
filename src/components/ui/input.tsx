import * as React from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

// Un decimal con coma que no admite otra lectura: una o dos cifras tras la coma («12,50», «1,5», «-2,5») nunca son miles. Con
// tres («1,500», «0,125») pueden serlo en México: eso, y cualquier otro texto, se le deja al navegador.
const DECIMAL_CON_COMA = /^-?\d+,\d{1,2}$/

/**
 * Coma en un campo de número (hz:77bc0e80:D47). Chrome en inglés y en español de México se come la coma en silencio: teclear o
 * pegar «1,5» deja 15 y «12,50» deja 1250 (medido el 8-dic). El campo sigue siendo el del navegador, con sus mínimos, su paso, su
 * pegado y su valor de siempre; aquí sólo se mira lo que está por entrar (`beforeinput`):
 *  · una coma tecleada que no entró (no hubo `input`) se avisa junto al campo. No se bloquea nada: en español de España la coma
 *    sí entra como decimal y no hay aviso;
 *  · a un decimal con coma inequívoco, pegado de una pieza, se le cambia la coma por punto y lo inserta el propio navegador donde
 *    está el cursor, igual que si se hubiera copiado con punto. Cualquier otro texto entra como siempre.
 *
 * Y lo que deja de ser un número no entra (hz:f2a864fc:D8). El navegador ya rechaza las letras y el segundo punto, pero deja pasar la
 * «e» y un «-» fuera de lugar: con «100e» el campo enseña 100e, la pantalla recibe vacío y se guardaba $0 sin avisar. La «e» se frena al
 * entrar; lo demás, si dejó de ser un número, se quita y el evento no sigue: para la pantalla no pasó nada.
 */
function useAyudaEnNumero(campo: React.RefObject<HTMLInputElement | null>, activo: boolean) {
  const [aviso, setAviso] = React.useState<{ texto: 'commaNotTyped' | 'notANumber' } | null>(null) // uno nuevo reinicia los 6 s

  React.useEffect(() => {
    const el = campo.current
    if (!activo || !el) return
    let sinEntrar = false
    let anterior = ''
    let resto = ''
    const antes = (ev: Event) => {
      const e = ev as InputEvent
      anterior = el.value
      resto = anterior.replace(String(document.getSelection()), '') // lo que queda del número: lo seleccionado se reemplaza
      if (e.cancelable && /e/i.test(e.data ?? '')) {
        e.preventDefault()
        return setAviso({ texto: 'notANumber' })
      }
      if (!e.data?.includes(',')) return
      const decimal = e.data.trim()
      // Sólo donde se puede hacer bien: se puede frenar (no es el teclado componiendo), no es algo soltado con el ratón y el cursor
      // está en este campo.
      if (
        DECIMAL_CON_COMA.test(decimal) &&
        e.cancelable &&
        e.inputType !== 'insertFromDrop' &&
        document.activeElement === el &&
        document.execCommand
      ) {
        e.preventDefault()
        if (document.execCommand('insertText', false, decimal.replace(',', '.'))) return
      }
      sinEntrar = true
      setTimeout(() => {
        if (sinEntrar) setAviso({ texto: 'commaNotTyped' })
        sinEntrar = false
      })
    }
    const entro = (ev: Event) => {
      sinEntrar = false
      const { data } = ev as InputEvent
      // Sin `data` es un borrado, y «-», «.» o «-.» es un número que empieza: ésos siguen como siempre.
      if (!data || !el.validity.badInput || /^(-|-?\.)$/.test(resto + data)) return
      el.value = anterior
      ev.stopImmediatePropagation()
      setAviso({ texto: 'notANumber' })
    }
    el.addEventListener('beforeinput', antes)
    el.addEventListener('input', entro)
    return () => {
      sinEntrar = false
      el.removeEventListener('beforeinput', antes)
      el.removeEventListener('input', entro)
    }
  }, [campo, activo])

  React.useEffect(() => {
    if (!aviso) return
    const reloj = setTimeout(() => setAviso(null), 6000)
    return () => clearTimeout(reloj)
  }, [aviso])

  return aviso?.texto
}

/**
 * El aviso, pegado al campo sin mover nada de la pantalla. Es sólo un letrero: no toma el foco, no atrapa Escape ni los toques, y
 * no es una capa de Radix (una capa pausaba el candado de foco de la ventana y se quedaba con el primer Escape). Sigue al campo en
 * cada cuadro mientras dura (6 s): la ventana puede crecer o desplazarse con él a la vista.
 */
function AvisoDeNumero({ campo, texto }: { campo: React.RefObject<HTMLInputElement | null>; texto: string }) {
  const { t } = useTranslation('common')
  const letrero = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    let cuadro = 0
    // Si el campo deja de verse (quedó detrás de la cabecera o salió por un lado de la tabla), el letrero se esconde. Lo dice el
    // navegador, que recorta contra TODAS las zonas que lo contienen y en los dos ejes (hz:e0204fcf:D2); sin vigía, como antes.
    // Nace visible: en el caso común el campo está a la vista y el lector de pantalla anuncia el aviso al montarse.
    let seVe = true
    // Área > 0, no «se tocan»: al ras de la cabecera el navegador da `isIntersecting` con cero píxeles a la vista. El umbral del 1 %
    // hace que avise también al llegar a ese ras (medido en Chrome el 8-dic).
    const vigia =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(es => void (seVe = es[es.length - 1].intersectionRatio > 0), { threshold: [0, 0.01] })
    if (campo.current) vigia?.observe(campo.current)
    const colocar = () => {
      const el = letrero.current
      const caja = campo.current?.getBoundingClientRect()
      if (el && caja) {
        const alto = window.visualViewport?.height ?? window.innerHeight // con el teclado del teléfono abierto, lo que de verdad se ve
        const arriba = caja.bottom + el.offsetHeight + 8 > alto
        // sin ancho: el campo se escondió (otra pestaña)
        el.style.visibility = caja.width && seVe ? '' : 'hidden'
        el.style.left = `${Math.max(8, Math.min(caja.left, window.innerWidth - el.offsetWidth - 8))}px`
        el.style.top = `${arriba ? caja.top - el.offsetHeight - 4 : caja.bottom + 4}px`
      }
      cuadro = requestAnimationFrame(colocar)
    }
    colocar()
    return () => {
      cancelAnimationFrame(cuadro)
      vigia?.disconnect()
    }
  }, [campo])
  return createPortal(
    <div
      ref={letrero}
      role="alert"
      className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-border bg-popover px-3 py-2 text-xs text-destructive shadow-md"
    >
      {t(`numberInput.${texto}`)}
    </div>,
    document.body,
  )
}

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(({ className, type, ...props }, ref) => {
  const campo = React.useRef<HTMLInputElement | null>(null)
  const asignar = React.useCallback(
    (el: HTMLInputElement | null) => {
      campo.current = el
      if (typeof ref === 'function') ref(el)
      else if (ref) ref.current = el
    },
    [ref],
  )
  const aviso = useAyudaEnNumero(campo, type === 'number')
  return (
    <>
      <input
        type={type}
        className={cn(
          'flex h-9 w-full rounded-lg border border-input bg-transparent px-3 py-1 text-base shadow-xs transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 read-only:cursor-not-allowed read-only:opacity-50 read-only:focus-visible:ring-0 read-only:focus-visible:ring-offset-0 md:text-sm [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none',
          className,
        )}
        ref={asignar}
        {...props}
      />
      {aviso && <AvisoDeNumero campo={campo} texto={aviso} />}
    </>
  )
})
Input.displayName = 'Input'

export { Input }
