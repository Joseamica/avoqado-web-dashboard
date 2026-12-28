import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { paymentProviderAPI, type VenuePricingStructure } from '@/services/paymentProvider.service'
import { fechaDeVigenciaOHoy } from '../../Superadmin/components/merchant-accounts/merchant-setup-panel/fechaDeVigencia'
import { diaDeVigencia, estadosDeVersiones, useFechaDeVigencia } from '../../Superadmin/components/merchant-accounts/vigencia'
import { serverMessage } from '../../Superadmin/components/position-lock/positionLock'

const TASAS = ['debitRate', 'creditRate', 'amexRate', 'internationalRate'] as const
const TEXTOS = ['contractReference', 'notes'] as const
type Tasa = (typeof TASAS)[number]
type Campo = Tasa | 'fixedFeePerTransaction' | 'monthlyServiceFee' | (typeof TEXTOS)[number]
type Tecleado = Partial<Record<Campo, string>> & { includesTax?: boolean }

const esTasa = (campo: string): campo is Tasa => (TASAS as readonly string[]).includes(campo)
const esTexto = (campo: string) => (TEXTOS as readonly string[]).includes(campo)

/** Lo que el formulario enseña de una tarifa (de `taxRate` sale «con IVA»). */
const aLaVista = ({
  debitRate,
  creditRate,
  amexRate,
  internationalRate,
  includesTax,
  taxRate,
  fixedFeePerTransaction,
  monthlyServiceFee,
  contractReference,
  notes,
}: VenuePricingStructure) => ({
  debitRate: Number(debitRate),
  creditRate: Number(creditRate),
  amexRate: Number(amexRate),
  internationalRate: Number(internationalRate),
  includesTax,
  taxRate,
  fixedFeePerTransaction,
  monthlyServiceFee,
  contractReference,
  notes,
})

/** Lo que una tarifa nueva se lleva de la de hoy: también lo que no se enseña, porque omitido en un alta se guardaría vacío. */
const copiaDe = (tarifa: VenuePricingStructure) => ({
  ...aLaVista(tarifa),
  minimumMonthlyVolume: tarifa.minimumMonthlyVolume,
  volumePenalty: tarifa.volumePenalty,
})

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  venueId: string
  venueName?: string
  accountType: VenuePricingStructure['accountType']
  /** «Editar»: `'hoy'` corrige la que rija al abrirlo, y un id, esa programada. `null`, «Programar otra»: se elige el día y se parte de la de hoy. */
  editar: string | null
}

