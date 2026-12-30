import { useMemo, useReducer, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Button } from '@/components/ui/button'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { commissionService } from '@/services/commission.service'
import { commissionKeys, useEffectiveCommissionConfigs } from '@/hooks/useCommissions'
import { REQUIRED_CARDS } from './types'
import { initialState, setupReducer, isCardValid } from './useSetupReducer'
import RateCard from './cards/RateCard'
import NameCard from './cards/NameCard'
import StaffCard from './cards/StaffCard'
import CalculationBaseCard from './cards/CalculationBaseCard'
import CategoriesCard from './cards/CategoriesCard'
import PeriodCard from './cards/PeriodCard'
import TiersCard from './cards/TiersCard'
import RoleRatesCard from './cards/RoleRatesCard'
import { calcTypeAGuardar, ofreceNiveles, tasasPorRolAGuardar } from '../../tasaDelEsquema'
import { aQuienAplicaAGuardar, restriccionEnElServidor } from '../../aQuienAplica'
import LimitsCard from './cards/LimitsCard'
import { finDelDiaEnLaSede, inicioDelDiaEnLaSede, useZonaDeLaSede } from '../../fechasDeVigencia'
import { noSeSupo, type Paso, quedoEnDuda, useEnvioUnico } from '../../envioUnico'

interface CommissionSetupPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function CommissionSetupPanel({ open, onOpenChange }: CommissionSetupPanelProps) {
  const { t } = useTranslation('commissions')
  const { toast } = useToast()
  const { venueId } = useCurrentVenue()
  const zona = useZonaDeLaSede()
  const queryClient = useQueryClient()
  const [state, dispatch] = useReducer(setupReducer, undefined, initialState)
  // ¿El servidor sabe limitar un esquema a personas elegidas? Lo dicen los esquemas que ya devolvió (traen `filterByStaff`); si no
  // hay ninguno, se comprueba en el esquema recién creado (D-ELEGIDOS). Un servidor viejo nunca finge restringir.
  const { data: efectivos } = useEffectiveCommissionConfigs()
  const [servidorNoRestringio, setServidorNoRestringio] = useState(false)
  const restriccion = servidorNoRestringio ? 'noDisponible' : restriccionEnElServidor(efectivos?.map(e => e.config))

  const progress = useMemo(() => {
    // «Empleados» y «Categorías» nacen completas; a medias también faltan: el esquema le pagaría a quien no se eligió o por todo
    // (hz:15ec4b14:D10).
    const obligatorias = [...REQUIRED_CARDS, ...(['staff', 'categories'] as const).filter(k => !isCardValid(state, k))]
    const completed = obligatorias.filter(k => isCardValid(state, k)).length
    return { completed, total: obligatorias.length, ready: completed === obligatorias.length }
  }, [state])

