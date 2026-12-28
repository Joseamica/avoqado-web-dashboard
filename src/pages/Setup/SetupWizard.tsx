/**
 * SetupWizard — Steps 2-7 of the Square-style onboarding
 *
 * Orchestrates post-signup setup: business info, type, entity,
 * identity, terms, and bank account.
 *
 * Protected by EmailVerifiedRoute — user must be logged in + email verified.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { SetupWizardLayout } from '@/components/layouts/SetupWizardLayout'
import { Icons } from '@/components/icons'
import { setupService } from '@/services/setup.service'
import { leerLigaDelPlan } from '@/lib/ligaDelPlan'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import type { SetupData } from './types'
import { track, startSessionReplay, stopSessionReplay } from '@/lib/posthog'
import { backendStepFor, buildLongSetupStepIds, resumeIndexFromCurrentStep, type SetupStepId } from './stepRegistry'
import ShortSetupWizard from './ShortSetupWizard'

import { BusinessInfoStep } from './steps/BusinessInfoStep'
import { BusinessTypeStep } from './steps/BusinessTypeStep'
import { EntityTypeStep } from './steps/EntityTypeStep'
import { IdentityStep } from './steps/IdentityStep'
import { TermsStep } from './steps/TermsStep'
import { BankAccountStep } from './steps/BankAccountStep'
import { PaymentProvidersStep } from './steps/PaymentProvidersStep'
import { BuyTpvStep } from './steps/BuyTpvStep'
import { PlanStep } from './steps/PlanStep'

// Step 8 (payment providers): SHOWN BY DEFAULT, but reads
// VITE_ENABLE_ONBOARDING_PAYMENT_PROVIDERS so it can be hidden where the backend feature is
// disabled — set the flag to 'false' to hide it. Defaults to shown (any value except the
// literal 'false') to preserve the "every merchant sees the option to connect MP/Stripe"
// intent without forcing an extra env var into existing setups. The step is skippable, so
// showing it while the backend flag is off only affects the connect action (404), not wizard
// completion. Backend gate: ENABLE_ONBOARDING_PAYMENT_PROVIDERS (test-payment-link route,
// OAuth callback wizard-routing).
const PAYMENT_PROVIDERS_ENABLED = import.meta.env.VITE_ENABLE_ONBOARDING_PAYMENT_PROVIDERS !== 'false'

// Step 9 (buy TPV): same strategy — shown by default, hide with
// VITE_ENABLE_ONBOARDING_TPV_PURCHASE='false'. Backend gate: ENABLE_ONBOARDING_TPV_PURCHASE
// (resolveTpvPurchase only surfaces tpvOrderId when the backend flag is on).
// Spec: ../../../avoqado-server/docs/superpowers/specs/2026-05-29-onboarding-tpv-purchase-design.md
const TPV_PURCHASE_ENABLED = import.meta.env.VITE_ENABLE_ONBOARDING_TPV_PURCHASE !== 'false'

// Final step: base subscription plan (MANDATORY, no skip). Unlike the steps above,
// this one is env-gated (NOT hardcoded `true`) because it has no client-side fallback:
// if the backend flag (ENABLE_VENUE_BASE_SUBSCRIPTION) is off, the plan setup-intent
// route returns 404 and the user is stranded with no way to complete the wizard.
// Frontend + backend flags MUST be flipped together.
// Spec: ../../../avoqado-server/docs/superpowers/specs/2026-06-02-venue-base-subscription-design.md
const VENUE_BASE_SUBSCRIPTION_ENABLED = import.meta.env.VITE_ENABLE_VENUE_BASE_SUBSCRIPTION === 'true'

// El ORDEN y el paso del servidor de cada pantalla viven en `stepRegistry`, no aquí: el cálculo
// posicional `currentStep + 2` guardaba el plan en step9 (compra de terminal) cuando un
// interruptor apagaba un paso intermedio. Aquí solo se asocia cada id con su componente.
const STEP_COMPONENTS: Record<string, any> = {
  businessInfo: BusinessInfoStep,
  businessType: BusinessTypeStep,
  entityType: EntityTypeStep,
  identity: IdentityStep,
  terms: TermsStep,
  bankAccount: BankAccountStep,
  paymentProviders: PaymentProvidersStep,
  buyTpv: BuyTpvStep,
  plan: PlanStep,
}

const SETUP_STEP_IDS: SetupStepId[] = buildLongSetupStepIds({
  paymentProviders: PAYMENT_PROVIDERS_ENABLED,
  buyTpv: TPV_PURCHASE_ENABLED,
  plan: VENUE_BASE_SUBSCRIPTION_ENABLED,
})

const SETUP_STEPS: Array<{ id: SetupStepId; component: any }> = SETUP_STEP_IDS.map(id => ({
  id,
  component: STEP_COMPONENTS[id],
}))

const getStepIndexFromHash = (hash: string): number | null => {
  const match = hash.match(/^#step-(\d+)$/)
  if (!match) return null
  const idx = parseInt(match[1], 10) - 1
  if (idx >= 0 && idx < SETUP_STEPS.length) return idx
  return null
}

const getHashFromStepIndex = (idx: number): string => `#step-${idx + 1}`

// Backend stores v2SetupData nested by step keys ({ step2: {...}, step3: {...} }).
// Frontend SetupData uses a flat shape, so flatten before merging into wizard state.
const flattenV2SetupData = (raw: unknown): Partial<SetupData> => {
  if (!raw || typeof raw !== 'object') return {}
  return Object.values(raw as Record<string, unknown>).reduce<Partial<SetupData>>((acc, stepData) => {
    if (stepData && typeof stepData === 'object') {
      return { ...acc, ...(stepData as Partial<SetupData>) }
    }
    return acc
  }, {})
}

export default function SetupWizard() {
  const { t, i18n } = useTranslation('setup')
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { user, logout } = useAuth()
  const { toast } = useToast()
  const orgId = user?.organizationId ?? null

  const [currentStep, setCurrentStep] = useState(0)
  const [data, setData] = useState<SetupData>({})
  const [isSaving, setIsSaving] = useState(false)
  const [isInitialized, setIsInitialized] = useState(false)

  // Ref for latest data to avoid stale closures in async handlers
  const dataRef = useRef(data)
  dataRef.current = data

  // Max step the user is allowed to navigate to. Set from backend progress on mount
  // and bumped as the user advances. Prevents URL hash / browser-back from jumping ahead.
  const maxAllowedStepRef = useRef(0)

  // Fetch onboarding progress using org ID from AuthContext (avoids extra auth endpoint)
  const { data: progressData, isLoading } = useQuery({
    // Planes libres D2: la liga va en la llave (Codex D2 plan r1 #7) y la reclama esta alta (r2 #5).
    queryKey: ['onboarding-progress', orgId, orgId ? leerLigaDelPlan(orgId) : null],
    queryFn: async () => {
      const response = await setupService.getProgress(orgId!, leerLigaDelPlan(orgId))
      return response.data
    },
    enabled: !!orgId,
    retry: false,
  })
  const shortOnboarding =
    (progressData as { featureFlags?: { shortOnboarding?: boolean } } | undefined)?.featureFlags?.shortOnboarding === true

  // Initialize wizard step + form data from backend progress + URL hash. Runs once
  // when the progress query settles. Backend is the source of truth for max progress;
  // URL hash decides which allowed step the user lands on (useful for refresh / direct links).
  useEffect(() => {
    if (isInitialized) return
    if (isLoading) return
    // The short wizard numbers its own screens: the long one's «#step-N» would contradict «Paso N de 4».
    if (shortOnboarding) {
      if (getStepIndexFromHash(window.location.hash) !== null)
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      return
    }

    const progress = progressData?.progress

    // Reanudación por el MAPA de pasos, no por aritmética de posiciones: se cuentan las
    // pantallas cuyo paso de backend ya quedó atrás (`resumeIndexFromCurrentStep`).
    const backendMaxStep = resumeIndexFromCurrentStep(SETUP_STEP_IDS, progress?.currentStep)

    // Restore form data — backend stores it nested by step key, so flatten first.
    if (progress?.v2SetupData) {
      const restored = flattenV2SetupData(progress.v2SetupData)
      if (Object.keys(restored).length > 0) {
        setData(prev => ({ ...prev, ...restored }))
        dataRef.current = { ...dataRef.current, ...restored }
      }
    }

    // Hydrate paymentProviders from the backend even if `v2SetupData` didn't surface it
    // under a step key (covers the "user came back days later" case where they connected
    // a merchant out-of-band and just want to see the green checkmark).
    // NOTE: these are top-level fields on `progress` (the controller computes them
    // separately from v2SetupData), so read from `progress.X`, NOT `progressData.X`.
    const persistedProviders = progress?.paymentProviders ?? null
    if (persistedProviders) {
      setData(prev => ({ ...prev, paymentProviders: persistedProviders }))
      dataRef.current = { ...dataRef.current, paymentProviders: persistedProviders }
    }

    // Hydrate provisional venueId from ensureVenueForOnboarding. This is what
    // makes Steps 8 (payment providers) and 9 (buy TPV) functional during the
    // wizard — without it those steps would have no real venueId to call
    // backend APIs against.
    const persistedVenueId = progress?.venueId ?? null
    if (persistedVenueId) {
      setData(prev => ({ ...prev, venueId: persistedVenueId }) as any)
      dataRef.current = { ...dataRef.current, venueId: persistedVenueId } as any
    }

    // Hydrate tpvPurchase (Step 9) the same way as paymentProviders. The
    // backend's resolveTpvPurchaseForOnboarding returns this when the env
    // flag is on; otherwise the field is undefined and Step 9 renders View A.
    const persistedTpvPurchase = progress?.tpvPurchase ?? null
    if (persistedTpvPurchase) {
      setData(prev => ({ ...prev, tpvPurchase: persistedTpvPurchase }))
      dataRef.current = { ...dataRef.current, tpvPurchase: persistedTpvPurchase }
    }

    // Resolve target step: prefer URL hash if it points to a step the user can already access.
    let targetStep = backendMaxStep
    const hashStep = getStepIndexFromHash(window.location.hash)
    if (hashStep !== null && hashStep <= backendMaxStep) {
      targetStep = hashStep
    }

    maxAllowedStepRef.current = backendMaxStep
    setCurrentStep(targetStep)

    // Anchor the initial history entry to the resolved step (no extra entries pushed yet).
    const targetHash = getHashFromStepIndex(targetStep)
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash)
    }

    // OAuth round-trip hydration. The MP callback sends users back to
    // /setup?mp_status=success&merchantId=X#step-7, and Stripe Connect uses the
    // same pattern with stripe_status. We jump straight to step 8 and seed the
    // merchant ID into the wizard state so the right tile renders green.
    const url = new URL(window.location.href)
    const mpStatus = url.searchParams.get('mp_status')
    const mpMerchantId = url.searchParams.get('merchantId')
    const stripeStatus = url.searchParams.get('stripe_status')

    if (PAYMENT_PROVIDERS_ENABLED && (mpStatus === 'success' || stripeStatus === 'success')) {
      // PaymentProviders is at index `length-2` when TPV step is enabled,
      // `length-1` otherwise. Compute by id so this stays correct if the
      // step order changes.
      const ppIndex = SETUP_STEPS.findIndex(s => s.id === 'paymentProviders')
      if (ppIndex >= 0) {
        maxAllowedStepRef.current = Math.max(maxAllowedStepRef.current, ppIndex)
        setCurrentStep(ppIndex)
        setData(prev => {
          const next = {
            ...prev,
            paymentProviders: {
              ...(prev.paymentProviders ?? {}),
              ...(mpStatus === 'success' && mpMerchantId ? { mpMerchantId } : {}),
              ...(stripeStatus === 'success' && mpMerchantId ? { stripeMerchantId: mpMerchantId } : {}),
            },
          }
          dataRef.current = next
          return next
        })
        // Clean the URL so a refresh doesn't loop.
        url.search = ''
        window.history.replaceState(null, '', `${url.pathname}#step-${ppIndex + 1}`)
      }
    }

    // TPV purchase round-trip from Stripe Checkout. The backend's
    // buildStripeCheckoutUrls sends success/cancel back to
    // /setup?tpv_status=...&orderId=...#step-8 when `from=setup`.
    const tpvStatus = url.searchParams.get('tpv_status')
    const tpvOrderIdParam = url.searchParams.get('orderId')

    if (TPV_PURCHASE_ENABLED && (tpvStatus === 'success' || tpvStatus === 'cancel')) {
      const buyTpvIndex = SETUP_STEPS.findIndex(s => s.id === 'buyTpv')
      if (buyTpvIndex >= 0) {
        maxAllowedStepRef.current = Math.max(maxAllowedStepRef.current, buyTpvIndex)
        setCurrentStep(buyTpvIndex)
        setData(prev => {
          const next = {
            ...prev,
            tpvPurchase: {
              ...(prev.tpvPurchase ?? {}),
              ...(tpvStatus === 'success' && tpvOrderIdParam ? { tpvOrderId: tpvOrderIdParam } : {}),
              skipped: false,
            },
          }
          dataRef.current = next
          return next
        })
        url.search = ''
        window.history.replaceState(null, '', `${url.pathname}#step-${buyTpvIndex + 1}`)
      }
    }

    setIsInitialized(true)
  }, [progressData, isLoading, isInitialized, shortOnboarding])

  // Sync state with browser back/forward navigation. Pop events occur when the user
  // walks history entries pushed by handleNext (or types a hash manually).
  useEffect(() => {
    if (!isInitialized) return

    const handlePopState = () => {
      const hashStep = getStepIndexFromHash(window.location.hash)
      if (hashStep === null) return

      if (hashStep <= maxAllowedStepRef.current) {
        setCurrentStep(hashStep)
      } else {
        // Block jumping forward past the user's actual progress.
        window.history.replaceState(null, '', getHashFromStepIndex(currentStep))
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [isInitialized, currentStep])

  // PostHog session replay is scoped to onboarding only (global auto-start is disabled
  // in initPostHog). Record while the user is in the wizard, stop when they leave — so
  // we see where people drop off in /setup without recording the whole dashboard.
  useEffect(() => {
    startSessionReplay()
    return () => stopSessionReplay()
  }, [])

  // PostHog onboarding funnel: which step each user reaches (drop-off analysis).
  useEffect(() => {
    if (!isInitialized) return
    const step = SETUP_STEPS[currentStep]
    if (!step) return
    track('setup_step_viewed', {
      step_id: step.id,
      step_index: currentStep + 1,
      step_total: SETUP_STEPS.length,
    })
  }, [currentStep, isInitialized])

  const handleNext = useCallback(
    async (stepData: Partial<SetupData>) => {
      // Merge step data into state
      const merged = { ...dataRef.current, ...stepData }
      setData(merged)
      dataRef.current = merged

      // Save to backend
      if (orgId) {
        setIsSaving(true)
        try {
          // El paso del servidor sale del MAPA (§4.1), nunca de la posición en pantalla.
          const backendStep = backendStepFor(SETUP_STEPS[currentStep].id)

          if (SETUP_STEPS[currentStep].id === 'terms') {
            // Terms step uses a separate endpoint
            await setupService.acceptTerms(orgId, {
              termsAccepted: true,
              privacyAccepted: true,
              termsVersion: new Date().toISOString().split('T')[0],
            })
          } else {
            await setupService.saveStep(orgId, backendStep, stepData)
          }
        } catch (error) {
          console.error('[SetupWizard] Failed to save step:', error)
          // Continue anyway — data is in local state, backend will retry on next step
        } finally {
          setIsSaving(false)
        }
      }

      track('setup_step_completed', { step_id: SETUP_STEPS[currentStep].id, step_index: currentStep + 1 })

      // Advance to next step or complete
      if (currentStep < SETUP_STEPS.length - 1) {
        const newStep = currentStep + 1
        setCurrentStep(newStep)
        if (newStep > maxAllowedStepRef.current) {
          maxAllowedStepRef.current = newStep
        }
        // Push a new history entry so browser back returns to the previous wizard step.
        // The wizardStep marker lets handleBack distinguish wizard-pushed entries from
        // the initial anchor (which used replaceState and has null state).
        window.history.pushState({ wizardStep: newStep }, '', getHashFromStepIndex(newStep))

        // Steps 8 (paymentProviders) and 9 (buyTpv) need a real venueId. The
        // backend lazily creates a provisional venue on GET progress once
        // businessName exists — but the progress query only ran on mount (when
        // businessName was empty). Refetching now triggers venue creation and
        // surfaces `progress.venueId`, which we derive fresh at render time.
        const newStepId = SETUP_STEPS[newStep]?.id
        if (newStepId === 'paymentProviders' || newStepId === 'buyTpv' || newStepId === 'plan') {
          void queryClient.invalidateQueries({ queryKey: ['onboarding-progress', orgId] })
        }
      } else {
        // Final step completed — finalize setup. Devuelve si terminó: el paso de plan lo necesita para no quedarse con
        // una tarjeta ya confirmada si la finalización falla (Codex R13).
        return handleComplete(merged)
      }
    },
    [orgId, currentStep],
  )

  const handleBack = useCallback(() => {
    if (currentStep <= 0) return

    // If the current entry was pushed by handleNext, walk history backwards so popstate
    // keeps URL/state aligned. If we're on the initial anchor entry (state === null),
    // there's no prior wizard entry to pop to — update state and replace URL in place
    // instead, otherwise history.back() would exit the wizard.
    if ((window.history.state as { wizardStep?: number } | null)?.wizardStep != null) {
      window.history.back()
    } else {
      const newStep = currentStep - 1
      setCurrentStep(newStep)
      window.history.replaceState(null, '', getHashFromStepIndex(newStep))
    }
  }, [currentStep])

  const handleFinishLater = useCallback(async () => {
    // The plan step is the mandatory activation gate. If it's in the flow but not yet
    // completed, the account won't activate — warn before pausing.
    if (VENUE_BASE_SUBSCRIPTION_ENABLED && !data.plan?.paymentMethodId) {
      const proceed = window.confirm(
        t('plan.finishLaterWarning', {
          defaultValue: 'Tu cuenta no se activará hasta que completes tu plan. ¿Pausar de todos modos?',
        }),
      )
      if (!proceed) return
    }
    toast({
      title: t('wizard.progressSaved'),
      description: t('wizard.progressSavedDesc'),
    })
    track('setup_finish_later', { step_id: SETUP_STEPS[currentStep].id, step_index: currentStep + 1 })

    // Logout and go to login — user can resume setup on next login
    await logout('/login')
  }, [data.plan, logout, toast, t])

  const handleComplete = async (_finalData: SetupData): Promise<boolean> => {
    if (!orgId) return false
    setIsSaving(true)
    try {
      await setupService.completeSetup(orgId, i18n.language?.startsWith('en') ? 'en' : 'es')

      track('setup_completed', { steps_total: SETUP_STEPS.length, signup_org_id: orgId })

      // Refetch auth status to get the new venue
      await queryClient.refetchQueries({ queryKey: ['status'], type: 'active' })

      // Navigate to the dashboard — AuthContext will handle finding the venue
      navigate('/', { replace: true })
      return true
    } catch (error) {
      console.error('[SetupWizard] Failed to complete setup:', error)
      setIsSaving(false)
      return false
    }
  }

  // 🔴 El asistente CORTO se monta si el SERVIDOR lo dice. La bandera viaja en `GET progress`
  // (`featureFlags.shortOnboarding`) y no en una variable de build: encenderla en Render no puede
  // depender de volver a desplegar el dashboard. Ausente ⇒ asistente largo, que es el de siempre.
  if (shortOnboarding && orgId) {
    return <ShortSetupWizard organizationId={orgId} />
  }

  if (isLoading || !isInitialized) {
    return (
      <SetupWizardLayout hideFinishLater>
        <div className="flex items-center justify-center py-20">
          <Icons.spinner className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </SetupWizardLayout>
    )
  }

  const StepComponent = SETUP_STEPS[currentStep].component as any
  const stepId = SETUP_STEPS[currentStep].id
  const isFirstStep = currentStep === 0

  // Provisional venueId for Steps 8/9. Prefer the FRESH query result over the
  // once-hydrated `data` state — after the refetch triggered in handleNext, the
  // backend has created the venue and `progress.venueId` is populated, but the
  // init effect (which copies into `data`) only ran on mount. Reading fresh
  // here means the step gets the venueId as soon as the refetch lands.
  const provisionalVenueId = (progressData as any)?.progress?.venueId ?? (data as any).venueId ?? undefined

  return (
    // The plan step is a 4-tier pricing comparison, not a form — it needs the full column
    // width so the cards sit side by side instead of being squeezed into the 640px form column.
    <SetupWizardLayout onBack={isFirstStep ? undefined : handleBack} onFinishLater={handleFinishLater} wide={stepId === 'plan'}>
      {isSaving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/50">
          <Icons.spinner className="h-8 w-8 animate-spin text-foreground" />
        </div>
      )}
      <div className="relative">
        {/* Step indicator */}
        <p className="mb-6 text-xs text-muted-foreground">
          {t('wizard.step', { current: currentStep + 2, total: SETUP_STEPS.length + 1 })}
        </p>

        <StepComponent
          data={data}
          onNext={handleNext}
          onBack={isFirstStep ? undefined : handleBack}
          {...(stepId === 'paymentProviders'
            ? {
                venueId: provisionalVenueId,
                organizationId: orgId,
                mpMerchantId: data.paymentProviders?.mpMerchantId,
                stripeMerchantId: data.paymentProviders?.stripeMerchantId,
              }
            : {})}
          {...(stepId === 'buyTpv'
            ? {
                venueId: provisionalVenueId,
                tpvOrderId: data.tpvPurchase?.tpvOrderId,
              }
            : {})}
          {...(stepId === 'plan'
            ? {
                venueId: provisionalVenueId,
                organizationId: orgId,
              }
            : {})}
        />
      </div>
    </SetupWizardLayout>
  )
}