/** El único formulario de tarifas del negocio. La persona dice qué quiere hacer, no se deduce de la fecha (founder, 28-dic-2026: hz:a2645786:D4). */
export const VenuePricingDialog: React.FC<Props> = ({ open, onOpenChange, ...resto }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent hasTitle className="max-w-2xl max-h-[90vh] overflow-y-auto">
      {/* Se desmonta al cerrar: abrirlo otra vez empieza sin lo tecleado antes. */}
      <Formulario {...resto} cerrar={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>
)

const Formulario: React.FC<Omit<Props, 'open' | 'onOpenChange'> & { cerrar: () => void }> = ({
  venueId,
  venueName,
  accountType,
  editar,
  cerrar,
}) => {
  const { t } = useTranslation(['payment', 'common'])
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const fechaDeVigencia = useFechaDeVigencia()

  // La única lista que cuenta es ésta: se lee al abrir y otra vez al guardar. La de la pantalla puede llegar tarde o no llegar.
  const lectura = {
    queryKey: ['venue-pricing-structures', venueId, 'formulario', accountType],
    queryFn: () => paymentProviderAPI.getVenuePricingStructures({ venueId, accountType, active: true, includeScheduled: true }),
    gcTime: 0,
    // Sin internet falla y se dice; en pausa se quedaría en «Guardando…».
    networkMode: 'always' as const,
  }
  // Sin releer al volver a la pestaña: los números no cambian solos a media captura, se comprueban al guardar.
  const versionesQuery = useQuery({ ...lectura, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false })
  const versiones = versionesQuery.data ?? []
  const hoy = fechaDeVigenciaOHoy('')
  const [diaElegido, setDia] = useState<string>()
  const estadosDe = (lista: VenuePricingStructure[]) => estadosDeVersiones(lista, () => accountType)
  const laDeHoy = (lista: VenuePricingStructure[]) => {
    const estados = estadosDe(lista)
    return lista.find(v => estados.get(v.id) === 'rige')
  }
  const deHoy = laDeHoy(versiones)
  const dia = diaElegido ?? (deHoy ? '' : hoy)

  // La que se corrige: la elegida o, al programar, la que ya empieza ese día. Sin ninguna, se crea.
  const laQueSeCorrige = (lista: VenuePricingStructure[]) => {
    if (editar === 'hoy') return laDeHoy(lista)
    const estados = estadosDe(lista)
    return lista.find(v => estados.get(v.id) !== 'anterior' && (editar ? v.id === editar : diaDeVigencia(v.effectiveFrom) === dia))
  }
  const tarifa = laQueSeCorrige(versiones)
  const origen = tarifa ?? deHoy

  // Lo tecleado se guarda por tarifa: pasar por un día ocupado mientras se escribe la fecha no pisa lo de la nueva, ni al revés.
  const [porTarifa, setPorTarifa] = useState<Record<string, Tecleado>>({})
  const clave = editar ?? tarifa?.id ?? 'nueva'
  const tecleado = porTarifa[clave] ?? {}
  const teclear = (cambio: Tecleado) => setPorTarifa(antes => ({ ...antes, [clave]: { ...antes[clave], ...cambio } }))

  const enPantalla = (campo: Campo): string => {
    const guardado = origen?.[campo]
    if (tecleado[campo] !== undefined) return tecleado[campo]
    if (guardado === null || guardado === undefined) return ''
    if (esTasa(campo)) return (Number(guardado) * 100).toFixed(2)
    return esTexto(campo) ? String(guardado) : String(Number(guardado))
  }
  // `null` = la tarifa no lo tenía definido: se conserva así hasta que alguien toque la casilla.
  const incluyeIva = tecleado.includesTax ?? (origen ? origen.includesTax : true)

  const guardar = useMutation({
    mutationFn: async () => {
      // Sólo lo que se tocó: lo demás queda como esté en la base. Un dato vaciado viaja como `null`, que sí lo borra.
      const cambios = Object.fromEntries(
        Object.entries(tecleado).map(([campo, valor]) => {
          if (typeof valor === 'boolean' || esTexto(campo)) return [campo, valor === '' ? null : valor]
          return [campo, valor === '' ? null : Number(valor) / (esTasa(campo) ? 100 : 1)]
        }),
      )
      // Se vuelve a leer justo antes. Si lo que quedaría guardado ya no es lo que se ve, no se guarda: se enseña y la persona decide.
      const quedaria = (suya?: VenuePricingStructure, parteDe?: VenuePricingStructure) =>
        JSON.stringify([suya?.id, suya?.effectiveFrom, { ...(parteDe && aLaVista(parteDe)), ...cambios }])
      const alDia = await queryClient.fetchQuery(lectura)
      const [suya, copiada] = [laQueSeCorrige(alDia), laDeHoy(alDia)]
      if (quedaria(suya, suya ?? copiada) !== quedaria(tarifa, origen)) {
        setDia(dia)
        // El botón sigue apagado un segundo: el segundo toque de un doble clic guardaría lo nuevo sin que se alcance a leer.
        await new Promise(listo => setTimeout(listo, 1000))
        throw new Error(t(`venuePaymentConfig.${!tarifa && suya ? 'dayTakenMeanwhile' : 'changedMeanwhile'}`))
      }
      if (tarifa) return paymentProviderAPI.updateVenuePricingStructure(tarifa.id, cambios)
      return paymentProviderAPI.createVenuePricingStructure({
        ...(copiada ? copiaDe(copiada) : { includesTax: true }),
        ...cambios,
        venueId,
        accountType,
        effectiveFrom: dia,
      } as Parameters<typeof paymentProviderAPI.createVenuePricingStructure>[0])
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payment-readiness', venueId] })
      queryClient.invalidateQueries({ queryKey: ['venue-pricing-structures'] })
      toast({ title: t('common:success'), description: t('venuePaymentConfig.pricingSaved') })
    },
    onError: error => {
      toast({
        title: t('common:error'),
        description: serverMessage(error, t('venuePaymentConfig.pricingSaveError')),
        variant: 'destructive',
      })
    },
  })

  // El costo que hoy cobra el procesador de esa cuenta, para ver el margen mientras se escribe. Sin leerlo no se enseña margen, ni
  // el de la vez pasada: por eso no se guarda al cerrar (`gcTime`).
  const costoQuery = useQuery({
    queryKey: ['provider-cost-structures', 'cuenta', venueId, accountType],
    queryFn: async () => {
      const config = await paymentProviderAPI.getVenuePaymentConfig(venueId)
      const cuenta = {
        PRIMARY: config?.primaryAccountId,
        SECONDARY: config?.secondaryAccountId,
        TERTIARY: config?.tertiaryAccountId,
      }[accountType]
      return cuenta ? await paymentProviderAPI.getActiveCostStructure(cuenta) : null
    },
    retry: false,
    gcTime: 0,
  })
  const costo = costoQuery.isError ? null : costoQuery.data

  const completa = TASAS.every(tasa => enPantalla(tasa) !== '') && (tarifa ? Object.keys(tecleado).length > 0 : dia !== '')
  const cuenta = { PRIMARY: 'primaryAccount', SECONDARY: 'secondaryAccount', TERTIARY: 'tertiaryAccount' }[accountType]
  const accion = editar ? 'editPricing' : versionesQuery.data && !deHoy ? 'createPricing' : 'schedulePricing'

  const campo = (id: Campo, props: React.ComponentProps<typeof Input>, signo?: '%' | '$', ayuda?: React.ReactNode) => (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {t(`venuePaymentConfig.${id}`)} {props.required && <span className="text-destructive">*</span>}
      </Label>
      <div className="relative">
        {signo && (
          <span className={cn('absolute top-1/2 -translate-y-1/2 text-sm text-muted-foreground', signo === '%' ? 'right-3' : 'left-3')}>
            {signo}
          </span>
        )}
        <Input
          id={id}
          value={enPantalla(id)}
          onChange={e => teclear({ [id]: e.target.value })}
          className={signo && (signo === '%' ? 'pr-8' : 'pl-8')}
          {...(signo && { type: 'number', step: '0.01', min: '0' })}
          {...props}
        />
      </div>
      {ayuda && <p className="text-xs text-muted-foreground">{ayuda}</p>}
    </div>
  )
  const margen = (tasa: Tasa) => {
    if (!costo || enPantalla(tasa) === '') return null
    const deCosto = Number(costo[tasa]) * 100
    const gana = Number(enPantalla(tasa)) - deCosto
    return (
      <span className={gana < 0 ? 'text-destructive' : 'text-green-600 dark:text-green-400'}>
        {t('venuePaymentConfig.marginOverCost', { margen: `${gana < 0 ? '' : '+'}${gana.toFixed(2)}`, costo: deCosto.toFixed(2) })}
      </span>
    )
  }

  const encabezado = (
    <DialogHeader>
      <DialogTitle>
        {t(`venuePaymentConfig.${accion}`)} · {venueName && `${venueName} · `}
        {t(`venuePaymentConfig.${cuenta}`)}
      </DialogTitle>
      <DialogDescription>{t('venuePaymentConfig.pricingDescription')}</DialogDescription>
    </DialogHeader>
  )
  if (!versionesQuery.data || (editar && !tarifa))
    return (
      <>
        {encabezado}
        {versionesQuery.isError && !versionesQuery.data ? (
          <AvisoDeCarga query={versionesQuery} hayDatos={false} />
        ) : (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            {t(versionesQuery.data ? 'venuePaymentConfig.pricingGone' : 'common:loading')}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={cerrar}>
            {t('common:close')}
          </Button>
        </DialogFooter>
      </>
    )

  return (
    <>
      {encabezado}

      <form
        onSubmit={e => {
          e.preventDefault()
          // `cerrar` va aquí y no arriba: si ya se cerró a mano, no cierra el formulario que se haya abierto después.
          if (completa && !guardar.isPending) guardar.mutate(undefined, { onSuccess: cerrar })
        }}
      >
        {/* Apagado mientras guarda: lo que se tecleara entonces se perdería al cerrarse. */}
        <fieldset disabled={guardar.isPending} className="min-w-0 space-y-6 py-4">
          {editar && tarifa ? (
            <div className="space-y-1">
              <p className="text-sm font-medium">
                {t(`venuePaymentConfig.${tarifa === deHoy ? 'inEffectSince' : 'startsOn'}`, {
                  fecha: fechaDeVigencia(tarifa.effectiveFrom),
                })}
              </p>
              <p className="text-xs text-muted-foreground">{t('venuePaymentConfig.dateIsFixed')}</p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="effectiveFrom">
                {t('venuePaymentConfig.effectiveFrom')} <span className="text-destructive">*</span>
              </Label>
              <Input id="effectiveFrom" type="date" min={hoy} value={dia} onChange={e => setDia(e.target.value)} required autoFocus />
              {tarifa ? (
                <p role="status" className="text-sm font-medium text-amber-700 dark:text-amber-300">
                  {t('venuePaymentConfig.dayTaken')}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t(`venuePaymentConfig.${deHoy && dia !== hoy ? 'effectiveFromHelp' : 'effectiveFromHelpFirst'}`)}
                </p>
              )}
            </div>
          )}

          <div className="space-y-4">
            <h3 className="text-sm font-medium">{t('venuePaymentConfig.percentageRates')}</h3>
            <div className="grid grid-cols-2 gap-4">
              {TASAS.map(tasa => (
                <React.Fragment key={tasa}>
                  {campo(tasa, { max: '100', required: true, autoFocus: !!editar && tasa === 'debitRate' }, '%', margen(tasa))}
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Checkbox
              id="plusTax"
              checked={incluyeIva === false}
              onCheckedChange={marcada => teclear({ includesTax: !marcada })}
              className="mt-0.5 cursor-pointer"
            />
            <div className="space-y-1">
              <Label htmlFor="plusTax" className="cursor-pointer">
                {t('venuePaymentConfig.plusTax')}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t('venuePaymentConfig.plusTaxHelp')}{' '}
                {incluyeIva === false &&
                  enPantalla('creditRate') !== '' &&
                  t('venuePaymentConfig.creditWithTax', {
                    tasa: (Number(enPantalla('creditRate')) * (1 + Number(origen?.taxRate ?? 0.16))).toFixed(2),
                  })}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-medium">{t('venuePaymentConfig.fixedFees')}</h3>
            <div className="grid grid-cols-2 gap-4">
              {campo('fixedFeePerTransaction', { step: '0.0001', placeholder: '0.50' }, '$', t('venuePaymentConfig.fixedFeeHelp'))}
              {campo('monthlyServiceFee', { placeholder: '0.00' }, '$')}
            </div>
          </div>

          {campo('contractReference', {})}
          <div className="space-y-2">
            <Label htmlFor="notes">{t('venuePaymentConfig.notes')}</Label>
            <Textarea id="notes" rows={2} value={enPantalla('notes')} onChange={e => teclear({ notes: e.target.value })} />
          </div>
        </fieldset>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={cerrar} disabled={guardar.isPending}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" disabled={!completa || guardar.isPending}>
            {guardar.isPending ? t('common:saving') : t('common:save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
