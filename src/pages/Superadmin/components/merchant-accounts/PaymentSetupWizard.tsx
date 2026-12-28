import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Button } from '@/components/ui/button'
import { isProviderCompatibleWithBrand } from '@/lib/providerDeviceCompatibility'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  paymentProviderAPI,
  type MerchantAccount,
  type MerchantAccountListItem,
} from '@/services/paymentProvider.service'
import {
  setOrganizationPaymentConfig,
  setOrganizationPricing,
} from '@/services/superadmin-organizations.service'
import { bulkCreateSettlementConfigurations, getSettlementConfigurations } from '@/services/settlementConfiguration.service'
import { usePositionConfirm } from '../position-lock/PositionConfirmDialog'
import {
  isPositionConfirmCancel,
  isStalePosition,
  seenFromConfig,
  serverMessage,
  type SeenAccounts,
} from '../position-lock/positionLock'
import {
  Building2,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Calendar,
  ClipboardCheck,
  Smartphone,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Save,
  Store,
} from 'lucide-react'

import { MerchantStep } from './wizard-steps/MerchantStep'
import { TerminalStep } from './wizard-steps/TerminalStep'
import { CostStructureStep } from './wizard-steps/CostStructureStep'
import { VenuePricingStep } from './wizard-steps/VenuePricingStep'
import { SettlementStep } from './wizard-steps/SettlementStep'
import { VenueOverridesStep } from './wizard-steps/VenueOverridesStep'
import { SummaryStep } from './wizard-steps/SummaryStep'
import { formularioDePlazos, mismoPlazo, plazosDelServidor, plazosPorTarjeta, TARJETAS, vigente, type Corte, type Tarjeta } from './wizardDatos'

// ===== TYPES =====

export interface WizardContext {
  organizationId: string
  orgName: string
  orgType?: string
  initialVenueId?: string
  initialVenueName?: string
  initialVenueSlug?: string
}

export interface PaymentSetupWizardProps {
  open: boolean
  onClose: () => void
  context: WizardContext
}

export interface MerchantSelection {
  mode: 'existing'
  merchantId: string
  merchant: MerchantAccount
}

export interface NewMerchantData {
  provider: string
  serialNumber: string
  brand: string
  model: string
  displayName: string
  environment: 'SANDBOX' | 'PRODUCTION'
  businessCategory: string
}

export interface CostStructureData {
  mode: 'existing' | 'new'
  existingId?: string
  debitRate: number
  creditRate: number
  amexRate: number
  internationalRate: number
  /** Si las tasas YA incluyen IVA (true) o son base y el backend agrega IVA
   *  al calcular fees (false). null/undefined = legacy. */
  includesTax?: boolean | null
  taxRate?: number
  fixedCostPerTransaction: number
  monthlyFee: number
}

export interface PricingData {
  debitRate: number
  creditRate: number
  amexRate: number
  internationalRate: number
  includesTax?: boolean | null
  taxRate?: number
  fixedFeePerTransaction: number
  monthlyServiceFee: number
}

export interface SettlementData {
  dayType: 'BUSINESS_DAYS' | 'CALENDAR_DAYS'
  cutoffTime: string
  cutoffTimezone: string
  debitDays: number
  creditDays: number
  amexDays: number
  internationalDays: number
  otherDays: number
  /** Las tarjetas cuyo corte o tipo de días NO es el general de arriba (na86e4ce: antes se pisaban con el de débito). */
  propios?: Partial<Record<Tarjeta, Corte>>
}

export interface VenueOverride {
  venueId: string
  venueName: string
  venueSlug: string
  enabled: boolean
  pricing?: PricingData
  settlement?: SettlementData
  existingPricingId?: string
}

export interface WizardState {
  currentStep: number
  merchants: {
    primary: MerchantSelection | null
    secondary: MerchantSelection | null
    tertiary: MerchantSelection | null
  }
  newMerchant: NewMerchantData | null
  terminalAssignments: Record<string, string[]>
  costStructures: Record<string, CostStructureData>
  pricing: {
    PRIMARY?: PricingData
    SECONDARY?: PricingData
    TERTIARY?: PricingData
  }
  settlement: SettlementData
  venueOverrides: Record<string, VenueOverride>
}

type WizardAction =
  | { type: 'SET_STEP'; step: number }
  | { type: 'SET_PRIMARY_MERCHANT'; merchant: MerchantSelection | null }
  | { type: 'SET_SECONDARY_MERCHANT'; merchant: MerchantSelection | null }
  | { type: 'SET_TERTIARY_MERCHANT'; merchant: MerchantSelection | null }
  | { type: 'SET_NEW_MERCHANT'; data: NewMerchantData | null }
  | { type: 'SET_TERMINAL_ASSIGNMENTS'; merchantId: string; terminalIds: string[] }
  | { type: 'SET_COST_STRUCTURE'; merchantId: string; data: CostStructureData }
  | { type: 'SET_PRICING'; slot: 'PRIMARY' | 'SECONDARY' | 'TERTIARY'; data: PricingData }
  | { type: 'SET_SETTLEMENT'; data: SettlementData }
  | { type: 'INIT_VENUE_OVERRIDES'; venues: Array<{ id: string; name: string; slug: string }> }
  | { type: 'TOGGLE_VENUE_OVERRIDE'; venueId: string }
  | { type: 'SET_VENUE_PRICING'; venueId: string; data: PricingData; existingPricingId?: string }
  | { type: 'SET_VENUE_SETTLEMENT'; venueId: string; data: SettlementData }
  | { type: 'SET_VENUE_EXISTING_PRICING_ID'; venueId: string; existingPricingId: string | null }
  | { type: 'RESET' }

// Blumon defaults: DEBIT/CREDIT 1d, AMEX 3d, INTERNATIONAL 3d, OTHER 2d
const DEFAULT_SETTLEMENT: SettlementData = {
  dayType: 'BUSINESS_DAYS',
  cutoffTime: '23:00',
  cutoffTimezone: 'America/Mexico_City',
  debitDays: 1,
  creditDays: 1,
  amexDays: 3,
  internationalDays: 3,
  otherDays: 2,
}

export const DEFAULT_PRICING: PricingData = {
  debitRate: 2.2,
  creditRate: 2.5,
  amexRate: 3.5,
  internationalRate: 3.8,
  fixedFeePerTransaction: 0,
  monthlyServiceFee: 0,
}

