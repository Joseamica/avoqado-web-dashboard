import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { HandPlatter, Loader2, Pencil, Plus } from 'lucide-react'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import {
  createServiceCharge,
  listServiceCharges,
  updateServiceCharge,
  type ServiceCharge,
  type ServiceChargeInput,
} from '@/services/serviceCharge.service'
import { Currency } from '@/utils/currency'
import { decimalesDe, normalizarNumero } from '@/utils/leerNumero'

/**
 * Ajustes → Cobros por servicio (hz:bbceb700:D9): el catálogo que la tablet y la terminal ofrecen en una mesa. Va con Servicio de mesas.
 * Se apaga, no se borra; una cuenta que ya lo trae conserva su valor.
 */

interface FormState {
  name: string
  type: ServiceCharge['type']
  value: string
  solo: boolean
  personas: string
}

/** La misma regla que `serviceCharge.schema.ts` del SERVIDOR: la propina es voluntaria y va por su propio flujo. */
const esPropina = (texto: string) => /(^|[^a-z])(propinas?|tips?|gratuit(y|ies))(?![a-z])/i.test(texto.normalize('NFD').replace(/\p{M}/gu, ''))
const VACIO: FormState = { name: '', type: 'PERCENTAGE', value: '', solo: false, personas: '' }

