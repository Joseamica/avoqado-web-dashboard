import { forwardRef, useState, type ComponentProps, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { aMedias } from './campos'

const HACE_SIGLOS = '2000-01-01'

/** Un día, con su etiqueta. Lo que esté mal lo dice quien lo usa. */
export const CampoDeDia = forwardRef<HTMLInputElement, ComponentProps<'input'> & { id: string; etiqueta: string }>(
  ({ etiqueta, ...campo }, ref) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={campo.id}>{etiqueta}</Label>
      <Input ref={ref} type="date" min={HACE_SIGLOS} max="9999-12-31" data-tour={campo.id} {...campo} />
    </div>
  ),
)
CampoDeDia.displayName = 'CampoDeDia'

interface Props {
  valor: string
  onCambio: (dia: string) => void
  /** Lo que dijo el SERVIDOR, o que falta escogerlo. */
  error?: string
  /** El hoy de la sucursal. Antes de ése, o a medias, no vale: `valor < minimo` los cubre a todos. */
  minimo: string
}

/** Para llevar a la persona ahí. */
export const ID_DEL_DIA = 'work-order-due-on'
const ID_DEL_ERROR = `${ID_DEL_DIA}-error`

/** Qué día paga quien ya se lo llevó y todavía debe. */
export function DiaDePago({ valor, onCambio, error, minimo }: Props) {
  const { t } = useTranslation('workOrders')
  const [mal, setMal] = useState(false)
  // Un campo que estaba vacío no avisa que quedó a medias (Chromium): se le pregunta tras cada tecla y al salir.
  const revisar = (e: SyntheticEvent<HTMLInputElement>) => setMal(aMedias(e.currentTarget))
  const dice = mal && valor < HACE_SIGLOS ? t('detail.date.dayIncomplete') : valor && valor < minimo ? t('detail.money.dueOn.past') : error
  return (
    <div className="flex flex-col gap-1.5">
      <CampoDeDia
        id={ID_DEL_DIA}
        etiqueta={t('detail.money.dueOn.label')}
        className="md:text-base"
        min={minimo}
        value={valor}
        onChange={e => {
          onCambio(e.target.value)
          revisar(e)
        }}
        onKeyUp={revisar}
        onBlur={revisar}
        aria-invalid={!!dice || undefined}
        aria-describedby={dice ? ID_DEL_ERROR : undefined}
      />
      {dice && (
        <p id={ID_DEL_ERROR} role="alert" className="text-sm text-destructive">
          {dice}
        </p>
      )}
    </div>
  )
}
