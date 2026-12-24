export interface SetupData {
  hybridOfferSlug?: string
  /** La liga de un plan oculto que se guardó al crear la cuenta (`v2SetupData.hybrid`, como `hybridOfferSlug`). */
  ligaDelPlan?: string
  // Step 2: Business Info
  businessName?: string
  /**
   * Business contact email. Pre-populated from the signup `Staff.email` but
   * editable so the operator can route notifications to a shared mailbox
   * (e.g. `gerencia@negocio.com`) instead of their personal one. Persisted
   * to `Venue.email` on completion.
   */
  email?: string
  address?: string
  city?: string
  state?: string
  country?: string
  zipCode?: string
  latitude?: number
  longitude?: number
  noPhysicalAddress?: boolean
  // Step 3: Business Type
  businessType?: string
  businessCategory?: string
  // Step 4: Entity Type
  entityType?: string
  entitySubType?: string
  commercialName?: string
  phone?: string
  // Step 5: Identity
  legalFirstName?: string
  legalLastName?: string
  personalPhone?: string
  birthdate?: string
  rfc?: string
  curp?: string
  legalAddress?: string
  legalCity?: string
  legalState?: string
  legalCountry?: string
  legalZipCode?: string
  // Step 6: Terms
  termsAccepted?: boolean
  privacyAccepted?: boolean
  // Step 7: Bank Account
  clabe?: string
  bankName?: string
  accountHolder?: string
  accountType?: string
  // Step 8: Payment Providers (optional)
  paymentProviders?: {
    mpMerchantId?: string | null
    stripeMerchantId?: string | null
    skipped?: boolean
  }
  // Step: Plan (base subscription)
  plan?: {
    hybridPurchaseId?: string
    /**
     * Selected tier. FREE completes without a card; PRO/PREMIUM require a
     * paymentMethodId. ENTERPRISE is contact-sales only and never persisted.
     * Absent on payloads saved before the 4-tier step — backend defaults to PRO.
     */
    tier?: 'FREE' | 'PRO' | 'PREMIUM'
    paymentMethodId?: string
    interval?: 'monthly' | 'annual'
    payNow?: boolean
    acceptedAt?: string
    /** Plan Básico: la prueba de Pro que termina sola sin cobrar (sólo PRO mensual, sin pagar hoy). */
    basicPlan?: boolean
    /** Planes editables (B2): la prueba se empezó SIN tarjeta (el respaldo del paso 10 lo dice, como el plan del SERVIDOR). */
    sinTarjeta?: boolean
  }
  // Step 9: TPV Purchase (optional)
  // Spec: ../../../avoqado-server/docs/superpowers/specs/2026-05-29-onboarding-tpv-purchase-design.md
  tpvPurchase?: {
    tpvOrderId?: string | null
    skipped?: boolean
    lastUpdatedAt?: string
  }
}

export interface StepProps {
  data: SetupData
  /** El último paso recibe `false` si la finalización falló (el asistente largo); los demás lo ignoran. */
  onNext: (stepData: Partial<SetupData>) => void | Promise<boolean | void>
  onBack?: () => void
}
