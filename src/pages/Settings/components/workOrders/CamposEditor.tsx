import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { MAX_DATOS, type AvisosDeCampo, type DatoDelBorrador } from './borrador'

/** Lo que el negocio anota de cada pieza. Todo nace privado; el negocio prende lo que quiere que vea su cliente en la liga. */
export function CamposEditor({
  datos,
  onChange,
  avisos,
}: {
  datos: DatoDelBorrador[]
  onChange: (datos: DatoDelBorrador[]) => void
  avisos: AvisosDeCampo
}) {
  const { t } = useTranslation('workOrders')
  const cambiar = (i: number, cambio: Partial<DatoDelBorrador>) => onChange(datos.map((d, k) => (k === i ? { ...d, ...cambio } : d)))
  const lleno = datos.length >= MAX_DATOS

  return (
    <div className="flex flex-col gap-3" data-tour="work-orders-fields">
      {datos.map((dato, i) => {
        const name = dato.label.trim() || t('settings.fields.name', { n: i + 1 })
        return (
          <div key={i} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Input
                aria-label={t('settings.fields.name', { n: i + 1 })}
                autoComplete="off"
                className="min-w-0 flex-1 basis-full sm:basis-0"
                value={dato.label}
                onChange={e => cambiar(i, { label: e.target.value })}
                data-tour={`work-orders-field-${i + 1}`}
                {...avisos.props(`field-${i}`)}
              />
              <div className="flex flex-1 items-center justify-between gap-3 sm:flex-none">
                <div className="flex items-center gap-2">
                  <Switch
                    id={`wo-field-${i}-visible`}
                    checked={dato.visibleToCustomer}
                    onCheckedChange={visibleToCustomer => cambiar(i, { visibleToCustomer })}
                    aria-label={t('settings.fields.visibleLabel', { name })}
                  />
                  <label htmlFor={`wo-field-${i}-visible`} className="cursor-pointer text-sm text-muted-foreground">
                    {t('settings.fields.visible')}
                  </label>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 cursor-pointer"
                  onClick={() => onChange(datos.filter((_, k) => k !== i))}
                  aria-label={t('settings.remove', { name })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            {avisos.texto(`field-${i}`)}
          </div>
        )
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={lleno}
          onClick={() => onChange([...datos, { label: '', visibleToCustomer: false }])}
          data-tour="work-orders-field-add"
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('settings.fields.add')}
        </Button>
        {lleno && <p className="text-sm text-muted-foreground">{t('settings.fields.full', { max: MAX_DATOS })}</p>}
      </div>
    </div>
  )
}