// ===== D18: guardar sólo lo que cambió =====

const round4 = (n: number) => Math.round(n * 10000) / 10000

/** Una tarifa guardada (fracciones) como la edita el asistente (porcentaje), con su IVA (`includesTax` y `taxRate`). */
function tarifaDe(p: any): PricingData {
  return {
    debitRate: round4(Number(p.debitRate) * 100),
    creditRate: round4(Number(p.creditRate) * 100),
    amexRate: round4(Number(p.amexRate) * 100),
    internationalRate: round4(Number(p.internationalRate) * 100),
    includesTax: p.includesTax ?? null,
    taxRate: p.taxRate != null ? Number(p.taxRate) : undefined,
    fixedFeePerTransaction: Number(p.fixedFeePerTransaction || 0),
    monthlyServiceFee: Number(p.monthlyServiceFee || 0),
  }
}

const LLAVES_DE_TARIFA = [
  'debitRate',
  'creditRate',
  'amexRate',
  'internationalRate',
  'includesTax',
  'taxRate',
  'fixedFeePerTransaction',
  'monthlyServiceFee',
] as const
const LLAVES_DE_COSTO = [
  'debitRate',
  'creditRate',
  'amexRate',
  'internationalRate',
  'includesTax',
  'taxRate',
  'fixedCostPerTransaction',
  'monthlyFee',
] as const

// `taxRate` sin dato es el default de la columna (0.16); lo demás sin dato es null.
const valor = (o: any, k: PropertyKey) => o[k] ?? (k === 'taxRate' ? 0.16 : null)
function iguales<T>(a: T | undefined, b: T | undefined, llaves: readonly (keyof T)[]): boolean {
  return !!a && !!b && llaves.every(k => valor(a, k) === valor(b, k))
}

/** ¿Misma tarifa? El IVA cuenta: «sin definir» (`null`) no es «incluido» (`true`) ni «más IVA» (`false`). */
export const mismaTarifa = (a?: PricingData, b?: PricingData) => iguales(a, b, LLAVES_DE_TARIFA)

/** «Costos» siembra ceros cuando la cuenta no tiene costo. Sin ningún importe no es un costo, aunque se haya tocado el IVA. */
const costoVacio = (c: CostStructureData) =>
  !c.debitRate && !c.creditRate && !c.amexRate && !c.internationalRate && !c.fixedCostPerTransaction && !c.monthlyFee

/** Lo que el asistente leyó del servidor al abrirse (y lo que ya guardó): «Guardar» sólo escribe lo que difiere de esto. */
interface Cargado {
  costo: Record<string, CostStructureData>
  tarifaOrg?: PricingData
  /** Los plazos leídos: de qué cuenta son, qué tarjetas ya tienen uno (vigente o programado) y cuáles se mandaron sin que
   *  llegara la respuesta. */
  plazos?: { cuenta: string; datos: SettlementData; tarjetas: Tarjeta[]; enDuda: Set<Tarjeta> }
  /** Qué cuentas tiene cada terminal (`terminal|cuenta`): las del resumen y las que esta pantalla fue asignando. */
  asignadas: Set<string>
  sucursales: Record<string, { pricing: PricingData; id: string }>
  /** Codex r9 #2: lo que se mandó y cuya respuesta no llegó; no sabemos qué quedó. Sólo ESO se vuelve a escribir aunque se vea
   *  igual a la foto: antes se repetía todo, también lo que nadie editó (na86e4ce, Codex r1 H9). */
  incierto: Set<string>
}
const nadaCargado = (): Cargado => ({ costo: {}, sucursales: {}, asignadas: new Set(), incierto: new Set() })

const initialState: WizardState = {
  currentStep: 0,
  merchants: { primary: null, secondary: null, tertiary: null },
  newMerchant: null,
  terminalAssignments: {},
  costStructures: {},
  pricing: { PRIMARY: { ...DEFAULT_PRICING } },
  settlement: { ...DEFAULT_SETTLEMENT },
  venueOverrides: {},
}

function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case 'SET_STEP':
      return { ...state, currentStep: action.step }
    case 'SET_PRIMARY_MERCHANT':
      return { ...state, merchants: { ...state.merchants, primary: action.merchant } }
    case 'SET_SECONDARY_MERCHANT':
      return { ...state, merchants: { ...state.merchants, secondary: action.merchant } }
    case 'SET_TERTIARY_MERCHANT':
      return { ...state, merchants: { ...state.merchants, tertiary: action.merchant } }
    case 'SET_NEW_MERCHANT':
      return { ...state, newMerchant: action.data }
    case 'SET_TERMINAL_ASSIGNMENTS':
      return {
        ...state,
        terminalAssignments: { ...state.terminalAssignments, [action.merchantId]: action.terminalIds },
      }
    case 'SET_COST_STRUCTURE':
      return {
        ...state,
        costStructures: { ...state.costStructures, [action.merchantId]: action.data },
      }
    case 'SET_PRICING':
      return { ...state, pricing: { ...state.pricing, [action.slot]: action.data } }
    case 'SET_SETTLEMENT':
      return { ...state, settlement: action.data }
    case 'INIT_VENUE_OVERRIDES': {
      const overrides: Record<string, VenueOverride> = {}
      for (const v of action.venues) {
        // Preserve existing override state if already initialized
        if (state.venueOverrides[v.id]) {
          overrides[v.id] = state.venueOverrides[v.id]
        } else {
          overrides[v.id] = {
            venueId: v.id,
            venueName: v.name,
            venueSlug: v.slug,
            enabled: false,
          }
        }
      }
      return { ...state, venueOverrides: overrides }
    }
    case 'TOGGLE_VENUE_OVERRIDE': {
      const existing = state.venueOverrides[action.venueId]
      if (!existing) return state
      return {
        ...state,
        venueOverrides: {
          ...state.venueOverrides,
          [action.venueId]: {
            ...existing,
            enabled: !existing.enabled,
            // When enabling, seed with org defaults
            ...(!existing.enabled
              ? {
                  pricing: existing.pricing || { ...DEFAULT_PRICING },
                  settlement: existing.settlement || { ...state.settlement },
                }
              : {}),
          },
        },
      }
    }
    case 'SET_VENUE_PRICING': {
      const existing = state.venueOverrides[action.venueId]
      if (!existing) return state
      return {
        ...state,
        venueOverrides: {
          ...state.venueOverrides,
          [action.venueId]: {
            ...existing,
            pricing: action.data,
            ...(action.existingPricingId ? { existingPricingId: action.existingPricingId } : {}),
          },
        },
      }
    }
    case 'SET_VENUE_SETTLEMENT': {
      const existing = state.venueOverrides[action.venueId]
      if (!existing) return state
      return {
        ...state,
        venueOverrides: {
          ...state.venueOverrides,
          [action.venueId]: { ...existing, settlement: action.data },
        },
      }
    }
    case 'SET_VENUE_EXISTING_PRICING_ID': {
      const existing = state.venueOverrides[action.venueId]
      if (!existing) return state
      const updated = { ...existing }
      if (action.existingPricingId === null) {
        delete updated.existingPricingId
      } else {
        updated.existingPricingId = action.existingPricingId
      }
      return {
        ...state,
        venueOverrides: {
          ...state.venueOverrides,
          [action.venueId]: updated,
        },
      }
    }
    case 'RESET':
      return { ...initialState }
    default:
      return state
  }
}