export default function ServiceCharges() {
  const { t } = useTranslation('serviceCharges')
  const { toast } = useToast()
  const { venueId } = useCurrentVenue()
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const canManage = can('service-charges:manage')

  const [abierto, setAbierto] = useState(false)
  const [editing, setEditing] = useState<ServiceCharge | null>(null)
  const [form, setForm] = useState<FormState>(VACIO)
  const [error, setError] = useState<{ campo: 'name' | 'value' | 'personas'; texto: string } | null>(null)

  const query = useQuery({
    queryKey: ['service-charges', venueId],
    queryFn: () => listServiceCharges(venueId!),
    enabled: !!venueId,
  })
  const cobros = query.data

  // Dos toques en el mismo instante llegan antes de que `isPending` apague el botón. Se suelta en la mutación, no en cada `mutate`.
  const guardando = useRef(false)
  const guardar = useMutation({
    mutationFn: ({ cobro, input }: { cobro: ServiceCharge | null; input: Partial<ServiceChargeInput> & { active?: boolean } }) =>
      cobro
        ? updateServiceCharge(venueId!, cobro.id, { ...input, expectedUpdatedAt: cobro.updatedAt })
        : createServiceCharge(venueId!, input as ServiceChargeInput),
    onSuccess: (_r, { cobro }) => {
      toast({ title: t(cobro ? 'toast.updated' : 'toast.created') })
      setAbierto(false)
    },
    onError: (e: unknown) => {
      const data = (e as { response?: { data?: { message?: string; code?: string } } })?.response?.data
      // Sin respuesta del servidor pudo guardarse: el título no dice que no.
      toast({
        variant: 'destructive',
        title: t(data?.message ? 'toast.error' : 'toast.unconfirmed'),
        description: data?.message ?? t('toast.unconfirmedHint'),
      })
      // Alguien más lo cambió: lo escrito parte de datos viejos. Se cierra y la lista recargada enseña cómo quedó.
      if (data?.code === 'SERVICE_CHARGE_CHANGED') setAbierto(false)
    },
    onSettled: () => {
      guardando.current = false
      return queryClient.invalidateQueries({ queryKey: ['service-charges', venueId] })
    },
  })

  const abrir = (cobro: ServiceCharge | null) => {
    setEditing(cobro)
    setError(null)
    setForm(
      cobro
        ? {
            name: cobro.name,
            type: cobro.type,
            value: String(cobro.value),
            solo: cobro.autoApplyMinCovers !== null,
            personas: cobro.autoApplyMinCovers === null ? '' : String(cobro.autoApplyMinCovers),
          }
        : VACIO,
    )
    setAbierto(true)
  }
  const cambiar = (cambio: Partial<FormState>) => {
    setError(null)
    setForm(f => ({ ...f, ...cambio }))
  }

  const enviar = () => {
    if (guardando.current) return
    const name = form.name.trim()
    if (!name) return setError({ campo: 'name', texto: t('form.nameRequired') })
    if (esPropina(name)) return setError({ campo: 'name', texto: t('form.nameIsTip') })
    const escrito = normalizarNumero(form.value)
    const value = escrito === null ? NaN : Number(escrito)
    // Sin decimales en el %: las tablets y terminales instaladas lo enseñan redondeado (12.5 → «12%» en una y «13%» en la otra).
    const [minimo, tope, decimales] = form.type === 'PERCENTAGE' ? [1, 100, 0] : [0.01, 99999.99, 2]
    if (!(value >= minimo && value <= tope) || decimalesDe(escrito!) > decimales) {
      return setError({ campo: 'value', texto: t(form.type === 'PERCENTAGE' ? 'form.percentInvalid' : 'form.amountInvalid') })
    }
    const personas = /^\d+$/.test(form.personas.trim()) ? Number(form.personas) : NaN
    if (form.solo && !(personas >= 1 && personas <= 200)) return setError({ campo: 'personas', texto: t('form.coversInvalid') })

    guardando.current = true
    guardar.mutate({ cobro: editing, input: { name, type: form.type, value, autoApplyMinCovers: form.solo ? personas : null } })
  }

  const prender = (cobro: ServiceCharge, active: boolean) => {
    if (guardando.current) return
    guardando.current = true
    guardar.mutate({ cobro, input: { active } })
  }

  if (!venueId) return null

  const mensaje = (campo: string) =>
    error?.campo === campo ? (
      <p id={`sc-${campo}-error`} role="alert" className="text-sm text-destructive">
        {error.texto}
      </p>
    ) : null
  const conError = (campo: string) => (error?.campo === campo ? { 'aria-invalid': true, 'aria-describedby': `sc-${campo}-error` } : {})

  const seccion = (titulo: string, filas: ServiceCharge[]) => (
    <div>
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">{titulo}</h2>
      <Card className="border-input">
        <CardContent className="p-0">
          {filas.map(cobro => (
            <div key={cobro.id} className="flex items-center justify-between gap-3 border-b border-input px-4 py-3 last:border-b-0">
              <div className="min-w-0">
                <p className="break-words font-medium">{cobro.name}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {cobro.type === 'PERCENTAGE' ? `${cobro.value} %` : Currency(cobro.value)}
                  {' · '}
                  {cobro.autoApplyMinCovers === null ? t('list.manual') : t('list.auto', { count: cobro.autoApplyMinCovers })}
                </p>
              </div>
              {canManage && (
                <div className="flex shrink-0 items-center gap-2">
                  <Button variant="ghost" size="icon" aria-label={t('list.edit', { name: cobro.name })} onClick={() => abrir(cobro)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Switch
                    checked={cobro.active}
                    disabled={guardar.isPending}
                    onCheckedChange={active => prender(cobro, active)}
                    aria-label={t('list.toggle', { name: cobro.name })}
                  />
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )

  const encendidos = cobros?.filter(c => c.active) ?? []
  const otrosSolos = encendidos.filter(c => c.autoApplyMinCovers !== null && c.id !== editing?.id)
  const apagados = cobros?.filter(c => !c.active) ?? []

  return (
    <FeatureGate feature="TABLE_SERVICE">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-xl">
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <HandPlatter className="h-6 w-6" /> {t('title')}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
          </div>
          {canManage && (
            <Button onClick={() => abrir(null)} data-tour="service-charges-new">
              <Plus className="mr-1 h-4 w-4" />
              {t('newButton')}
            </Button>
          )}
        </div>

        {query.isLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label={t('loading')} />
          </div>
        ) : (
          <>
            <AvisoDeCarga query={query} hayDatos={cobros !== undefined} />
            {cobros?.length === 0 && !falloDeCarga(query) && (
              <Card className="border-input">
                <CardContent className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {t(canManage ? 'empty' : 'emptyReadOnly')}
                </CardContent>
              </Card>
            )}
            {encendidos.length > 0 && seccion(t('sections.active'), encendidos)}
            {apagados.length > 0 && seccion(t('sections.inactive'), apagados)}
          </>
        )}

        <FullScreenModal
          open={abierto}
          onClose={() => !guardar.isPending && setAbierto(false)}
          closeDisabled={guardar.isPending}
          title={t(editing ? 'form.editTitle' : 'form.createTitle')}
          subtitle={t('title')}
          contentClassName="bg-muted/30"
          actions={
            <Button onClick={enviar} disabled={guardar.isPending} data-tour="service-charges-save">
              {guardar.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {t(guardar.isPending ? 'form.saving' : 'form.save')}
            </Button>
          }
        >
          <fieldset disabled={guardar.isPending} className="mx-auto flex max-w-2xl flex-col gap-6 p-4 md:p-6">
            <div className="flex flex-col gap-6 rounded-2xl border border-border/50 bg-card p-6">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sc-name">{t('form.name')}</Label>
                <Input
                  id="sc-name"
                  className="h-12 text-base"
                  value={form.name}
                  maxLength={60}
                  placeholder={t('form.namePlaceholder')}
                  onChange={e => cambiar({ name: e.target.value })}
                  {...conError('name')}
                />
                {mensaje('name')}
              </div>

              <div className="flex flex-col gap-3">
                <Label id="sc-type">{t('form.type')}</Label>
                <RadioGroup
                  aria-labelledby="sc-type"
                  className="flex flex-wrap gap-x-6 gap-y-3"
                  value={form.type}
                  onValueChange={v => cambiar({ type: v as ServiceCharge['type'] })}
                >
                  {(['PERCENTAGE', 'FIXED_AMOUNT'] as const).map(tipo => (
                    <div key={tipo} className="flex items-center gap-2">
                      <RadioGroupItem id={`sc-${tipo}`} value={tipo} />
                      <Label htmlFor={`sc-${tipo}`} className="font-normal">
                        {t(`form.types.${tipo}`)}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sc-value">{t(form.type === 'PERCENTAGE' ? 'form.percent' : 'form.amount')}</Label>
                <Input
                  id="sc-value"
                  inputMode="decimal"
                  autoComplete="off"
                  className="h-12 max-w-48 text-base"
                  value={form.value}
                  placeholder={form.type === 'PERCENTAGE' ? '10' : '250.00'}
                  onChange={e => cambiar({ value: e.target.value })}
                  {...conError('value')}
                />
                {mensaje('value')}
                <p className="text-sm text-muted-foreground">{t('form.taxHint')}</p>
                <p className="text-sm text-muted-foreground">{t('form.invoiceHint')}</p>
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label htmlFor="sc-auto">{t('form.auto')}</Label>
                    <p className="text-sm text-muted-foreground">{t('form.autoHint')}</p>
                  </div>
                  <Switch id="sc-auto" checked={form.solo} onCheckedChange={solo => cambiar({ solo })} />
                </div>
                {form.solo && (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="sc-personas">{t('form.covers')}</Label>
                      <Input
                        id="sc-personas"
                        inputMode="numeric"
                        autoComplete="off"
                        className="h-12 max-w-48 text-base"
                        value={form.personas}
                        placeholder="8"
                        onChange={e => cambiar({ personas: e.target.value })}
                        {...conError('personas')}
                      />
                      {mensaje('personas')}
                    </div>
                    {otrosSolos.length > 0 && (
                      <p className="text-sm font-medium">{t('form.stacks', { names: otrosSolos.map(c => `«${c.name}»`).join(', ') })}</p>
                    )}
                    <p className="text-sm text-muted-foreground">{t('form.consent')}</p>
                    <p className="text-sm text-muted-foreground">{t('form.offline')}</p>
                  </>
                )}
              </div>

              {editing && <p className="text-sm text-muted-foreground">{t('form.keepsOld')}</p>}
            </div>
          </fieldset>
        </FullScreenModal>
      </div>
    </FeatureGate>
  )
}
