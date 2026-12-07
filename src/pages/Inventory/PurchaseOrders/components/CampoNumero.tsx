import { useEffect, useState } from 'react'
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
}

/** El número leído, o por qué no se puede guardar. */
function leer(texto: string, maxDecimales?: number): { n: number | null; aviso: 'unreadableNumber' | 'tooManyDecimals' | null } {
  const limpio = normalizarNumero(texto)
  if (limpio === null) return { n: null, aviso: 'unreadableNumber' }
  if (maxDecimales != null && decimalesDe(limpio) > maxDecimales) return { n: null, aviso: 'tooManyDecimals' }
  return { n: Number(limpio), aviso: null }
}

const mismo = (a: number | undefined, b: number | null) => a != null && b != null && Math.abs(a - b) < 1e-9

/**
 * Campo de número de Compras (D43, hz:77bc0e80:D43). Guarda lo que la persona escribió, tal cual, y al formulario le pasa el
 * número leído. Lo que no se puede leer («1,500», «1.250,50») nunca se recorta: llega como `NaN`, el campo se marca en rojo
 * al salir de él con el aviso, y el asistente no deja guardar.
 */
export function CampoNumero({ value, onChange, onBlur, className, vacioEsNulo, maxDecimales, ...props }: Props) {
  const { t } = useTranslation('purchaseOrders')
  const [texto, setTexto] = useState(value ? String(value) : '')
  const [salio, setSalio] = useState(false)

  // Un cambio que no viene de este campo (duplicar una orden, limpiar el formulario) se pinta; lo que se escribió aquí no se toca.
  useEffect(() => {
    if (value == null || Number.isNaN(value)) return
    if (mismo(value, leer(texto).n) || (!value && texto.trim() === '')) return
    setTexto(value ? String(value) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo cuando cambia el número de afuera
  }, [value])

  const { aviso } = texto.trim() === '' ? { aviso: null } : leer(texto, maxDecimales)
  const ilegible = aviso !== null
  return (
    <div>
      <Input
        {...props}
        type="text"
        inputMode="decimal"
        value={texto}
        aria-invalid={salio && ilegible}
        className={cn(className, salio && ilegible && 'border-destructive')}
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
      {salio && aviso && <p className="mt-1 text-xs text-destructive">{t(`validation.${aviso}`, { n: maxDecimales })}</p>}
    </div>
  )
}
