import * as React from 'react'
import { useTranslation } from 'react-i18next'

import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { normalizarNumero } from '@/utils/leerNumero'

type Aviso = { clave: 'commaNotTyped' } | { clave: 'notPasted'; texto: string }

/** Lo que el navegador pega bien solo: un número con punto decimal (o en notación científica). */
const NUMERO_LLANO = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i

/**
 * Coma en un campo de número (hz:77bc0e80:D47). Chrome en inglés y en español de México se come la coma en silencio: teclear o
 * pegar «1,5» deja 15 y «12,50» deja 1250 (medido el 8-dic). El campo sigue siendo el del navegador, con sus mínimos, su paso y
 * su valor de siempre; aquí sólo se mira lo que entra:
 *  · al teclear, si la coma no entró (hubo `beforeinput` y no hubo `input`), se avisa junto al campo. No se bloquea nada: en
 *    español de España la coma sí entra como decimal y no hay aviso;
 *  · al pegar algo que no es un número llano, se lee con el lector del panel: «12,50» entra como 12.50, y lo que no se puede
 *    leer sin adivinar («1,500») no se pega y se dice.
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
      el.removeEventListener('beforeinput', antes)
      el.removeEventListener('input', entro)
    }
  }, [campo, activo])

  React.useEffect(() => {
    if (!aviso) return
    const reloj = setTimeout(() => setAviso(null), 6000)
    return () => clearTimeout(reloj)
  }, [aviso])

  const pegar = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget
    const texto = e.clipboardData.getData('text').trim()
    if (e.defaultPrevented || el.readOnly || NUMERO_LLANO.test(texto)) return
    e.preventDefault()
    const resta = texto.startsWith('-')
    const leido = normalizarNumero(resta ? texto.slice(1) : texto)
    if (leido === null) return setAviso({ clave: 'notPasted', texto: texto.slice(0, 24) })
    setAviso(null)
    const numero = (resta ? '-' : '') + leido
    // `insertText` respeta el cursor y lo seleccionado, y avisa al formulario como una tecla. Donde no existe, se reemplaza el valor.
    if (document.execCommand?.('insertText', false, numero)) return
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, numero)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  return { aviso, pegar, cerrar: () => setAviso(null) }
}

/** El aviso, pegado debajo del campo sin mover nada de la pantalla. Se quita solo. */
function AvisoDeNumero({ aviso, campo, cerrar }: { aviso: Aviso; campo: React.RefObject<HTMLInputElement | null>; cerrar: () => void }) {
  const { t } = useTranslation('common')
  return (
    <Popover open onOpenChange={abierto => !abierto && cerrar()}>
      <PopoverAnchor virtualRef={campo as React.RefObject<HTMLInputElement>} />
      <PopoverContent
        role="alert"
        side="bottom"
        align="start"
        className="w-auto max-w-xs px-3 py-2 text-xs text-destructive"
        onOpenAutoFocus={e => e.preventDefault()}
        onCloseAutoFocus={e => e.preventDefault()}
        onInteractOutside={e => e.preventDefault()}
      >
        {aviso.clave === 'notPasted' ? t('numberInput.notPasted', { text: aviso.texto }) : t('numberInput.commaNotTyped')}
      </PopoverContent>
    </Popover>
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
  const { aviso, pegar, cerrar } = useComaEnNumero(campo, type === 'number')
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
      {aviso && <AvisoDeNumero aviso={aviso} campo={campo} cerrar={cerrar} />}
    </>
  )
})
Input.displayName = 'Input'

export { Input }
