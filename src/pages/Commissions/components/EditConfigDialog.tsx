import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import BaseIvaSwitch from './BaseIvaSwitch'
import BaseComisionSwitch from './BaseComisionSwitch'
import { aCentavos, calcTypeAGuardar, MONTO_FIJO_MAXIMO, montoFijoValido, ofreceNiveles, tasasPorRolAGuardar } from '../tasaDelEsquema'
import { useUpdateCommissionConfig } from '@/hooks/useCommissions'
import { cn } from '@/lib/utils'
import type { CommissionCalcType, CommissionConfig, TierPeriod } from '@/types/commission'
import { AlertTriangle, ArrowUpNarrowWide, Clock, DollarSign, Lock, Percent } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import CommissionAdvancedConfig from './wizard/CommissionAdvancedConfig'
import CategoryFilter from './wizard/CategoryFilter'
import type { WizardData } from './wizard/CreateCommissionWizard'
import LiveExample from './wizard/LiveExample'
import AQuienAplicaEditor, { type AQuienAplica } from './AQuienAplicaEditor'
import { servidorRestringePorPersona } from '../aQuienAplica'
import { diaEnLaSede, hoyEnLaSede, useZonaDeLaSede } from '../fechasDeVigencia'
import { cambiosAGuardar, camposBloqueadosQueCambian } from '../cambiosDelEsquema'
import CandadoPorComisiones from './CandadoPorComisiones'
import AvisoDelNegocio from './AvisoDelNegocio'

interface EditConfigDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: CommissionConfig
}

