import * as React from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { normalizarNumero } from '@/utils/leerNumero'

type Aviso = { clave: 'commaNotTyped' } | { clave: 'notPasted'; texto: string }

/**
 * Coma en un campo de número (hz:77bc0e80:D47). Chrome en inglés y en español de México se come la coma en silencio: teclear o
 * pegar «1,5» deja 15 y «12,50» deja 1250 (medido el 8-dic). El campo sigue siendo el del navegador, con sus mínimos, su paso y
 * su valor de siempre; aquí sólo se mira la coma:
 *  · al teclear, si la coma no entró (hubo `beforeinput` y no hubo `input`), se avisa junto al campo. No se bloquea nada: en
 *    español de España la coma sí entra como decimal y no hay aviso;
 *  · al pegar un texto CON coma, se lee con el lector del panel y reemplaza lo que había: «12,50» queda 12.50, y lo que no se
 *    puede leer sin adivinar («1,500») no se pega y se dice. Sin coma, pega el navegador como siempre («15%» queda 15).
 */
function useComaEnNumero(campo: React.RefObject<HTMLInputElement | null>, activo: boolean) {
  const [aviso, setAviso] = React.useState<Aviso | null>(null)

  React.useEffect(() => {
    const el = campo.current
    if (!activo || !el) return
    let sinEntrar = false
    const antes = (e: Event) => {
      if (!(e as InputEvent).data?.includes(',')) return
      sinEntrar = true
      setTimeout(() => {
        if (sinEntrar) setAviso({ clave: 'commaNotTyped' })
        sinEntrar = false
      })
    }
    const entro = () => void (sinEntrar = false)
    el.addEventListener('beforeinput', antes)
    el.addEventListener('input', entro)
    return () => {
      sinEntrar = false
      el.removeEventListener('beforeinput', antes)
      el.removeEventListener('input', entro)
    }
  }, [campo, activo])

  // Se quita solo: a los 6 s, o si la pantalla se mueve (ya no estaría junto al campo).
  React.useEffect(() => {
    if (!aviso) return
    const quitar = () => setAviso(null)
    const reloj = setTimeout(quitar, 6000)
    window.addEventListener('scroll', quitar, true)
    window.addEventListener('resize', quitar)
    return () => {
      clearTimeout(reloj)
      window.removeEventListener('scroll', quitar, true)
      window.removeEventListener('resize', quitar)
    }
  }, [aviso])

  const pegar = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget
    const texto = e.clipboardData.getData('text').trim()
    if (e.defaultPrevented || el.readOnly || !texto.includes(',')) return
    e.preventDefault()
    const resta = texto.startsWith('-')
    const leido = normalizarNumero(resta ? texto.slice(1) : texto)
    if (leido === null) return setAviso({ clave: 'notPasted', texto: texto.slice(0, 24) })
    setAviso(null)
    const numero = (resta ? '-' : '') + leido
    // Reemplaza todo el campo: insertado junto a otro texto, Chrome le quita el punto («6.5» + «2.25» = 6.5225). `insertText` avisa
    // al formulario como una tecla y se puede deshacer; donde no existe o no dejó el número, se pone el valor directo.
    el.select()
    if (document.execCommand?.('insertText', false, numero) && el.value === numero) return
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, numero)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  return { aviso, pegar }
}

/**
 * El aviso, pegado al campo sin mover nada de la pantalla. Es sólo un letrero: no toma el foco, no atrapa Escape ni los toques, y
 * no es una capa de Radix (una capa pausaba el candado de foco de la ventana y se quedaba con el primer Escape).
 */
function AvisoDeNumero({ aviso, campo }: { aviso: Aviso; campo: React.RefObject<HTMLInputElement | null> }) {
  const { t } = useTranslation('common')
  const caja = campo.current?.getBoundingClientRect()
  if (!caja) return null
  const arriba = caja.bottom + 72 > window.innerHeight
  return createPortal(
    <div
      role="alert"
      className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-border bg-popover px-3 py-2 text-xs text-destructive shadow-md"
      style={{
        left: Math.max(8, Math.min(caja.left, window.innerWidth - 328)),
        ...(arriba ? { bottom: window.innerHeight - caja.top + 4 } : { top: caja.bottom + 4 }),
      }}
    >
      {aviso.clave === 'notPasted' ? t('numberInput.notPasted', { text: aviso.texto }) : t('numberInput.commaNotTyped')}
    </div>,
    document.body,
  )
}

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(({ className, type, onPaste, ...props }, ref) => {
  const campo = React.useRef<HTMLInputElement | null>(null)
  const asignar = React.useCallback(
    (el: HTMLInputElement | null) => {
      campo.current = el
      if (typeof ref === 'function') ref(el)
      else if (ref) ref.current = el
    },
    [ref],
  )
  const { aviso, pegar } = useComaEnNumero(campo, type === 'number')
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
        onPaste={
          type === 'number'
            ? e => {
                onPaste?.(e)
                pegar(e)
              }
            : onPaste
        }
      />
      {aviso && <AvisoDeNumero aviso={aviso} campo={campo} />}
    </>
  )
})
Input.displayName = 'Input'

export { Input }
