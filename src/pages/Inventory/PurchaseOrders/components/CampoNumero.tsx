import { forwardRef, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { decimalesDe, normalizarNumero } from '@/utils/leerNumero'

type Props = Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  /** El número del formulario; `NaN` cuando lo escrito no se puede leer. */
  value: number | null | undefined
  /** Recibe el número leído, 0 si el campo quedó vacío (o `null` con `vacioEsNulo`), o `NaN` si no se puede leer sin adivinar. */
  onChange: (n: number | null) => void
  /** Vacío quiere decir «sin valor» (p. ej. «Sin tope»), no 0. */
  vacioEsNulo?: boolean
  /** Los decimales que guarda el SERVIDOR (cantidad 3, %, 2): con más, se avisa en vez de dejar que la base los redondee. */
  maxDecimales?: number
  /** Si el formulario apaga Guardar por este campo, muestra el motivo desde ese momento. */
  error?: string
  /** Lo que va pegado dentro del campo (la unidad), para que el aviso de abajo no lo mueva. */
  sufijo?: React.ReactNode
}

/** El número leído, o por qué no se puede guardar. */
function leer(
  texto: string,
  maxDecimales?: number,
): { n: number | null; aviso: 'unreadableNumber' | 'tooManyDecimals' | 'negativeNumber' | null } {
  const limpio = normalizarNumero(texto)
  if (limpio === null) {
    // D56: «-1» se lee bien; lo que está mal es el signo, no las comas.
    const sinSigno = texto.trim().replace(/^-/, '')
    const negativo = sinSigno !== texto.trim() && normalizarNumero(sinSigno) !== null
    return { n: null, aviso: negativo ? 'negativeNumber' : 'unreadableNumber' }
  }
  if (maxDecimales != null && decimalesDe(limpio) > maxDecimales) return { n: null, aviso: 'tooManyDecimals' }
  const n = Number(limpio)
  // D56: tantas cifras dan `Infinity`, que viaja como `null` (en el reorden, «Sin tope»).
  return Number.isFinite(n) ? { n, aviso: null } : { n: null, aviso: 'unreadableNumber' }
}

/** El número como texto que el lector vuelve a leer: nunca «1e-8» (Codex r2: un precio de 0.00000001 se marcaba ilegible). */
const aTexto = (n: number | null | undefined) =>
  n && Number.isFinite(n) ? n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : ''

const mismo = (a: number | undefined, b: number | null) => a != null && b != null && Math.abs(a - b) < 1e-9

/**
 * Campo de número de Compras (D43, hz:77bc0e80:D43). Guarda lo que la persona escribió, tal cual, y al formulario le pasa el
 * número leído. Lo que no se puede leer («1,500», «1.250,50») nunca se recorta: llega como `NaN`, el campo se marca en rojo
 * al salir de él con el aviso, y el asistente no deja guardar. Acepta `ref` para que el formulario pueda enfocar el campo con error.
 */
export const CampoNumero = forwardRef<HTMLInputElement, Props>(function CampoNumero(
  { value, onChange, onBlur, className, vacioEsNulo, maxDecimales, error, sufijo, ...props },
  ref,
) {
  const { t } = useTranslation('purchaseOrders')
  const [texto, setTexto] = useState(aTexto(value))
  const [salio, setSalio] = useState(false)

  // Un cambio que no viene de este campo (duplicar una orden, limpiar el formulario) se pinta; lo que se escribió aquí no se toca.
  useEffect(() => {
    if (Number.isNaN(value)) return
    if (value == null) {
      // Vaciado desde afuera (otra pestaña quitó el tope, se limpió el formulario; Codex r2 #5): lo escrito que se podía leer se
      // borra para no enseñar un número que ya no se va a guardar. Lo ilegible es del usuario y se queda con su aviso.
      if (leer(texto).n !== null) setTexto('')
      return
    }
    if (mismo(value, leer(texto).n) || (!value && texto.trim() === '')) return
    setTexto(aTexto(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo cuando cambia el número de afuera
  }, [value])

  const { aviso } = texto.trim() === '' ? { aviso: null } : leer(texto, maxDecimales)
  const mensaje = (salio || error) && aviso ? t(`validation.${aviso}`, { n: maxDecimales }) : error
  return (
    <div>
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          type="text"
          inputMode="decimal"
          value={texto}
          aria-invalid={!!mensaje}
          className={cn(className, mensaje && 'border-destructive')}
          onChange={e => {
            const t = e.target.value
            setTexto(t)
            onChange(t.trim() === '' ? (vacioEsNulo ? null : 0) : (leer(t, maxDecimales).n ?? NaN))
          }}
          onBlur={e => {
            setSalio(true)
            onBlur?.(e)
          }}
        />
        {sufijo}
      </div>
      {mensaje && <p className="mt-1 text-xs text-destructive">{mensaje}</p>}
    </div>
  )
})