export default function EditConfigDialog({ open, onOpenChange, config }: EditConfigDialogProps) {
  const { t } = useTranslation('commissions')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  // Las fechas se ven y se eligen en el día del NEGOCIO; la base guarda UTC (ft-graves, D-D2).
  const zona = useZonaDeLaSede()
  const updateConfigMutation = useUpdateCommissionConfig(config.venueId === null)

  // Convert config to WizardData format for reusing wizard components
  const configToWizardData = (cfg: CommissionConfig): WizardData => {
    const isTiered = cfg.calcType === 'TIERED'
    const isFixed = cfg.calcType === 'FIXED'

    return {
      recipient: cfg.recipient,
      calcType: isFixed ? 'FIXED' : 'PERCENTAGE',
      defaultRate: isFixed ? 0.03 : cfg.defaultRate, // For FIXED, defaultRate is the actual amount
      fixedAmount: isFixed ? cfg.defaultRate : 10,
      includeTax: cfg.includeTax ?? false,
      includeTips: cfg.includeTips ?? false,
      includeDiscount: cfg.includeDiscount ?? false,
      filterByCategories: cfg.filterByCategories ?? false,
      categoryIds: cfg.categoryIds ?? [],
      useGoalAsTier: cfg.useGoalAsTier ?? false,
      goalBonusRate: cfg.goalBonusRate ?? 0.06,
      attendanceLinked: cfg.attendanceLinked ?? false,
      attendanceLatePenaltyRate: cfg.attendanceLatePenaltyRate ?? 0.25,
      tiersEnabled: isTiered && !cfg.useGoalAsTier,
      tierPeriod: (cfg.tiers?.[0]?.tierPeriod as TierPeriod) || 'MONTHLY',
      tiers: cfg.tiers?.map(tier => ({
        tierLevel: tier.tierLevel,
        name: tier.tierName,
        minThreshold: tier.minThreshold,
        maxThreshold: tier.maxThreshold,
        minThresholdType: tier.minThresholdType,
        maxThresholdType: tier.maxThresholdType,
        rate: tier.rate,
      })) || [
        { tierLevel: 1, name: 'Bronce', minThreshold: 0, maxThreshold: 10000, rate: 0.02 },
        { tierLevel: 2, name: 'Plata', minThreshold: 10000, maxThreshold: 25000, rate: 0.03 },
        { tierLevel: 3, name: 'Oro', minThreshold: 25000, maxThreshold: null, rate: 0.04 },
      ],
      roleRatesEnabled: cfg.roleRates !== null && Object.keys(cfg.roleRates || {}).length > 0,
      roleRates: cfg.roleRates || { WAITER: 0.03, CASHIER: 0.025, MANAGER: 0.015 },
      limitsEnabled: cfg.minAmount !== null || cfg.maxAmount !== null,
      minAmount: cfg.minAmount,
      maxAmount: cfg.maxAmount,
      overridesEnabled: (cfg.overrides?.length || 0) > 0,
      overrides:
        cfg.overrides?.map(o => ({
          staffId: o.staffId,
          staffName: `${o.staff?.firstName || ''} ${o.staff?.lastName || ''}`.trim() || o.staffId,
          customRate: o.customRate,
          excludeFromCommissions: o.excludeFromCommissions,
        })) || [],
      name: cfg.name,
      customValidityEnabled: cfg.effectiveTo !== null,
      effectiveFrom: diaEnLaSede(cfg.effectiveFrom, zona) || hoyEnLaSede(zona),
      effectiveTo: diaEnLaSede(cfg.effectiveTo, zona),
      aggregationPeriod: (cfg.aggregationPeriod as TierPeriod) || 'MONTHLY',
      priority: cfg.priority ?? 1,
    }
  }

  const [data, setData] = useState<WizardData>(() => configToWizardData(config))
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [rateInput, setRateInput] = useState(() => (data.defaultRate * 100).toFixed(2))
  const [fixedAmountInput, setFixedAmountInput] = useState(() => String(data.fixedAmount))
  const [goalBonusRateInput, setGoalBonusRateInput] = useState(() => (data.goalBonusRate * 100).toFixed(2))
  const [attendancePenaltyInput, setAttendancePenaltyInput] = useState(() => (data.attendanceLatePenaltyRate * 100).toFixed(0))
  // A quién aplica (D-ELEGIDOS): se lee del esquema y se manda sólo si el servidor sabe restringir (sus esquemas traen
  // `filterByStaff`); uno anterior no lo guardaría y el editor lo dice.
  const restriccionDisponible = servidorRestringePorPersona(config)
  const aQuienDelEsquema = (cfg: CommissionConfig): AQuienAplica => ({ soloElegidas: cfg.filterByStaff === true, staffIds: cfg.staffIds ?? [] })
  const [aQuien, setAQuien] = useState<AQuienAplica>(() => aQuienDelEsquema(config))
  const faltaElegir =
    (restriccionDisponible && aQuien.soloElegidas && aQuien.staffIds.length === 0) ||
    (data.filterByCategories && data.categoryIds.length === 0)

  // Check if rate editing is locked due to existing calculations
  const calculationsCount = config._count?.calculations || 0
  const isRateLocked = calculationsCount > 0

  // Reset form when config changes
  useEffect(() => {
    if (open && config) {
      const wizardData = configToWizardData(config)
      setData(wizardData)
      setRateInput((wizardData.defaultRate * 100).toFixed(2))
      setFixedAmountInput(String(wizardData.fixedAmount))
      setGoalBonusRateInput((wizardData.goalBonusRate * 100).toFixed(2))
      setAttendancePenaltyInput((wizardData.attendanceLatePenaltyRate * 100).toFixed(0))
      setAQuien(aQuienDelEsquema(config))
      setAdvancedOpen(wizardData.tiersEnabled || wizardData.roleRatesEnabled || wizardData.limitsEnabled || wizardData.overridesEnabled)
    }
  }, [open, config])

  const updateData = (updates: Partial<WizardData>) => {
    setData(prev => ({ ...prev, ...updates }))
  }

  // Handle percentage input change
  const handleRateChange = (value: string) => {
    setRateInput(value)
    if (value === '') return
    const num = Number(value)
    if (Number.isNaN(num) || num < 0 || num > 100) return
    updateData({ defaultRate: num / 100 })
  }

  const handleRateBlur = () => {
    if (rateInput.trim() === '') {
      setRateInput((data.defaultRate * 100).toFixed(2))
      return
    }
    const num = Number(rateInput)
    if (Number.isNaN(num) || num < 0 || num > 100) {
      setRateInput((data.defaultRate * 100).toFixed(2))
      return
    }
    const normalized = Number(num.toFixed(2))
    updateData({ defaultRate: normalized / 100 })
    setRateInput(normalized.toFixed(2))
  }

  // Monto fijo en pesos con centavos, de más de $0 a $999,999.99 (D-FIJO). Lo que no cabe no se guarda y el campo lo dice.
  const montoTecleado = fixedAmountInput.trim() === '' ? null : aCentavos(Number(fixedAmountInput))
  const montoFueraDeRango = montoTecleado !== null && !montoFijoValido(montoTecleado)

  const handleFixedAmountChange = (value: string) => {
    setFixedAmountInput(value)
    if (value === '') return
    const num = aCentavos(Number(value))
    if (!montoFijoValido(num)) return
    updateData({ fixedAmount: num })
  }

  const handleFixedAmountBlur = () => {
    const num = aCentavos(Number(fixedAmountInput))
    if (fixedAmountInput.trim() === '' || !montoFijoValido(num)) {
      setFixedAmountInput(String(data.fixedAmount))
      return
    }
    updateData({ fixedAmount: num })
    setFixedAmountInput(String(num))
  }

  // Handle goal bonus rate change
  const handleGoalBonusRateChange = (value: string) => {
    setGoalBonusRateInput(value)
    if (value === '') return
    const num = Number(value)
    if (Number.isNaN(num) || num < 0 || num > 100) return
    updateData({ goalBonusRate: num / 100 })
  }

  const handleGoalBonusRateBlur = () => {
    if (goalBonusRateInput.trim() === '') {
      setGoalBonusRateInput((data.goalBonusRate * 100).toFixed(2))
      return
    }
    const num = Number(goalBonusRateInput)
    if (Number.isNaN(num) || num < 0 || num > 100) {
      setGoalBonusRateInput((data.goalBonusRate * 100).toFixed(2))
      return
    }
    const normalized = Number(num.toFixed(2))
    updateData({ goalBonusRate: normalized / 100 })
    setGoalBonusRateInput(normalized.toFixed(2))
  }

  // Handle calc type change
  const handleCalcTypeChange = (type: CommissionCalcType) => {
    updateData({ calcType: type })
  }

  const handleSubmit = async () => {
    try {
      // For FIXED type, use fixedAmount; for PERCENTAGE/TIERED, use defaultRate
      const effectiveRate = data.calcType === 'FIXED' ? Number(data.fixedAmount) : Number(data.defaultRate)

      // Niveles o meta como nivel ⇒ TIERED, sólo con porcentaje. 🔴 Un esquema por niveles (o con meta como nivel) que pasa a «Monto
      // fijo» se guarda FIXED: como TIERED, el servidor leería el monto como tasa (final-fijo-niveles).
      const finalCalcType = calcTypeAGuardar(data.calcType, data.tiersEnabled, data.useGoalAsTier)
      const metaComoNivel = ofreceNiveles(data.calcType) && data.useGoalAsTier

      // Ensure numeric values are numbers, not strings
      const minAmount = data.limitsEnabled && data.minAmount !== null ? Number(data.minAmount) : null
      const maxAmount = data.limitsEnabled && data.maxAmount !== null ? Number(data.maxAmount) : null

      // Convert roleRates values to numbers. Un esquema de monto fijo nunca guarda tasas por rol (el servidor las ignora): si las traía,
      // se limpian al guardar (duda 2 de la Parte 1b).
      const tasasPorRol = tasasPorRolAGuardar(data.calcType, data.roleRatesEnabled, data.roleRates)
      const roleRates = tasasPorRol ? Object.fromEntries(Object.entries(tasasPorRol).map(([key, value]) => [key, Number(value)])) : null

      // Sólo lo que CAMBIÓ (ft-graves, B1): mandar tasa, tipo o quién recibe sin cambiarlos bloqueaba todo el esquema tras su
      // primera venta. La vigencia va por día del negocio: el mismo día no se manda y su instante no se mueve (D-D2).
      const cambios = cambiosAGuardar(
        config,
        {
          name: data.name,
          calcType: finalCalcType,
          recipient: data.recipient,
          defaultRate: effectiveRate,
          minAmount,
          maxAmount,
          includeTips: data.includeTips,
          includeDiscount: data.includeDiscount,
          includeTax: data.includeTax,
          filterByCategories: data.filterByCategories,
          categoryIds: data.filterByCategories ? data.categoryIds : [],
          ...(restriccionDisponible ? { filterByStaff: aQuien.soloElegidas, staffIds: aQuien.soloElegidas ? aQuien.staffIds : [] } : {}),
          useGoalAsTier: metaComoNivel,
          goalBonusRate: metaComoNivel ? data.goalBonusRate : null,
          attendanceLinked: data.attendanceLinked,
          attendanceLatePenaltyRate: data.attendanceLinked ? data.attendanceLatePenaltyRate : null,
          roleRates,
          desde: data.effectiveFrom || null,
          hasta: data.customValidityEnabled ? data.effectiveTo : null,
          aggregationPeriod: data.aggregationPeriod,
          priority: data.priority,
        },
        zona,
      )
      if (Object.keys(cambios).length === 0) return onOpenChange(false)
      // Con comisiones calculadas, la tasa, el tipo y quién recibe no cambian (el servidor también lo rechaza): se dice aquí mismo.
      const bloqueado = isRateLocked ? camposBloqueadosQueCambian(cambios)[0] : undefined
      if (bloqueado) {
        toast({ title: t('config.lockedChange', { campo: t(`config.lockedFields.${bloqueado}`) }), variant: 'destructive' })
        return
      }
      await updateConfigMutation.mutateAsync({ configId: config.id, data: cambios })
      toast({ title: t('success.configUpdated') })
      onOpenChange(false)
    } catch (error: any) {
      toast({
        title: t('errors.updateError'),
        description: error.response?.data?.message || tCommon('common.error'),
        variant: 'destructive',
      })
    }
  }

  const saveButton = (
    <Button onClick={handleSubmit} disabled={updateConfigMutation.isPending || !data.name.trim() || faltaElegir}>
      {updateConfigMutation.isPending ? tCommon('common.saving') : t('actions.save')}
    </Button>
  )

  return (
    <FullScreenModal
      open={open}
      onClose={() => onOpenChange(false)}
      title={t('config.edit')}
      actions={saveButton}
      contentClassName="px-4 py-6"
    >
      <NoCerrarMientras guarda={updateConfigMutation.isPending} />
      <div className="mx-auto max-w-2xl space-y-6">
        {config.venueId === null && <AvisoDelNegocio />}
        {/* Con comisiones calculadas: tasa y tipo bloqueados, con su explicación y dos salidas (ft-graves, B1) */}
        {isRateLocked && <CandadoPorComisiones config={config} onHecho={() => onOpenChange(false)} />}

        {/* Name Input */}
        <div className="space-y-2">
          <Label htmlFor="config-name">{t('config.name')}</Label>
          <Input
            id="config-name"
            value={data.name}
            onChange={e => updateData({ name: e.target.value })}
            placeholder={t('config.namePlaceholder')}
          />
        </div>

        {/* Calc Type Toggle */}
        <div className="flex flex-col items-center gap-2">
          {isRateLocked && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="w-3 h-3" />
              {t('config.fieldLocked')}
            </div>
          )}
          <div className={cn('inline-flex rounded-full bg-muted/50 p-1', isRateLocked && 'opacity-60 cursor-not-allowed')}>
            <button
              type="button"
              onClick={() => !isRateLocked && handleCalcTypeChange('PERCENTAGE')}
              disabled={isRateLocked}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-colors',
                data.calcType === 'PERCENTAGE' ? 'bg-foreground text-background shadow-sm' : 'text-muted-foreground hover:text-foreground',
                isRateLocked && 'cursor-not-allowed',
              )}
            >
              <Percent className="w-4 h-4" />
              {t('wizard.step2.percentage')}
            </button>
            <button
              type="button"
              onClick={() => !isRateLocked && handleCalcTypeChange('FIXED')}
              disabled={isRateLocked}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-colors',
                data.calcType === 'FIXED' ? 'bg-foreground text-background shadow-sm' : 'text-muted-foreground hover:text-foreground',
                isRateLocked && 'cursor-not-allowed',
              )}
            >
              <DollarSign className="w-4 h-4" />
              {t('wizard.step2.fixedAmount')}
            </button>
          </div>
        </div>

        {/* Main Input - Percentage */}
        {data.calcType === 'PERCENTAGE' && (
          <div className={cn('flex flex-col items-center py-6', isRateLocked && 'opacity-60')}>
            <div className="relative w-40">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={rateInput}
                onChange={e => handleRateChange(e.target.value)}
                onBlur={handleRateBlur}
                disabled={isRateLocked}
                className={cn('text-center text-3xl font-bold h-16 pr-10', isRateLocked && 'cursor-not-allowed bg-muted')}
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xl text-muted-foreground">%</span>
            </div>
            <p className="text-sm text-muted-foreground mt-2">{t('wizard.step2.ofEachSale')}</p>
          </div>
        )}

        {/* Main Input - Fixed Amount */}
        {data.calcType === 'FIXED' && (
          <div className={cn('flex flex-col items-center py-6', isRateLocked && 'opacity-60')}>
            <div className="relative w-40">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl text-muted-foreground">$</span>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={MONTO_FIJO_MAXIMO}
                aria-label={t('wizard.step2.fixedAmount')}
                aria-invalid={montoFueraDeRango}
                value={fixedAmountInput}
                onChange={e => handleFixedAmountChange(e.target.value)}
                onBlur={handleFixedAmountBlur}
                disabled={isRateLocked}
                className={cn('text-center text-3xl font-bold h-16 pl-10', isRateLocked && 'cursor-not-allowed bg-muted')}
              />
            </div>
            <p className="text-sm text-muted-foreground mt-2">{t('wizard.step2.perTransaction')}</p>
            {montoFueraDeRango && <p className="text-sm text-destructive mt-1">{t('wizard.step2.fixedAmountRange')}</p>}
          </div>
        )}

        {/* Live Example */}
        <LiveExample data={data} saleAmount={1000} />

        {/* ─── Base de cálculo ─── */}
        <div className="space-y-3 rounded-xl border border-border/50 p-4">
          <h3 className="text-sm font-medium text-muted-foreground">{t('wizard.step2.calculationBase')}</h3>
          <div className="space-y-2.5">
            <BaseIvaSwitch id="edit-includeTax" checked={data.includeTax} onChange={checked => updateData({ includeTax: checked })} />
            <div className="flex items-center justify-between">
              <Label htmlFor="edit-includeTips" className="text-sm">
                {t('wizard.step2.includeTips')}
              </Label>
              <Switch id="edit-includeTips" checked={data.includeTips} onCheckedChange={checked => updateData({ includeTips: checked })} />
            </div>
            {/* Base de la comisión — misma semántica que el asistente: la etiqueta es la ACCIÓN (ver BaseComisionSwitch). */}
            <BaseComisionSwitch
              id="edit-includeDiscount"
              checked={data.includeDiscount}
              onChange={checked => updateData({ includeDiscount: checked })}
            />
            {/* Asistencia → comisiones (founder 2026-08-26): por esquema, nace apagada. Sólo
                castiga RETARDO fuera de tolerancia; sin cuadrante o con el checador del venue
                apagado no hace nada. El servidor exige el % al prenderla. */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="edit-attendanceLinked" className="text-sm">
                  {t('wizard.step2.attendanceLinked')}
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">{t('wizard.step2.attendanceLinkedHint')}</p>
              </div>
              <Switch
                id="edit-attendanceLinked"
                checked={data.attendanceLinked}
                onCheckedChange={checked => updateData({ attendanceLinked: checked })}
              />
            </div>
            {/* Sólo avisa lo que dice la ley, nunca bloquea: lo decide el dueño (founder, 26-dic-2026): docs/decisiones-de-producto/precedentes.md */}
            {data.attendanceLinked && (
              <div
                role="note"
                className="flex gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <p>{t('wizard.step2.attendanceLawNotice')}</p>
              </div>
            )}
            {data.attendanceLinked && (
              <div className="flex items-center justify-between gap-4 pl-4">
                <Label htmlFor="edit-attendancePenalty" className="text-sm text-muted-foreground">
                  {t('wizard.step2.attendancePenalty')}
                </Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="edit-attendancePenalty"
                    type="number"
                    min={1}
                    max={100}
                    className="h-9 w-20 text-right"
                    value={attendancePenaltyInput}
                    onChange={e => {
                      const raw = e.target.value
                      setAttendancePenaltyInput(raw)
                      const num = Number(raw)
                      if (raw !== '' && Number.isFinite(num) && num >= 1 && num <= 100) {
                        updateData({ attendanceLatePenaltyRate: num / 100 })
                      }
                    }}
                    onBlur={() => setAttendancePenaltyInput((data.attendanceLatePenaltyRate * 100).toFixed(0))}
                  />
                  <span className="text-xs text-muted-foreground">%</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ─── Categorías ─── */}
        <div className="space-y-3 rounded-xl border border-border/50 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-muted-foreground">{t('wizard.step2.categories')}</h3>
            <Switch
              checked={data.filterByCategories}
              onCheckedChange={checked => {
                updateData({ filterByCategories: checked })
                if (!checked) updateData({ categoryIds: [] })
              }}
            />
          </div>
          {data.filterByCategories && (
            <div className="pt-1">
              <p className="text-xs text-muted-foreground mb-2">{t('wizard.step2.onlySpecificCategories')}</p>
              <CategoryFilter categoryIds={data.categoryIds} onChange={ids => updateData({ categoryIds: ids })} />
            </div>
          )}
        </div>

        {/* ─── A quién aplica ─── */}
        <AQuienAplicaEditor
          disponible={restriccionDisponible}
          valor={aQuien}
          onChange={setAQuien}
          sinExcepciones={config.venueId === null}
        />

        {/* ─── Meta como escalón ─── */}
        {data.calcType === 'PERCENTAGE' && (
          <div className="space-y-3 rounded-xl border border-border/50 p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-medium text-muted-foreground">{t('wizard.step2.goalTier')}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">{t('wizard.step2.goalTierDescription')}</p>
              </div>
              <Switch
                checked={data.useGoalAsTier}
                disabled={isRateLocked}
                onCheckedChange={checked => {
                  if (checked && data.tiersEnabled) {
                    toast({
                      title: t('wizard.advanced.mutualExclusive.goalTierEnabled'),
                      description: t('wizard.advanced.mutualExclusive.tiersDisabled'),
                    })
                  }
                  // Al apagarla regresan los niveles que la regla conserva (aquí no hay otro botón para prenderlos y se guardaba sin
                  // ellos), salvo que ya eligió tasas por rol.
                  const conservaNiveles = config.calcType === 'TIERED' && !!config.tiers?.length
                  updateData({ useGoalAsTier: checked, tiersEnabled: !checked && conservaNiveles && !data.roleRatesEnabled })
                }}
              />
            </div>
            {data.useGoalAsTier && <p className="text-xs text-muted-foreground">{t('wizard.step2.goalTierWhich')}</p>}
            {data.useGoalAsTier && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <Label className="text-xs text-muted-foreground">{t('wizard.step2.baseRate')}</Label>
                  <div className="relative mt-1">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={rateInput}
                      onChange={e => handleRateChange(e.target.value)}
                      onBlur={handleRateBlur}
                      className="pr-8 text-center"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">{t('wizard.step2.bonusRate')}</Label>
                  <div className="relative mt-1">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={goalBonusRateInput}
                      onChange={e => handleGoalBonusRateChange(e.target.value)}
                      onBlur={handleGoalBonusRateBlur}
                      className="pr-8 text-center"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Advanced Config */}
        <CommissionAdvancedConfig
          data={data}
          updateData={updateData}
          isOpen={advancedOpen}
          onOpenChange={setAdvancedOpen}
          mode="edit"
          deLaOrganizacion={config.venueId === null}
        />

        {/* Validity Dates */}
        <div className="p-4 rounded-xl border border-border/50 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">{t('wizard.step3.validityCustom')}</Label>
              <p className="text-xs text-muted-foreground">{t('wizard.step3.validityDesc')}</p>
            </div>
            <Switch checked={data.customValidityEnabled} onCheckedChange={checked => updateData({ customValidityEnabled: checked })} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{t('config.effectiveFrom')}</Label>
              <Input type="date" value={data.effectiveFrom} onChange={e => updateData({ effectiveFrom: e.target.value })} />
            </div>
            {data.customValidityEnabled && (
              <div className="space-y-2">
                <Label>{t('config.effectiveTo')}</Label>
                <Input type="date" value={data.effectiveTo || ''} onChange={e => updateData({ effectiveTo: e.target.value || null })} />
              </div>
            )}
          </div>
        </div>

        {/* Aggregation Period & Priority */}
        <div className="p-4 rounded-xl border border-border/50 space-y-4">
          {/* Aggregation Period */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-muted-foreground" />
              <div>
                <Label className="text-sm font-medium">{t('wizard.step3.aggregationPeriod')}</Label>
                <p className="text-xs text-muted-foreground">{t('wizard.step3.aggregationPeriodHint')}</p>
              </div>
            </div>
            <Select value={data.aggregationPeriod} onValueChange={value => updateData({ aggregationPeriod: value as TierPeriod })}>
              <SelectTrigger className="w-[140px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="WEEKLY">{t('wizard.step3.periodOptions.WEEKLY')}</SelectItem>
                <SelectItem value="BIWEEKLY">{t('wizard.step3.periodOptions.BIWEEKLY')}</SelectItem>
                <SelectItem value="MONTHLY">{t('wizard.step3.periodOptions.MONTHLY')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Priority */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ArrowUpNarrowWide className="w-4 h-4 text-muted-foreground" />
              <div>
                <Label className="text-sm font-medium">{t('wizard.step3.priority')}</Label>
                <p className="text-xs text-muted-foreground">{t('wizard.step3.priorityHint')}</p>
              </div>
            </div>
            <Input
              type="number"
              min={1}
              max={100}
              value={data.priority}
              onChange={e => updateData({ priority: Math.max(1, Math.min(100, parseInt(e.target.value) || 1)) })}
              className="w-[80px] text-center"
            />
          </div>
        </div>

        {/* Bottom spacer for mobile scrolling */}
        <div className="h-4" />
      </div>
    </FullScreenModal>
  )
}