// ===== STEP DEFINITIONS =====

const STEPS = [
  { key: 'merchants', label: 'Cuentas', icon: Building2, description: 'Cuentas de cobro' },
  { key: 'terminals', label: 'Terminales', icon: Smartphone, description: 'Asignar terminales' },
  { key: 'costs', label: 'Costos', icon: DollarSign, description: 'Costos del proveedor' },
  { key: 'pricing', label: 'Pricing', icon: CreditCard, description: 'Tarifas org. default' },
  { key: 'settlement', label: 'Liquidación', icon: Calendar, description: 'Plazos de pago' },
  { key: 'venues', label: 'Sucursales', icon: Store, description: 'Tarifas por sucursal' },
  { key: 'summary', label: 'Resumen', icon: ClipboardCheck, description: 'Revisar y confirmar' },
]

// ===== MAIN COMPONENT =====

const SIN_CUENTAS: MerchantAccountListItem[] = []

export const PaymentSetupWizard: React.FC<PaymentSetupWizardProps> = ({ open, onClose, context }) => {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [state, dispatch] = useReducer(wizardReducer, initialState)
  const [saving, setSaving] = useState(false)
  const { run, dialog: positionConfirmDialog } = usePositionConfirm()

  // Fetch existing config for pre-fill
  const resumenQuery = useQuery({
    queryKey: ['payment-setup-summary', 'organization', context.organizationId],
    queryFn: () => paymentProviderAPI.getPaymentSetupSummary('organization', context.organizationId),
    enabled: open,
  })

  const existingSummary = resumenQuery.data

  // Fetch all merchant accounts for selection
  const cuentasQuery = useQuery({
    queryKey: ['merchant-accounts-list-active'],
    queryFn: () => paymentProviderAPI.getMerchantAccountsList({ active: true }),
    enabled: open,
  })

  const allMerchants = cuentasQuery.data ?? SIN_CUENTAS

  // Los plazos son de la cuenta principal ELEGIDA: al cambiarla se leen los suyos (antes se quedaban los de la anterior y se
  // guardaban en la nueva). `gcTime: 0`: al reabrir nunca se llena con una lectura vieja.
  const principalId = state.merchants.primary?.merchantId
  const plazosQuery = useQuery({
    queryKey: ['settlement-configs', 'wizard', principalId],
    queryFn: () => getSettlementConfigurations({ merchantAccountId: principalId! }),
    enabled: open && !!principalId,
    gcTime: 0,
  })
  const [plazosDe, setPlazosDe] = useState<string>()
  const plazosLeidos = plazosDe === principalId
  const [lleno, setLleno] = useState(false)
  const [creando, setCreando] = useState(false)
  // «Guardar» compara contra lo leído: hasta que todo esté leído no hay contra qué, y mandaría como cambio lo que nadie editó.
  // Con los plazos ilegibles sí deja: no se escriben.
  const leyendo = !lleno || cuentasQuery.isFetching || (!plazosLeidos && (plazosQuery.isFetching || !plazosQuery.isError))

  // Pre-fill wizard with existing data when reopening
  const prefilled = useRef(false)
  const cargado = useRef<Cargado>(nadaCargado())
  // D18: pasos que la persona abrió. La tarifa de organización que NO existe (la de default) sólo se crea si la vio.
  const vistos = useRef(new Set<string>())
  useEffect(() => {
    if (open) vistos.current.add(STEPS[state.currentStep].key)
    else vistos.current.clear()
  }, [open, state.currentStep])
  const vio = (paso: string) => vistos.current.has(paso) || vistos.current.has('summary')
  // Candado de posiciones (Codex p12-r4 #5): las cuentas «vistas» son las de la PRIMERA lectura con la que se llenó el
  // formulario, no las de una recarga posterior (al volver a la pestaña) que el formulario no muestra.
  const seenAtFill = useRef<SeenAccounts | undefined>(undefined)
  useEffect(() => {
    if (!open) {
      seenAtFill.current = undefined
      return
    }
    if (seenAtFill.current === undefined && existingSummary !== undefined) {
      seenAtFill.current = seenFromConfig(existingSummary.config ?? null)
    }
  }, [open, existingSummary])
  useEffect(() => {
    if (!open) {
      prefilled.current = false
      cargado.current = nadaCargado()
      setPlazosDe(undefined)
      setLleno(false)
      return
    }
    if (prefilled.current || !existingSummary || !cuentasQuery.isSuccess) return
    prefilled.current = true

    // D18 (Codex r2 #2): sin configuración de cuentas igual se cargan las tarifas que existan (antes se mostraban las de
    // default y podían reemplazarlas).
    const config = existingSummary.config ?? {}

    // Pre-select merchants
    if (config.primaryAccountId) {
      const m = allMerchants.find(a => a.id === config.primaryAccountId)
      if (m) {
        dispatch({ type: 'SET_PRIMARY_MERCHANT', merchant: { mode: 'existing', merchantId: m.id, merchant: m as any } })
      }
    }
    if (config.secondaryAccountId) {
      const m = allMerchants.find(a => a.id === config.secondaryAccountId)
      if (m) {
        dispatch({ type: 'SET_SECONDARY_MERCHANT', merchant: { mode: 'existing', merchantId: m.id, merchant: m as any } })
      }
    }
    if (config.tertiaryAccountId) {
      const m = allMerchants.find(a => a.id === config.tertiaryAccountId)
      if (m) {
        dispatch({ type: 'SET_TERTIARY_MERCHANT', merchant: { mode: 'existing', merchantId: m.id, merchant: m as any } })
      }
    }

    // Pre-fill terminal assignments from existing data
    const terminals = existingSummary.terminals || []
    const foto = nadaCargado() // D18: la foto contra la que «Guardar» decide qué cambió (sólo eso se escribe).
    const terminalMap: Record<string, string[]> = {}
    for (const t of terminals) {
      const assignedIds = t.assignedMerchantIds || []
      for (const merchantId of assignedIds) {
        foto.asignadas.add(`${t.id}|${merchantId}`)
        if (!terminalMap[merchantId]) terminalMap[merchantId] = []
        terminalMap[merchantId].push(t.id)
      }
    }
    for (const [merchantId, terminalIds] of Object.entries(terminalMap)) {
      dispatch({ type: 'SET_TERMINAL_ASSIGNMENTS', merchantId, terminalIds })
    }

    // Pre-fill cost structures from nested merchant data
    const accounts = [
      { account: config.primaryAccount, merchantIdKey: 'primaryAccountId' },
      { account: config.secondaryAccount, merchantIdKey: 'secondaryAccountId' },
      { account: config.tertiaryAccount, merchantIdKey: 'tertiaryAccountId' },
    ]
    for (const { account } of accounts) {
      const cs: any = vigente(account?.costStructures ?? [])
      if (!cs) continue
      const data: CostStructureData = {
        mode: 'existing',
        existingId: cs.id,
        debitRate: round4(Number(cs.debitRate) * 100),
        creditRate: round4(Number(cs.creditRate) * 100),
        amexRate: round4(Number(cs.amexRate) * 100),
        internationalRate: round4(Number(cs.internationalRate) * 100),
        // D18: sin esto, «Guardar» mandaba `includesTax: null` y borraba el «más IVA» del costo.
        includesTax: cs.includesTax ?? null,
        taxRate: cs.taxRate != null ? Number(cs.taxRate) : undefined,
        fixedCostPerTransaction: Number(cs.fixedCostPerTransaction || 0),
        monthlyFee: Number(cs.monthlyFee || 0),
      }
      dispatch({ type: 'SET_COST_STRUCTURE', merchantId: account.id, data })
      foto.costo[account.id] = data
    }

    // Pre-fill pricing from existing org pricing structures: la VIGENTE de cada posición (antes ganaba la más vieja activa).
    const pricingStructures = existingSummary.pricingStructures || []
    for (const slot of ['PRIMARY', 'SECONDARY', 'TERTIARY'] as const) {
      const ps = vigente(pricingStructures.filter((p: any) => p.accountType === slot))
      if (!ps) continue
      const data = tarifaDe(ps)
      dispatch({ type: 'SET_PRICING', slot, data })
      if (slot === 'PRIMARY') foto.tarifaOrg = data
    }

    // Pre-fill venue overrides from existing venue pricing structures
    const summaryVenues = existingSummary.venues || []
    const venuePricingList = existingSummary.venuePricingStructures || []
    if (summaryVenues.length > 0) {
      // Init all venues, enable those with existing pricing
      dispatch({
        type: 'INIT_VENUE_OVERRIDES',
        venues: summaryVenues.map((v: any) => ({ id: v.id, name: v.name, slug: v.slug })),
      })

      for (const venue of summaryVenues) {
        // D18: el asistente sólo maneja la tarifa PRIMARY de la sucursal (así la crea); antes tomaba la más reciente de
        // CUALQUIER posición y podía reescribir o desactivar la SECONDARY.
        const vps = vigente(venuePricingList.filter((p: any) => p.venueId === venue.id && p.accountType === 'PRIMARY'))
        if (!vps) continue
        const data = tarifaDe(vps)
        // Enable the override and set its pricing (with existing ID for upsert)
        dispatch({ type: 'TOGGLE_VENUE_OVERRIDE', venueId: venue.id })
        dispatch({ type: 'SET_VENUE_PRICING', venueId: venue.id, data, existingPricingId: vps.id })
        foto.sucursales[venue.id] = { pricing: data, id: vps.id }
      }
    }
    cargado.current = foto
    setLleno(true)
  }, [open, existingSummary, allMerchants, cuentasQuery.isSuccess])

  const handleClose = useCallback(() => {
    dispatch({ type: 'RESET' })
    onClose()
  }, [onClose])

  const costosCapturados = Object.values(state.costStructures).filter(c => !costoVacio(c)).length

  const isStepConfigured = (stepIndex: number): boolean => {
    if (!lleno) return false // mientras carga, el formulario trae los valores de fábrica
    switch (stepIndex) {
      case 0:
        return !!state.merchants.primary
      case 1:
        return Object.values(state.terminalAssignments).some(ids => ids.length > 0)
      case 2:
        return costosCapturados > 0
      case 3:
        return !!state.pricing.PRIMARY
      case 4:
        return plazosLeidos && state.settlement.debitDays > 0
      case 5: {
        const total = Object.keys(state.venueOverrides).length
        return total > 0
      }
      case 6:
        return false // Summary is never "configured"
      default:
        return false
    }
  }

  useEffect(() => {
    if (!open || !principalId || !plazosQuery.data || cargado.current.plazos?.cuenta === principalId) return
    const datos = formularioDePlazos(plazosQuery.data, DEFAULT_SETTLEMENT)
    dispatch({ type: 'SET_SETTLEMENT', data: datos })
    // Con uno programado la tarjeta YA tiene plazo: no se le crea otro al editar las demás.
    const tarjetas = TARJETAS.map(t => t.cardType).filter(t => plazosQuery.data.some(p => p.cardType === t))
    cargado.current.plazos = { cuenta: principalId, datos, tarjetas, enDuda: new Set() }
    setPlazosDe(principalId)
  }, [open, principalId, plazosQuery.data])

  const getStepSummary = (stepIndex: number): string => {
    if (!lleno) return '—'
    switch (stepIndex) {
      case 0: {
        const count = [state.merchants.primary, state.merchants.secondary, state.merchants.tertiary].filter(Boolean).length
        return count > 0 ? `${count} cuenta${count > 1 ? 's' : ''}` : '—'
      }
      case 1: {
        const total = Object.values(state.terminalAssignments).reduce((sum, ids) => sum + ids.length, 0)
        return total > 0 ? `${total} terminal${total > 1 ? 'es' : ''}` : '—'
      }
      case 2: {
        return costosCapturados > 0 ? `${costosCapturados} estructura${costosCapturados > 1 ? 's' : ''}` : '—'
      }
      case 3: {
        const p = state.pricing.PRIMARY
        if (p) {
          const avgMargin = ((p.debitRate + p.creditRate) / 2).toFixed(1)
          return `~${avgMargin}%`
        }
        return '—'
      }
      case 4:
        return plazosLeidos && state.settlement.debitDays > 0 ? `${state.settlement.debitDays}-${state.settlement.amexDays} días` : '—'
      case 5: {
        const enabledCount = Object.values(state.venueOverrides).filter(v => v.enabled).length
        const totalCount = Object.keys(state.venueOverrides).length
        if (totalCount === 0) return '—'
        return enabledCount > 0 ? `${enabledCount} personalizada${enabledCount > 1 ? 's' : ''}` : 'Todas usan org'
      }
      case 6:
        return ''
      default:
        return '—'
    }
  }

  const canProceed = (): boolean => {
    switch (state.currentStep) {
      case 0:
        return !!state.merchants.primary
      case 1:
        return true // Terminals are optional
      case 2:
        return true // Cost structures are optional (can auto-create)
      case 3:
        return true // Pricing is optional
      case 4:
        return true // Settlement has defaults
      case 5:
        return true // Venue overrides are optional
      case 6:
        return !!state.merchants.primary
      default:
        return false
    }
  }

  const handleNext = () => {
    if (state.currentStep < STEPS.length - 1) {
      dispatch({ type: 'SET_STEP', step: state.currentStep + 1 })
    }
  }

  const handlePrev = () => {
    if (state.currentStep > 0) {
      dispatch({ type: 'SET_STEP', step: state.currentStep - 1 })
    }
  }

  const handleSave = async () => {
    if (!state.merchants.primary) return

    setSaving(true)
    const sinAsignar: Array<{ id?: string; texto: string }> = []
    const conservan: string[] = []
    // La foto de este guardado: una lectura que llegue a media escritura no la cambia.
    const { incierto, asignadas, plazos } = cargado.current
    try {
      const primary = state.merchants.primary

      if (primary.mode === 'existing') {
        const configuredMerchants = [
          state.merchants.primary,
          state.merchants.secondary,
          state.merchants.tertiary,
        ].filter((m): m is MerchantSelection => !!m)
        const configuredMerchantIds = new Set(configuredMerchants.map(m => m.merchantId))
        // Sólo para decidir si se quita una cuenta que ya no está entre las elegidas; se lee antes de escribir nada.
        const hayFueraDeLasElegidas = [...asignadas].some(par => !configuredMerchantIds.has(par.split('|')[1]))
        const proveedores = hayFueraDeLasElegidas ? await paymentProviderAPI.getAllPaymentProviders() : []

        // 1. Create/update OrganizationPaymentConfig FIRST, through the position lock (tarifa al comercio, paso 1): if the
        // server asks to confirm and the operator cancels (or it fails), NOTHING else is written — no terminal is touched.
        await run(
          pc =>
            setOrganizationPaymentConfig(context.organizationId, {
              primaryAccountId: primary.merchantId,
              secondaryAccountId: state.merchants.secondary?.merchantId,
              tertiaryAccountId: state.merchants.tertiary?.merchantId,
              positionConfirmations: pc,
            }),
          // The accounts this screen shows are the org config it loaded (`undefined` while unread: assert none).
          seenAtFill.current ?? (existingSummary === undefined ? undefined : seenFromConfig(existingSummary.config ?? null)),
        )

        // 2. Batch assign terminals for ALL configured merchants + reconcile orphans
        // Phase 1a: Assign terminals per merchant
        const orgTerminals = existingSummary?.terminals || []
        const nombreDe = (t?: { name?: string | null; serialNumber?: string | null }) =>
          t ? `${t.name || 'Terminal'}${t.serialNumber ? ` (serie ${t.serialNumber})` : ''}` : 'Una terminal'
        const cuentaDe = (m: MerchantSelection) => m.merchant.displayName || m.merchantId
        for (const merchant of configuredMerchants) {
          const tIds = state.terminalAssignments[merchant.merchantId] || []
          if (tIds.length > 0) {
            const nuevas = new Set(tIds.filter(t => !asignadas.has(`${t}|${merchant.merchantId}`)))
            nuevas.forEach(t => asignadas.add(`${t}|${merchant.merchantId}`)) // antes de mandar: la respuesta puede no llegar
            // Contesta 200 aunque algunas no entren: las que fallaron vienen en `errors`, con el id de la terminal en el texto.
            const { errors } = await paymentProviderAPI.batchAssignTerminals(merchant.merchantId, tIds)
            for (const error of errors ?? []) {
              const id = tIds.find(t => error.includes(t))
              if (id && nuevas.has(id)) asignadas.delete(`${id}|${merchant.merchantId}`)
              const nombre = nombreDe(orgTerminals.find(t => t.id === id))
              const razon = error.includes('Cannot assign')
                ? 'su marca no funciona con esa cuenta'
                : error.replace(/^Error asignando terminal \S+: /, '').split(id ?? nombre).join(nombre)
              sinAsignar.push({ id, texto: `${nombre} no quedó con ${cuentaDe(merchant)}: ${razon}` })
            }
          }
        }

        // Phase 1b: Reconcile — remove orphaned merchant assignments from org terminals
        for (const terminal of orgTerminals) {
          // No aceptó una cuenta nueva: conserva las que tenía. Quitárselas la podía dejar sin ninguna para cobrar.
          if (sinAsignar.some(f => f.id === terminal.id)) continue
          // Su marca no funciona con ninguna de las cuentas elegidas: quitarle la de antes la dejaría sin cobrar (Codex r1 H1).
          const algunaSirve = configuredMerchants.some(m => {
            const providerId = allMerchants.find(a => a.id === m.merchantId)?.providerId ?? m.merchant.providerId
            const codigo = proveedores.find(p => p.id === providerId)?.code
            return !!codigo && isProviderCompatibleWithBrand(codigo, terminal.brand)
          })
          for (const par of [...asignadas].filter(a => a.startsWith(`${terminal.id}|`))) {
            const merchantId = par.split('|')[1]
            const configurada = configuredMerchantIds.has(merchantId)
            if (configurada && (state.terminalAssignments[merchantId] || []).includes(terminal.id)) continue
            if (!configurada && !algunaSirve) {
              conservan.push(nombreDe(terminal))
              continue
            }
            await paymentProviderAPI.removeMerchantFromTerminal(merchantId, terminal.id)
            asignadas.delete(par)
          }
        }

        // 3. Create/update cost structure de cada cuenta (antes sólo la principal) — sólo si cambió contra lo cargado (D18); el
        // sembrado en ceros nunca, tampoco tras un guardado que falló.
        for (const cuenta of configuredMerchants) {
          const { merchantId } = cuenta
          const clave = `costo:${merchantId}`
          const costData = state.costStructures[merchantId]
          if (!costData || (costData.mode === 'new' && costoVacio(costData))) continue
          if (!incierto.has(clave) && iguales(costData, cargado.current.costo[merchantId], LLAVES_DE_COSTO)) continue
          let existingId = costData.mode === 'existing' ? costData.existingId : undefined
          if (!existingId) {
            // Antes de crear se vuelve a leer: el alta reemplaza al que haya. Si es el que mandó un intento sin respuesta, se
            // actualiza; si no, la pantalla no lo conocía y no se pisa.
            const yaHay = vigente(await paymentProviderAPI.getProviderCostStructures({ merchantAccountId: merchantId, active: true }))
            if (yaHay && !incierto.has(clave)) {
              throw new Error(`${cuentaDe(cuenta)} ya tiene un costo que esta pantalla no mostraba, y no lo cambiamos. Cierra y vuelve a abrir.`)
            }
            existingId = yaHay?.id
          }
          incierto.add(clave)
          if (existingId) {
            // Update existing cost structure
            await paymentProviderAPI.updateProviderCostStructure(existingId, {
              debitRate: costData.debitRate / 100,
              creditRate: costData.creditRate / 100,
              amexRate: costData.amexRate / 100,
              internationalRate: costData.internationalRate / 100,
              includesTax: costData.includesTax ?? null,
              ...(costData.taxRate !== undefined ? { taxRate: costData.taxRate } : {}),
              fixedCostPerTransaction: costData.fixedCostPerTransaction,
              monthlyFee: costData.monthlyFee,
            } as any)
            const guardado: CostStructureData = { ...costData, mode: 'existing', existingId }
            if (costData.mode === 'new') dispatch({ type: 'SET_COST_STRUCTURE', merchantId, data: guardado })
            cargado.current.costo[merchantId] = guardado
          } else {
            // Create new cost structure — capture ID for subsequent saves
            const createdCS = await paymentProviderAPI.createProviderCostStructure({
              merchantAccountId: merchantId,
              debitRate: costData.debitRate / 100,
              creditRate: costData.creditRate / 100,
              amexRate: costData.amexRate / 100,
              internationalRate: costData.internationalRate / 100,
              includesTax: costData.includesTax ?? null,
              ...(costData.taxRate !== undefined ? { taxRate: costData.taxRate } : {}),
              fixedCostPerTransaction: costData.fixedCostPerTransaction,
              monthlyFee: costData.monthlyFee,
              effectiveFrom: new Date().toISOString(),
            } as any)
            // Update state so a second save uses update instead of create
            const guardado: CostStructureData = { ...costData, mode: 'existing', existingId: createdCS.id }
            dispatch({ type: 'SET_COST_STRUCTURE', merchantId, data: guardado })
            cargado.current.costo[merchantId] = guardado
          }
          incierto.delete(clave)
        }

        // 4. Create org-level pricing structure — sólo si cambió contra la vigente cargada; si no había, sólo si la persona vio
        // el paso (D18: antes se cerraba y se volvía a crear idéntica en cada «Guardar», o nacía la de default sin que nadie la viera).
        const pricingData = state.pricing.PRIMARY
        const tarifaAntes = cargado.current.tarifaOrg
        if (pricingData && (incierto.has('tarifa') || (tarifaAntes ? !mismaTarifa(pricingData, tarifaAntes) : vio('pricing')))) {
          incierto.add('tarifa')
          await setOrganizationPricing(context.organizationId, {
            accountType: 'PRIMARY',
            debitRate: pricingData.debitRate / 100,
            creditRate: pricingData.creditRate / 100,
            amexRate: pricingData.amexRate / 100,
            internationalRate: pricingData.internationalRate / 100,
            // Propaga el flag de IVA: VenuePricingStep lo setea al togglear
            // el checkbox "+ IVA". null/undefined → backend lo persiste como
            // null (legacy) y no aplica tax al calcular fees.
            includesTax: pricingData.includesTax ?? null,
            ...(pricingData.taxRate !== undefined ? { taxRate: pricingData.taxRate } : {}),
            fixedFeePerTransaction: pricingData.fixedFeePerTransaction,
            monthlyServiceFee: pricingData.monthlyServiceFee,
            effectiveFrom: new Date().toISOString(),
            // Por si este formulario se quedó viejo: si en el servidor ya está igual, no la cierra para crear otra idéntica.
            skipIfUnchanged: true,
          } as any)
          cargado.current.tarifaOrg = pricingData
          incierto.delete('tarifa')
        }

        // 5. Create settlement configs — SÓLO los plazos que la persona editó (D18) o que otro intento dejó en duda, más las
        // tarjetas sin ningún plazo, cada una con su corte (na86e4ce). Si los de esta principal no se pudieron leer, ninguno.
        if (plazos?.cuenta === primary.merchantId) {
          const antes = plazosPorTarjeta(plazos.datos)
          const ahora = plazosPorTarjeta(state.settlement)
          const cambiados = ahora.filter((p, i) => !mismoPlazo(p, antes[i]) || plazos.enDuda.has(p.cardType))
          if (cambiados.length > 0) {
            let configs = ahora.filter(p => cambiados.includes(p) || !plazos.tarjetas.includes(p.cardType))
            if (plazos.enDuda.size > 0) {
              // El intento anterior pudo quedar guardado: lo que ya está igual no se repite.
              const guardados = plazosDelServidor(await getSettlementConfigurations({ merchantAccountId: primary.merchantId }))
              configs = configs.filter(p => !guardados.some(g => mismoPlazo(g, p)))
            }
            if (configs.length > 0) {
              configs.forEach(p => plazos.enDuda.add(p.cardType))
              await bulkCreateSettlementConfigurations({
                merchantAccountId: primary.merchantId,
                configs,
                effectiveFrom: new Date().toISOString(),
              })
            }
            cargado.current.plazos = {
              cuenta: primary.merchantId,
              datos: state.settlement,
              tarjetas: TARJETAS.map(t => t.cardType),
              enDuda: new Set(),
            }
          }
        }

        // 6. Handle venue-level pricing overrides
        // NOTE: VenuePaymentConfig is NOT created — venues inherit merchant accounts from org.
        // Only VenuePricingStructure is created when a venue has different rates than the org.
        const allOverrides = Object.values(state.venueOverrides)

        for (const override of allOverrides) {
          if (!override.enabled) {
            // Toggle OFF: if venue had an existing override, deactivate it (return to inheritance)
            if (override.existingPricingId) {
              await paymentProviderAPI.deactivateVenuePricingStructure(override.existingPricingId)
              // Clear stale ID so re-saving won't try to update a deactivated record
              dispatch({ type: 'SET_VENUE_EXISTING_PRICING_ID', venueId: override.venueId, existingPricingId: null })
              delete cargado.current.sucursales[override.venueId]
            }
            continue
          }

          // Toggle ON: check if pricing actually differs from org
          if (!override.pricing) continue

          // D18: sin cambios contra lo cargado no se toca (antes se reescribía, o se desactivaba si igualaba a la de la organización).
          const antes = cargado.current.sucursales[override.venueId]
          const clave = `sucursal:${override.venueId}`
          if (!incierto.has(clave) && antes && override.existingPricingId === antes.id && mismaTarifa(override.pricing, antes.pricing)) continue

          // Codex r3 H1: sólo se compara con una tarifa de organización que EXISTE (la cargada o la que se acaba de guardar);
          // la de default del formulario no es respaldo de nadie.
          const orgP = cargado.current.tarifaOrg
          const vP = override.pricing
          // D18 (Codex r1 #3): el IVA también cuenta; 2.5 % «más IVA» no es la misma tarifa que 2.5 % final.
          const isIdentical = mismaTarifa(vP, orgP)
          incierto.add(clave)

          if (isIdentical && override.existingPricingId) {
            // Same as org — deactivate existing override (cleanup)
            await paymentProviderAPI.deactivateVenuePricingStructure(override.existingPricingId)
            // Clear stale ID so re-saving won't try to update a deactivated record
            dispatch({ type: 'SET_VENUE_EXISTING_PRICING_ID', venueId: override.venueId, existingPricingId: null })
            delete cargado.current.sucursales[override.venueId]
          } else if (!isIdentical) {
            if (override.existingPricingId) {
              await paymentProviderAPI.updateVenuePricingStructure(override.existingPricingId, {
                debitRate: vP.debitRate / 100,
                creditRate: vP.creditRate / 100,
                amexRate: vP.amexRate / 100,
                internationalRate: vP.internationalRate / 100,
                includesTax: vP.includesTax ?? null,
                ...(vP.taxRate !== undefined ? { taxRate: vP.taxRate } : {}),
                fixedFeePerTransaction: vP.fixedFeePerTransaction,
                monthlyServiceFee: vP.monthlyServiceFee,
              } as any)
              cargado.current.sucursales[override.venueId] = { pricing: vP, id: override.existingPricingId }
              dispatch({ type: 'SET_VENUE_EXISTING_PRICING_ID', venueId: override.venueId, existingPricingId: override.existingPricingId })
            } else {
              // Create new — capture the returned ID for subsequent saves
              const created = await paymentProviderAPI.createVenuePricingStructure({
                venueId: override.venueId,
                accountType: 'PRIMARY',
                debitRate: vP.debitRate / 100,
                creditRate: vP.creditRate / 100,
                amexRate: vP.amexRate / 100,
                internationalRate: vP.internationalRate / 100,
                includesTax: vP.includesTax ?? null,
                ...(vP.taxRate !== undefined ? { taxRate: vP.taxRate } : {}),
                fixedFeePerTransaction: vP.fixedFeePerTransaction,
                monthlyServiceFee: vP.monthlyServiceFee,
                effectiveFrom: new Date().toISOString(),
              } as any)
              // Store the new ID so a second save uses update instead of create
              dispatch({ type: 'SET_VENUE_EXISTING_PRICING_ID', venueId: override.venueId, existingPricingId: created.id })
              cargado.current.sucursales[override.venueId] = { pricing: vP, id: created.id }
            }
          }
          incierto.delete(clave)
        }
      }

      const conservadas = conservan.length
        ? ` Se dejó la cuenta que ya tenían en ${[...new Set(conservan)].join(', ')}: ninguna de las elegidas funciona con su marca.`
        : ''
      if (sinAsignar.length > 0) {
        toast({
          variant: 'destructive',
          duration: 20_000, // Los 5 s normales no alcanzan para leer qué terminal y por qué.
          title: 'Se guardó, pero faltan terminales',
          description: `${sinAsignar.map(f => f.texto).join('. ')}. Sus cuentas asignadas no cambiaron; corrígelo en «Terminales» y vuelve a guardar.${conservadas}`,
        })
      } else {
        toast({
          title: 'Configuración guardada',
          description: `Configuración de organización guardada. ${Object.values(state.venueOverrides).filter(v => v.enabled).length} sucursal(es) con tarifa personalizada.${conservadas}`,
          ...(conservadas ? { duration: 20_000 } : {}),
        })
      }

      // Invalidate queries
      queryClient.invalidateQueries({ queryKey: ['payment-setup-summary'] })
      queryClient.invalidateQueries({ queryKey: ['venue-payment-config'] })
      queryClient.invalidateQueries({ queryKey: ['merchant-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['settlement-configs'] })
      queryClient.invalidateQueries({ queryKey: ['superadmin-organizations'] })
      queryClient.invalidateQueries({ queryKey: ['org-payment-config'] })
      queryClient.invalidateQueries({ queryKey: ['cost-structures'] })
    } catch (error: unknown) {
      if (isPositionConfirmCancel(error)) return
      console.error('Save error:', error)
      if (isStalePosition(error)) {
        queryClient.invalidateQueries({ queryKey: ['payment-setup-summary'] })
        queryClient.invalidateQueries({ queryKey: ['org-payment-config'] })
        toast({ variant: 'destructive', title: 'Error al guardar', description: serverMessage(error, 'Error desconocido') })
        // Codex p12-r3 #5: el formulario se llenó UNA vez con lo de antes; cerrarlo obliga a reabrirlo con lo que hay ahora,
        // para que la siguiente vez sólo se declare como «vista» una cuenta que la persona sí vio.
        handleClose()
        return
      }
      toast({
        variant: 'destructive',
        title: 'Error al guardar',
        description: [serverMessage(error, 'Error desconocido'), ...sinAsignar.map(f => f.texto)].join('. '),
        ...(sinAsignar.length > 0 ? { duration: 20_000 } : {}),
      })
    } finally {
      setSaving(false)
    }
  }

  const renderStepContent = () => {
    switch (state.currentStep) {
      case 0:
        return (
          <MerchantStep
            state={state}
            dispatch={dispatch}
            allMerchants={allMerchants}
            existingSummary={existingSummary ?? null}
            context={context}
            onCreando={setCreando}
            onMerchantsRefresh={() => queryClient.invalidateQueries({ queryKey: ['merchant-accounts-list-active'] })}
          />
        )
      case 1:
        return (
          <TerminalStep
            state={state}
            dispatch={dispatch}
            terminals={existingSummary?.terminals}
          />
        )
      case 2:
        return (
          <CostStructureStep
            state={state}
            dispatch={dispatch}
            alCargar={(merchantId, data) => {
              // D18 (Codex r2 #2): el costo que el paso lee del servidor también es «lo cargado».
              cargado.current.costo[merchantId] = data
            }}
          />
        )
      case 3:
        return (
          <VenuePricingStep
            state={state}
            dispatch={dispatch}
          />
        )
      case 4:
        return (
          <SettlementStep
            state={state}
            dispatch={dispatch}
            lectura={plazosLeidos ? 'lista' : plazosQuery.isError ? 'error' : 'cargando'}
            onReintentar={() => plazosQuery.refetch()}
          />
        )
      case 5:
        return (
          <VenueOverridesStep
            state={state}
            dispatch={dispatch}
            context={context}
          />
        )
      case 6:
        return (
          <SummaryStep
            state={state}
            context={context}
            plazosLeidos={plazosLeidos}
          />
        )
      default:
        return null
    }
  }

  const lastStepIndex = STEPS.length - 1

  return (
    <FullScreenModal
      open={open}
      onClose={handleClose}
      title={`Configuración de Pagos — ${context.orgName}`}
      contentClassName="bg-muted/30"
    >
      <div className="flex h-full">
        {/* Left Sidebar */}
        <aside className="w-60 shrink-0 border-r border-border/30 bg-card/50 p-4 overflow-y-auto">
          <nav className="space-y-1">
            {STEPS.map((step, index) => {
              const isCurrent = index === state.currentStep
              const configured = isStepConfigured(index)
              const Icon = step.icon
              const summary = getStepSummary(index)

              return (
                <button
                  key={step.key}
                  disabled={saving}
                  onClick={() => dispatch({ type: 'SET_STEP', step: index })}
                  className={cn(
                    'w-full flex items-start gap-3 px-3 py-3 rounded-xl text-left transition-all',
                    isCurrent && 'bg-primary/10 border-l-2 border-primary',
                    !isCurrent && configured && 'text-foreground hover:bg-muted/50',
                    !isCurrent && !configured && 'text-muted-foreground hover:bg-muted/30',
                  )}
                >
                  <div
                    className={cn(
                      'shrink-0 w-8 h-8 rounded-lg flex items-center justify-center',
                      configured && 'bg-green-500/10 text-green-600',
                      !configured && isCurrent && 'bg-primary text-primary-foreground',
                      !configured && !isCurrent && 'bg-muted text-muted-foreground',
                    )}
                  >
                    {configured ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Icon className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p
                      className={cn(
                        'text-sm font-medium truncate',
                        isCurrent && 'text-primary',
                      )}
                    >
                      {step.label}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {summary || step.description}
                    </p>
                  </div>
                </button>
              )
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto px-6 py-8">
              {/* Mientras guarda no se edita: al terminar, el formulario recibe lo que se mandó y borraría ese cambio. */}
              <fieldset disabled={saving} className="min-w-0">
                {lleno ? (
                  renderStepContent()
                ) : resumenQuery.isError || cuentasQuery.isError ? (
                  <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/50 bg-card p-6 text-sm text-muted-foreground">
                    <p>No pudimos leer la configuración de esta organización.</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        resumenQuery.refetch()
                        cuentasQuery.refetch()
                      }}
                    >
                      Reintentar
                    </Button>
                  </div>
                ) : (
                  <div className="flex justify-center py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando la configuración" />
                  </div>
                )}
              </fieldset>
            </div>
          </div>

          {/* Footer Navigation */}
          <div className="sticky bottom-0 border-t border-border/30 bg-card/80 backdrop-blur-sm px-6 py-4">
            <div className="max-w-3xl mx-auto flex items-center justify-between">
              <Button
                variant="outline"
                onClick={handlePrev}
                disabled={saving || state.currentStep === 0}
              >
                <ChevronLeft className="mr-2 h-4 w-4" />
                Anterior
              </Button>

              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  onClick={handleSave}
                  disabled={saving || creando || leyendo || !state.merchants.primary}
                >
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Guardando...
                    </>
                  ) : (
                    <>
                      <Save className="mr-2 h-4 w-4" />
                      Guardar
                    </>
                  )}
                </Button>

                {state.currentStep < lastStepIndex && (
                  <Button onClick={handleNext} disabled={saving || !canProceed()}>
                    Siguiente
                    <ChevronRight className="ml-2 h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      {positionConfirmDialog}
    </FullScreenModal>
  )
}