  // Un doble clic creaba dos esquemas (ft-graves, D-D1): candado síncrono + `Idempotency-Key` por paso de la operación.
  const envio = useEnvioUnico()
  // ¿Ya quedó creado el esquema cuando algo falló? Sólo si no, se puede decir «no se creó nada».
  const esquemaCreado = useRef(false)
  const createMutation = useMutation({
    mutationFn: async (paso: Paso) => {
      if (!venueId) throw new Error('No venue')
      esquemaCreado.current = false

      // A quién aplica: «Sólo seleccionados» restringe en el servidor (`filterByStaff` + `staffIds`); ya no crea una excepción por
      // cada elegido, que no excluía a nadie (final-comisiones-viejas, D-ELEGIDOS).
      const aQuien = aQuienAplicaAGuardar(state.rate.calcType, state.staff.mode, state.staff.overrides)
      if (aQuien.filterByStaff && restriccion === 'noDisponible') throw new Error(t('setup.staff.restrictionUnavailable'))

      // Los niveles viajan DENTRO del esquema TIERED, en la misma llamada (ft-graves, D-NIVELES): antes iba PERCENTAGE y los
      // niveles aparte; el server los rechazaba y quedaba un esquema plano ACTIVO. En un fijo no se ofrecen (final-fijo-niveles).
      const niveles =
        ofreceNiveles(state.rate.calcType) && state.tiers.enabled && state.tiers.items.length > 0
          ? state.tiers.items.map(tier => ({
              tierLevel: tier.level,
              name: tier.name,
              tierType: 'BY_AMOUNT' as const,
              minThreshold: tier.minThreshold,
              maxThreshold: tier.maxThreshold,
              minThresholdType: tier.minThresholdType,
              maxThresholdType: tier.maxThresholdType,
              rate: tier.rate,
              period: state.tiers.tierPeriod,
            }))
          : null
      const cuerpo = {
        name: state.name.value,
        recipient: state.rate.recipient,
        calcType: calcTypeAGuardar(state.rate.calcType, !!niveles, false),
        defaultRate: state.rate.calcType === 'FIXED' ? state.rate.fixedAmount : state.rate.defaultRate,
        includeTax: state.calculationBase.includeTax,
        includeTips: state.calculationBase.includeTips,
        includeDiscount: state.calculationBase.includeDiscount,
        filterByCategories: state.categories.filterEnabled,
        categoryIds: state.categories.filterEnabled ? state.categories.categoryIds : [],
        filterByStaff: aQuien.filterByStaff,
        staffIds: aQuien.staffIds,
        aggregationPeriod: state.period.aggregationPeriod,
        // El día del negocio, no el del navegador: «desde» su inicio, «hasta» incluido entero (ft-graves, D-D2).
        effectiveFrom: state.name.effectiveFrom ? inicioDelDiaEnLaSede(state.name.effectiveFrom, zona) : undefined,
        effectiveTo: state.name.effectiveTo ? finDelDiaEnLaSede(state.name.effectiveTo, zona) : undefined,
        priority: state.name.priority,
        roleRates: tasasPorRolAGuardar(state.rate.calcType, state.roleRates.enabled, state.roleRates.rates) ?? undefined,
        minAmount: state.limits.enabled ? state.limits.minAmount : undefined,
        maxAmount: state.limits.enabled ? state.limits.maxAmount : undefined,
        ...(niveles ? { tiers: niveles } : {}),
      }
      const config = await paso('esquema', clave => commissionService.createConfig(venueId, cuerpo, clave))
      esquemaCreado.current = true

      // 🔴 DINERO: un servidor que no sabe restringir ignora `filterByStaff` y el esquema le pagaría a TODO el equipo. Si no regresó
      // restringido, se quita (no tiene niveles, excepciones ni cálculos todavía) y se dice; nunca se deja fingiendo.
      if (aQuien.filterByStaff && config.filterByStaff !== true) {
        setServidorNoRestringio(true)
        try {
          await commissionService.deleteConfig(venueId, config.id)
        } catch {
          throw new Error(t('setup.staff.restrictionNotAppliedKept'))
        }
        throw new Error(t('setup.staff.restrictionNotApplied'))
      }

      // En un fijo sólo viajan las exclusiones, sin tasa propia (el servidor paga el monto fijo a todos los demás). Con «Sólo
      // seleccionados», sólo la tasa especial de un elegido.
      for (const excepcion of aQuien.excepciones) {
        await paso(`excepcion:${excepcion.staffId}`, clave => commissionService.createOverride(venueId, config.id, excepcion, clave))
      }

      return config
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: commissionKeys.all })
      toast({ title: t('success.configCreated') })
      dispatch({ type: 'RESET' })
      onOpenChange(false)
    },
    onError: (err: any) => {
      // Si el esquema sí se creó (falló algo después), que aparezca en la lista; si el server lo rechazó, no se guardó nada.
      if (esquemaCreado.current) queryClient.invalidateQueries({ queryKey: commissionKeys.all })
      if (noSeSupo(err)) return void toast({ title: t('errors.uncertainTitle'), description: t('errors.uncertain'), variant: 'destructive' })
      toast({
        title: !esquemaCreado.current && !quedoEnDuda(err) ? t('errors.notCreated') : t('errors.createError'),
        description: err?.response?.data?.message || err?.message,
        variant: 'destructive',
      })
    },
  })

  return (
    <FullScreenModal
      open={open}
      onClose={() => {
        dispatch({ type: 'RESET' })
        onOpenChange(false)
      }}
      title={t('setup.title')}
      contentClassName="bg-muted/30"
      actions={
        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground">
            {progress.completed} de {progress.total} {t('setup.requiredLabel')} ✓
          </p>
          <Button
            onClick={() =>
              // El error ya lo dice `onError`; la huella es TODO lo que se manda (otro cuerpo = otra operación).
              void envio.enviar(`panel:${venueId}:${JSON.stringify(state)}`, paso => createMutation.mutateAsync(paso)).catch(() => {})
            }
            disabled={!progress.ready || createMutation.isPending || envio.enviando}
          >
            {(createMutation.isPending || envio.enviando) && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {t('setup.createButton')}
          </Button>
        </div>
      }
    >
      <NoCerrarMientras guarda={createMutation.isPending || envio.enviando} />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-6">
        {/* Row 1: Required */}
        <RateCard state={state} dispatch={dispatch} />
        <NameCard state={state} dispatch={dispatch} />
        <StaffCard state={state} dispatch={dispatch} restriccion={restriccion} />

        {/* Row 2: Smart defaults */}
        <CalculationBaseCard state={state} dispatch={dispatch} />
        <CategoriesCard state={state} dispatch={dispatch} />
        <PeriodCard state={state} dispatch={dispatch} />

        {/* Row 3: Advanced optional */}
        <TiersCard state={state} dispatch={dispatch} />
        <RoleRatesCard state={state} dispatch={dispatch} />
        <LimitsCard state={state} dispatch={dispatch} />
      </div>
    </FullScreenModal>
  )
}
