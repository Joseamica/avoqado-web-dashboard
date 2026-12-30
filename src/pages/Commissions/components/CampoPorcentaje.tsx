import { useState, type ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { enPorcentaje } from '../tasaDelEsquema'

type Props = Omit<ComponentProps<typeof Input>, 'type' | 'value' | 'onChange' | 'onBlur' | 'min' | 'max' | 'step'> & {
  valor: number | null
  /** La tasa en decimal, de 0 a 1; `null` si se deja vacío. */
  onCambio: (tasa: number | null) => void
}

/**
 * 🔴 DINERO: mientras se teclea se ve lo tecleado. Antes el campo pintaba la tasa ya redondeada en cada tecla: «15» pasaba por «1.0» y
 * terminaba en «1.05», y se guardaba 1.05 % (hz:15ec4b14:D15, medido en Chromium).
 */
export default function CampoPorcentaje({ valor, onCambio, ...resto }: Props) {
  const [tecleando, setTecleando] = useState<string | null>(null)
  return (
    <Input
      {...resto}
      type="number"
      min={0}
      max={100}
      step="0.01"
      value={tecleando ?? (valor === null ? '' : enPorcentaje(valor))}
      onChange={e => {
        const texto = e.target.value
        setTecleando(texto)
        onCambio(texto === '' ? null : Math.min(100, Math.max(0, Number(texto))) / 100)
      }}
      onBlur={() => setTecleando(null)}
    />
  )
}
