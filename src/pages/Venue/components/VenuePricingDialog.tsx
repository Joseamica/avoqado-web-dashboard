import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import React, { useId, useState } from 'react'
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
const CAMPOS = [...TASAS, 'fixedFeePerTransaction', 'monthlyServiceFee', ...TEXTOS] as const
type Tasa = (typeof TASAS)[number]
type Campo = (typeof CAMPOS)[number]
type Tecleado = Partial<Record<Campo, string>> & { includesTax?: boolean }

const esTasa = (campo: string): campo is Tasa => (TASAS as readonly string[]).includes(campo)
const esTexto = (campo: string) => (TEXTOS as readonly string[]).includes(campo)

/** Lo que una tarifa nueva se lleva de la de hoy: también lo que no se enseña, porque omitido en un alta se guardaría vacío. */
const copiaDe = ({
  debitRate,
  creditRate,
  amexRate,
  internationalRate,
  includesTax,
  taxRate,
  fixedFeePerTransaction,
  monthlyServiceFee,
  minimumMonthlyVolume,
  volumePenalty,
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
  minimumMonthlyVolume,
  volumePenalty,
  contractReference,
  notes,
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

  // Lo que se ve es una foto: la lectura de ESTA apertura, que sólo se cambia con un aviso (abajo, al guardar). No es la lista
  // de la pantalla, que puede llegar tarde, ni se relee sola: los números no cambian a media captura.
  const leer = () => paymentProviderAPI.getVenuePricingStructures({ venueId, accountType, active: true, includeScheduled: true })
  const apertura = useId()
  const foto = ['formulario-de-tarifas', apertura]
  const versionesQuery = useQuery({
    queryKey: foto,
    queryFn: leer,
    staleTime: 'static',
    gcTime: 0,
    retry: false,
    // Sin internet falla y se dice; en pausa se quedaría en «Cargando…».
    networkMode: 'always',
  })
  const versiones = versionesQuery.data ?? []
  const [hoy] = useState(() => fechaDeVigenciaOHoy(''))
  const [diaElegido, setDia] = useState<string>()
  // `ahora`: el momento de la foto. Si da la medianoche con el formulario abierto, sigue enseñando lo mismo y lo nota al guardar.
  const estadosDe = (lista: VenuePricingStructure[], ahora: number) => estadosDeVersiones(lista, () => accountType, ahora)
  const laDeHoy = (lista: VenuePricingStructure[], ahora: number) => {
    const estados = estadosDe(lista, ahora)
    return lista.find(v => estados.get(v.id) === 'rige')
  }
  const deHoy = laDeHoy(versiones, versionesQuery.dataUpdatedAt)
  const dia = diaElegido ?? (deHoy ? '' : hoy)

  // La que se corrige: la elegida o, al programar, la que ya empieza ese día. Sin ninguna, se crea.
  const laQueSeCorrige = (lista: VenuePricingStructure[], ahora: number) => {
    if (editar === 'hoy') return laDeHoy(lista, ahora)
    const estados = estadosDe(lista, ahora)
    return lista.find(v => estados.get(v.id) !== 'anterior' && (editar ? v.id === editar : diaDeVigencia(v.effectiveFrom) === dia))
  }
  const tarifa = laQueSeCorrige(versiones, versionesQuery.dataUpdatedAt)
  const origen = tarifa ?? deHoy

  // Lo tecleado se guarda por tarifa: pasar por un día ocupado mientras se escribe la fecha no pisa lo de la nueva, ni al revés.
  const [porTarifa, setPorTarifa] = useState<Record<string, Tecleado>>({})
  const clave = tarifa?.id ?? 'nueva'
  const tecleado = porTarifa[clave] ?? {}
  const teclear = (cambio: Tecleado) => setPorTarifa(antes => ({ ...antes, [clave]: { ...antes[clave], ...cambio } }))

  const verCampo = (campo: Campo, de?: VenuePricingStructure): string => {
    const guardado = de?.[campo]
    if (tecleado[campo] !== undefined) return tecleado[campo]
    if (guardado === null || guardado === undefined) return ''
    if (esTasa(campo)) return (Number(guardado) * 100).toFixed(2)
    return esTexto(campo) ? String(guardado) : String(Number(guardado))
  }
  const enPantalla = (campo: Campo) => verCampo(campo, origen)
  // `null` = la tarifa no lo tenía definido: se conserva así hasta que alguien toque la casilla.
  const sumaIva = (de?: VenuePricingStructure) => (tecleado.includesTax ?? (de ? de.includesTax : true)) === false
  const tasaDeIva = (de?: VenuePricingStructure) => Number(de?.taxRate ?? 0.16)

  const guardar = useMutation({
    mutationFn: async () => {
      // Sólo lo que se tocó: lo demás queda como esté en la base. Un dato vaciado viaja como `null`, que sí lo borra.
      const cambios = Object.fromEntries(
        Object.entries(tecleado).map(([campo, valor]) => {
          if (typeof valor === 'boolean' || esTexto(campo)) return [campo, valor === '' ? null : valor]
          return [campo, valor === '' ? null : Number(valor) / (esTasa(campo) ? 100 : 1)]
        }),
      )
      // Se vuelve a leer justo antes. Si ya es otra tarifa o cambió algo de lo que se ve, no se guarda: se enseña y la persona decide.
      // Lo que no se ve no la detiene: al crear, se copia de lo recién leído.
      const alDia = await leer()
      const ahora = Date.now()
      const [suya, copiada] = [laQueSeCorrige(alDia, ahora), laDeHoy(alDia, ahora)]
      const seVe = (de?: VenuePricingStructure) =>
        JSON.stringify([...CAMPOS.map(campo => verCampo(campo, de)), sumaIva(de) && tasaDeIva(de)])
      if (suya?.id !== tarifa?.id || suya?.effectiveFrom !== tarifa?.effectiveFrom || seVe(suya ?? copiada) !== seVe(origen)) {
        queryClient.setQueryData(foto, alDia)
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
      // Una lista que se pidió antes de guardar traería lo de antes: se cancela y se pide otra.
      const listas = { queryKey: ['venue-pricing-structures'] }
      void queryClient.cancelQueries(listas).then(() => queryClient.invalidateQueries(listas))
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
  // el de otra apertura.
  const costoQuery = useQuery({
    queryKey: ['provider-cost-structures', apertura],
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
              checked={sumaIva(origen)}
              onCheckedChange={marcada => teclear({ includesTax: !marcada })}
              className="mt-0.5 cursor-pointer"
            />
            <div className="space-y-1">
              <Label htmlFor="plusTax" className="cursor-pointer">
                {t('venuePaymentConfig.plusTax')}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t('venuePaymentConfig.plusTaxHelp')}{' '}
                {sumaIva(origen) &&
                  enPantalla('creditRate') !== '' &&
                  t('venuePaymentConfig.creditWithTax', {
                    tasa: (Number(enPantalla('creditRate')) * (1 + tasaDeIva(origen))).toFixed(2),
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
