import React, { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useQuery } from '@tanstack/react-query'
import { paymentProviderAPI } from '@/services/paymentProvider.service'
import {
  DollarSign,
  CheckCircle2,
  Loader2,
} from 'lucide-react'
import type { WizardState, CostStructureData } from '../PaymentSetupWizard'
import { vigente } from '../wizardDatos'

interface CostStructureStepProps {
  state: WizardState
  dispatch: React.Dispatch<any>
  /** Avisa el costo que se leyó del servidor (D18: el asistente sólo guarda lo que cambie contra esto). */
  alCargar?: (merchantId: string, data: CostStructureData) => void
}

const RATE_FIELDS = [
  { key: 'debitRate' as const, label: 'Débito', color: 'text-blue-600' },
  { key: 'creditRate' as const, label: 'Crédito', color: 'text-green-600' },
  { key: 'amexRate' as const, label: 'AMEX', color: 'text-purple-600' },
  { key: 'internationalRate' as const, label: 'Internacional', color: 'text-orange-600' },
]

export const CostStructureStep: React.FC<CostStructureStepProps> = ({ state, dispatch, alCargar }) => {
  const merchantSlots = useMemo(() => {
    const slots: Array<{ slot: string; merchantId: string; displayName: string }> = []
    if (state.merchants.primary) {
      slots.push({
        slot: 'PRIMARY',
        merchantId: state.merchants.primary.merchantId,
        displayName: state.merchants.primary.merchant.displayName || state.merchants.primary.merchantId,
      })
    }
    if (state.merchants.secondary) {
      slots.push({
        slot: 'SECONDARY',
        merchantId: state.merchants.secondary.merchantId,
        displayName: state.merchants.secondary.merchant.displayName || state.merchants.secondary.merchantId,
      })
    }
    if (state.merchants.tertiary) {
      slots.push({
        slot: 'TERTIARY',
        merchantId: state.merchants.tertiary.merchantId,
        displayName: state.merchants.tertiary.merchant.displayName || state.merchants.tertiary.merchantId,
      })
    }
    return slots
  }, [state.merchants])

  if (merchantSlots.length === 0) {
    return (
      <div className="rounded-2xl border border-border/50 bg-card p-6 text-center">
        <DollarSign className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <h3 className="font-semibold mb-2">Sin cuentas seleccionadas</h3>
        <p className="text-sm text-muted-foreground">
          Regresa al paso 1 para seleccionar al menos una cuenta de cobro
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-border/50 bg-card p-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 rounded-xl bg-amber-500/10">
            <DollarSign className="h-5 w-5 text-amber-600" />
          </div>
          <div>
            <h3 className="font-semibold">Costos del Proveedor</h3>
            <p className="text-sm text-muted-foreground">
              Lo que el proveedor cobra a Avoqado por cada transacción
            </p>
          </div>
        </div>
      </div>

      {/* Cost structure per merchant */}
      {merchantSlots.map(({ slot, merchantId, displayName }) => (
        <MerchantCostCard
          key={merchantId}
          slot={slot}
          merchantId={merchantId}
          displayName={displayName}
          state={state}
          dispatch={dispatch}
          alCargar={alCargar}
        />
      ))}
    </div>
  )
}

function MerchantCostCard({
  slot,
  merchantId,
  displayName,
  state,
  dispatch,
  alCargar,
}: {
  slot: string
  merchantId: string
  displayName: string
  state: WizardState
  dispatch: React.Dispatch<any>
  alCargar?: (merchantId: string, data: CostStructureData) => void
}) {
  // Fetch existing cost structures for this merchant
  const {
    data: existingCosts = [],
    isLoading: costsLoading,
    isError: sinLeer,
    refetch,
  } = useQuery({
    queryKey: ['cost-structures', merchantId],
    queryFn: () => paymentProviderAPI.getProviderCostStructures({ merchantAccountId: merchantId, active: true }),
    enabled: !!merchantId,
  })

  // El que rige hoy; uno programado para después no es el costo de hoy (na86e4ce).
  const existing = vigente(existingCosts)
  const hasExisting = !!existing
  const programado = existingCosts.find(c => Date.parse(c.effectiveFrom) > Date.now())
  const currentData = state.costStructures[merchantId]

  // Initialize with existing data if available
  useEffect(() => {
    if (costsLoading || sinLeer) return
    if (existing) {
      const round4 = (n: number) => Math.round(n * 10000) / 10000
      // Only skip if already loaded from this same existing record
      if (currentData?.mode === 'existing' && currentData?.existingId === existing.id) return
      const data: CostStructureData = {
        mode: 'existing',
        existingId: existing.id,
        debitRate: round4(Number(existing.debitRate) * 100),
        creditRate: round4(Number(existing.creditRate) * 100),
        amexRate: round4(Number(existing.amexRate) * 100),
        internationalRate: round4(Number(existing.internationalRate) * 100),
        // Hidrata el flag desde la estructura cargada (null/true = no
        // marcado; false = marcado).
        includesTax: (existing as any).includesTax ?? null,
        taxRate: (existing as any).taxRate != null ? Number((existing as any).taxRate) : undefined,
        fixedCostPerTransaction: Number(existing.fixedCostPerTransaction || 0),
        monthlyFee: Number(existing.monthlyFee || 0),
      }
      dispatch({ type: 'SET_COST_STRUCTURE', merchantId, data })
      alCargar?.(merchantId, data)
    } else if (!currentData) {
      // No existing costs — initialize with empty (new) structure
      dispatch({
        type: 'SET_COST_STRUCTURE',
        merchantId,
        data: {
          mode: 'new',
          debitRate: 0,
          creditRate: 0,
          amexRate: 0,
          internationalRate: 0,
          includesTax: null,
          fixedCostPerTransaction: 0,
          monthlyFee: 0,
        },
      })
    }
  }, [costsLoading, sinLeer, hasExisting, existingCosts, merchantId, dispatch]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRateChange = (field: keyof CostStructureData, value: string) => {
    const numValue = value === '' ? 0 : parseFloat(value)
    if (isNaN(numValue)) return
    const rounded = Math.round(numValue * 10000) / 10000
    const current = currentData || {
      mode: 'new' as const,
      debitRate: 0,
      creditRate: 0,
      amexRate: 0,
      internationalRate: 0,
      fixedCostPerTransaction: 0,
      monthlyFee: 0,
    }
    dispatch({
      type: 'SET_COST_STRUCTURE',
      merchantId,
      data: { ...current, [field]: rounded },
    })
  }

  const handleAddTaxToggle = (addTax: boolean) => {
    const current = currentData || {
      mode: 'new' as const,
      debitRate: 0,
      creditRate: 0,
      amexRate: 0,
      internationalRate: 0,
      fixedCostPerTransaction: 0,
      monthlyFee: 0,
    }
    dispatch({
      type: 'SET_COST_STRUCTURE',
      merchantId,
      // marcado → tasas son base (includesTax: false). desmarcado → final (true).
      data: { ...current, includesTax: !addTax },
    })
  }

  const addTax = currentData?.includesTax === false

  return (
    <div className="rounded-2xl border border-border/50 bg-card p-6">
      <div className="flex items-center justify-between mb-4">
        <h4 className="font-medium">
          Cuenta {slot}: <span className="text-primary">{displayName}</span>
        </h4>
        {hasExisting && (
          <span className="text-xs text-green-600 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            Estructura existente
          </span>
        )}
      </div>

      {costsLoading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : sinLeer && !currentData ? (
        // Vacía parecería «sin costo», y capturar una tasa reemplazaría a las que sí tiene.
        <div className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
          <p>No pudimos leer el costo de esta cuenta. «Guardar» no lo va a cambiar.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {programado && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Hay un costo programado que empieza el{' '}
              {/* «Vigente desde» es un día que se elige y se guarda a medianoche UTC: en hora de México saldría el día anterior. */}
              {new Date(programado.effectiveFrom).toLocaleDateString('es-MX', { dateStyle: 'long', timeZone: 'UTC' })}.{' '}
              {hasExisting ? 'Aquí ves el de hoy.' : 'Hoy no rige ninguno; si guardas uno aquí, reemplaza al programado.'}
            </p>
          )}
          {/* Rate inputs */}
          <div className="grid grid-cols-2 gap-4">
            {RATE_FIELDS.map(field => (
              <div key={field.key} className="space-y-1.5">
                <Label className="text-sm">{field.label}</Label>
                <div className="relative">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={currentData?.[field.key] ? Number(Number(currentData[field.key]).toFixed(4)) : ''}
                    onChange={e => handleRateChange(field.key, e.target.value)}
                    className="h-12 text-base pr-8"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                    %
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Tax checkbox */}
          <label className="flex items-start gap-3 rounded-xl border border-input bg-muted/20 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={addTax}
              onChange={e => handleAddTaxToggle(e.target.checked)}
              className="mt-0.5 h-4 w-4 cursor-pointer"
            />
            <div className="flex-1">
              <p className="text-sm font-semibold">Las tasas de arriba NO incluyen IVA (sumar 16%)</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Marca cuando el contrato dice <strong>“X% + IVA”</strong>. El sistema multiplicará por 1.16 al calcular el costo final.
                {addTax && (currentData?.creditRate ?? 0) > 0 && (
                  <>
                    {' '}
                    Costo final crédito: <strong>{((currentData?.creditRate ?? 0) * 1.16).toFixed(3)}%</strong>.
                  </>
                )}
              </p>
            </div>
          </label>

          {/* Fixed costs */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm">Cuota fija/transacción</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                  $
                </span>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={currentData?.fixedCostPerTransaction ? Number(Number(currentData.fixedCostPerTransaction).toFixed(2)) : ''}
                  onChange={e => handleRateChange('fixedCostPerTransaction', e.target.value)}
                  className="h-12 text-base pl-7"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm">Cuota mensual</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                  $
                </span>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={currentData?.monthlyFee ? Number(Number(currentData.monthlyFee).toFixed(2)) : ''}
                  onChange={e => handleRateChange('monthlyFee', e.target.value)}
                  className="h-12 text-base pl-7"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
