import { useState, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { CheckCircle2, Upload, FileText, Sparkles, ArrowRight, ArrowLeft, Building2, User, AlertCircle } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { Progress } from '@/components/ui/progress'
import { PlanPicker } from '@/components/billing/PlanPicker'
import { getTierDef, salesWhatsAppLink, type TierId } from '@/config/plan-catalog'
import { useNombresDelPlan, usePlanOffer } from '@/hooks/usePlanOffer'
import api from '@/api'
import { createPlanCheckoutSession, getVenuePlan } from '@/services/features.service'
import { opcionesDelCheckout, pedidoDelPlan, preciosDeLaCotizacion } from '@/components/conversion/planDeLaConversion'
import { storage } from '@/firebase'
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage'
import { Venue } from '@/types'

interface ConversionWizardProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  venueId: string
  venueSlug: string
  venueName: string
  venue?: Venue | null
}

type EntityType = 'PERSONA_FISICA' | 'PERSONA_MORAL'

// Document types for upload
type DocumentType = 'ID' | 'CSF' | 'DOMICILIO' | 'CARATULA' | 'ACTA' | 'PODER'

// Plan billing interval selected in the plan-selection step
type PlanInterval = 'monthly' | 'annual'

/** B2: la oferta de la versión cambió, el comprobante ya no sirve o falta: se relee el plan y se regresa al paso de planes (como «Tu plan» y el alta). */
const OFERTA_CAMBIADA = ['OFFER_CHANGED', 'QUOTE_EXPIRED', 'QUOTE_INVALID', 'PLAN_NOT_ON_SALE', 'QUOTE_REQUIRED']

/** Documentos ya subidos de un negocio, mientras no se active la cuenta (hz:5fad4f26:D10). */
const llaveDelBorrador = (venueId: string) => `avq:conversion-docs:${venueId}`
function leerBorrador(venueId: string): Partial<Record<string, string | null>> {
  try {
    return JSON.parse(sessionStorage.getItem(llaveDelBorrador(venueId)) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
/**
 * Gana la subida que EMPEZÓ al último, aunque termine primero (Codex r4 #2): si el dueño cierra a media subida, vuelve y sube
 * la INE corregida, la vieja que termina después no la pisa. Vive fuera del componente porque la subida vieja puede venir de
 * un asistente ya cerrado; una recarga corta las subidas en vuelo, así que no hace falta guardarlo en la pestaña.
 */
const ultimaSubida = new Map<string, number>()
let turnoDeSubida = 0
/** Lo guarda en el borrador de ESE negocio (el de la subida), aunque la pantalla ya muestre otro (Codex r3 #5). */
function guardarEnBorrador(venueId: string, campo: string, url: string) {
  try {
    sessionStorage.setItem(llaveDelBorrador(venueId), JSON.stringify({ ...leerBorrador(venueId), [campo]: url }))
  } catch {
    // Sin almacenamiento de la pestaña (modo privado lleno): el documento sigue en pantalla, sólo no sobrevive a recargar.
  }
}

export function ConversionWizard({ open, onOpenChange, venueId, venueSlug, venueName, venue: _venue }: ConversionWizardProps) {
  const { t } = useTranslation()
  const { t: tOnboarding } = useTranslation('onboarding')
  const { t: tBilling } = useTranslation('billing')
  const { toast } = useToast()
  const queryClient = useQueryClient()

  // Fetch full venue data when dialog opens (auth context venue doesn't include document URLs)
  const { data: fullVenue } = useQuery({
    queryKey: ['venue', 'full', venueId],
    queryFn: async () => {
      const response = await api.get(`/api/v1/dashboard/venues/${venueId}`)
      return response.data.data || response.data
    },
    enabled: open && !!venueId,
    staleTime: 30_000,
  })

  // Planes editables (B2, Task 12, b2-r1 #9): con una versión del editor, «Tu plan» del negocio demo trae su cotización. La
  // conversión pinta ESOS precios, apaga lo que no está a la venta y firma el plan elegido. Sin ella, el asistente de hoy.
  const planDelNegocio = useQuery({
    queryKey: ['venuePlan', venueId],
    queryFn: () => getVenuePlan(venueId),
    enabled: open && !!venueId,
  })
  const cotizacion = planDelNegocio.data?.cotizacion
  // Minor 5: sin la lectura del plan (primera carga) no se sabe si hay versión del editor: no se enseña el catálogo. Con error
  // se queda el asistente de hoy (paridad con B1, que nunca leyó el plan).
  const leyendoElPlan = planDelNegocio.isLoading
  const precios = useMemo(() => preciosDeLaCotizacion(cotizacion), [cotizacion])
  // B4: con la cotización, el nombre sale de ELLA; sin ella, de la oferta vigente (el hook), con su misma regla de `cargando`/`sinDato`.
  const ofertaVigente = usePlanOffer()
  const nombreDelPlan = useNombresDelPlan(cotizacion)

  // Entity type state
  const [entityType, setEntityType] = useState<EntityType | null>(null)

  // Current step
  const [currentStep, setCurrentStep] = useState(1)

  // Document files and URLs. hz:5fad4f26:D10 (Codex r3 #5): las URL arrancan del borrador de este negocio en el primer render, sin
  // efecto que lo lea (o lo borre) al montar: con el doble montaje de StrictMode un efecto así lo borraba antes de leerlo.
  const [borradorInicial] = useState(() => leerBorrador(venueId))
  const [idDocumentFile, setIdDocumentFile] = useState<File | null>(null)
  const [idDocumentUrl, setIdDocumentUrl] = useState<string | null>(borradorInicial.idDocumentUrl ?? null)
  const [uploadingIdDoc, setUploadingIdDoc] = useState(false)

  const [rfcDocumentFile, setRfcDocumentFile] = useState<File | null>(null)
  const [rfcDocumentUrl, setRfcDocumentUrl] = useState<string | null>(borradorInicial.rfcDocumentUrl ?? null)
  const [uploadingRfcDoc, setUploadingRfcDoc] = useState(false)

  const [comprobanteDomicilioFile, setComprobanteDomicilioFile] = useState<File | null>(null)
  const [comprobanteDomicilioUrl, setComprobanteDomicilioUrl] = useState<string | null>(borradorInicial.comprobanteDomicilioUrl ?? null)
  const [uploadingComprobante, setUploadingComprobante] = useState(false)

  const [caratulaBancariaFile, setCaratulaBancariaFile] = useState<File | null>(null)
  const [caratulaBancariaUrl, setCaratulaBancariaUrl] = useState<string | null>(borradorInicial.caratulaBancariaUrl ?? null)
  const [uploadingCaratula, setUploadingCaratula] = useState(false)

  // PERSONA_MORAL only documents
  const [actaDocumentFile, setActaDocumentFile] = useState<File | null>(null)
  const [actaDocumentUrl, setActaDocumentUrl] = useState<string | null>(borradorInicial.actaDocumentUrl ?? null)
  const [uploadingActaDoc, setUploadingActaDoc] = useState(false)

  const [poderLegalFile, setPoderLegalFile] = useState<File | null>(null)
  const [poderLegalUrl, setPoderLegalUrl] = useState<string | null>(borradorInicial.poderLegalUrl ?? null)
  const [uploadingPoderLegal, setUploadingPoderLegal] = useState(false)

  // Plan selection (replaces à-la-carte features) — a demo→real venue starts on FREE.
  const [selectedTier, setSelectedTier] = useState<TierId>('FREE')
  const [selectedInterval, setSelectedInterval] = useState<PlanInterval>('monthly')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Dynamic total steps based on entity type
  // PERSONA_FISICA: 1-EntityType, 2-Docs1(INE+CSF), 3-Docs2(Domicilio+Caratula), 4-Plan, 5-Summary = 5 steps
  // PERSONA_MORAL: 1-EntityType, 2-Docs1(INE+CSF), 3-Docs2(Domicilio+Caratula), 4-Docs3(Acta+Poder), 5-Plan, 6-Summary = 6 steps
  const totalSteps = entityType === 'PERSONA_MORAL' ? 6 : 5
  const progress = (currentStep / totalSteps) * 100

  // Los documentos subidos son de ESTE negocio: si cambia, se toman los suyos (el asistente sigue montado en el layout).
  // hz:5fad4f26:D10 (Codex r2 #5): se guardan en la pestaña por negocio al terminar cada subida, así sobreviven a recargar la página
  // tras un rechazo del SERVIDOR (la ficha del negocio no los guardó). Sólo en la pestaña: al cerrarla o al activar la cuenta se borran.
  const borradorDe = useRef(venueId)
  useEffect(() => {
    if (borradorDe.current === venueId) return // el primer render ya lo leyó (y StrictMode repite este efecto con el mismo negocio)
    borradorDe.current = venueId
    const b = leerBorrador(venueId)
    setIdDocumentUrl(b.idDocumentUrl ?? null)
    setRfcDocumentUrl(b.rfcDocumentUrl ?? null)
    setComprobanteDomicilioUrl(b.comprobanteDomicilioUrl ?? null)
    setCaratulaBancariaUrl(b.caratulaBancariaUrl ?? null)
    setActaDocumentUrl(b.actaDocumentUrl ?? null)
    setPoderLegalUrl(b.poderLegalUrl ?? null)
  }, [venueId])

  // Initialize states when dialog opens - reset basic states (not step)
  // This runs only once when dialog opens
  useEffect(() => {
    if (open) {
      // Reset file states (these are for new uploads only)
      setIdDocumentFile(null)
      setRfcDocumentFile(null)
      setComprobanteDomicilioFile(null)
      setCaratulaBancariaFile(null)
      setActaDocumentFile(null)
      setPoderLegalFile(null)

      // Reset uploading states
      setUploadingIdDoc(false)
      setUploadingRfcDoc(false)
      setUploadingComprobante(false)
      setUploadingCaratula(false)
      setUploadingActaDoc(false)
      setUploadingPoderLegal(false)

      // Reset plan selection — a converting demo venue always starts on FREE
      setSelectedTier('FREE')
      setSelectedInterval('monthly')
      setIsSubmitting(false)
    }
  }, [open]) // Only depend on open

  // Pre-fill data from venue when fullVenue loads AND calculate starting step
  // This runs when fullVenue becomes available (separate from dialog open reset)
  useEffect(() => {
    if (open && fullVenue) {
      // Pre-fill entity type from venue if exists
      if (fullVenue.entityType) {
        setEntityType(fullVenue.entityType as EntityType)
      }

      // Pre-fill document URLs from fullVenue (which has all fields from API).
      // hz:5fad4f26:D10 (Codex r1 #8): lo que ya se subió en esta sesión gana. Si el SERVIDOR negó la activación (p. ej. un grupo de
      // extras se quedaría sin vender), la ficha del negocio no guardó nada: al volver de corregir el menú no se piden otra vez.
      setIdDocumentUrl(prev => prev || fullVenue.idDocumentUrl || null)
      setRfcDocumentUrl(prev => prev || fullVenue.rfcDocumentUrl || null)
      setComprobanteDomicilioUrl(prev => prev || fullVenue.comprobanteDomicilioUrl || null)
      setCaratulaBancariaUrl(prev => prev || fullVenue.caratulaBancariaUrl || null)
      setActaDocumentUrl(prev => prev || fullVenue.actaDocumentUrl || null)
      setPoderLegalUrl(prev => prev || fullVenue.poderLegalUrl || null)

      // Calculate starting step based on what's already filled
      // Skip entity type step if already set during onboarding
      let startingStep = 1

      // If entity type is set, skip step 1 and go directly to documents
      if (fullVenue.entityType) {
        startingStep = 2 // Documents step 1 (INE + CSF)
      }

      setCurrentStep(startingStep)
    } else if (open && !fullVenue) {
      // While loading, start at step 1
      setCurrentStep(1)
    }
  }, [open, fullVenue]) // Only run when fullVenue becomes available

  // Helper function to upload file to Firebase Storage
  const uploadFile = async (file: File, documentType: DocumentType): Promise<string | null> => {
    try {
      // Step 1: Send to backend for validation
      const formDataUpload = new FormData()
      formDataUpload.append('file', file)

      const response = await api.post(
        `/api/v1/dashboard/venues/${venueId}/upload-document?type=${documentType.toLowerCase()}`,
        formDataUpload,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        },
      )

      if (!response.data.success) {
        throw new Error('Backend validation failed')
      }

      const { buffer, filename, mimeType } = response.data.data

      // Step 2: Convert base64 to Blob
      const base64Response = await fetch(`data:${mimeType};base64,${buffer}`)
      const blob = await base64Response.blob()

      // Step 3: Upload to Firebase Storage with renamed file
      const timestamp = Date.now()
      const fileExtension = filename.split('.').pop() || mimeType.split('/')[1]
      const renamedFilename = `${documentType}.${fileExtension}`
      const storagePath = `venues/${venueSlug}/documents/${timestamp}_${renamedFilename}`
      const storageRef = ref(storage, storagePath)

      const uploadTask = uploadBytesResumable(storageRef, blob, {
        contentType: mimeType,
      })

      // Wait for upload to complete
      await new Promise((resolve, reject) => {
        uploadTask.on(
          'state_changed',
          null,
          error => reject(error),
          () => resolve(undefined),
        )
      })

      // Step 4: Get public URL
      const downloadURL = await getDownloadURL(storageRef)

      return downloadURL
    } catch (error: any) {
      console.error('Error uploading file to Firebase:', error)
      toast({
        title: t('conversionWizard.error.title'),
        description: error?.response?.data?.message || t('conversionWizard.error.uploadFailed'),
        variant: 'destructive',
      })
      return null
    }
  }

  // Calculate step numbers based on entity type (without Business Info step)
  // PERSONA_FISICA: 1-EntityType, 2-Docs1, 3-Docs2, 4-Plan, 5-Summary
  // PERSONA_MORAL: 1-EntityType, 2-Docs1, 3-Docs2, 4-Docs3, 5-Plan, 6-Summary
  const getStepForPlan = () => (entityType === 'PERSONA_MORAL' ? 5 : 4)
  const getStepForSummary = () => (entityType === 'PERSONA_MORAL' ? 6 : 5)

  // Check if all required documents are uploaded
  const areBaseDocumentsComplete = useMemo(() => {
    return !!idDocumentUrl && !!rfcDocumentUrl && !!comprobanteDomicilioUrl && !!caratulaBancariaUrl
  }, [idDocumentUrl, rfcDocumentUrl, comprobanteDomicilioUrl, caratulaBancariaUrl])

  const areMoralDocumentsComplete = useMemo(() => {
    if (entityType !== 'PERSONA_MORAL') return true
    return !!actaDocumentUrl // Poder legal is optional
  }, [entityType, actaDocumentUrl])

  const areAllDocumentsComplete = areBaseDocumentsComplete && areMoralDocumentsComplete

  // Resolve the selected plan tier definition (icon, price, name key) once.
  const selectedPlan = useMemo(() => getTierDef(selectedTier), [selectedTier])
  const isPaidTier = selectedTier === 'PRO' || selectedTier === 'PREMIUM'
  // B2: el neto (sin IVA) de la opción elegida en la versión del editor, en pesos con centavos; `null` = el del catálogo, como hoy.
  const netoCotizado = useMemo(() => {
    if (!cotizacion || !isPaidTier) return null
    const plan = cotizacion.planes?.[selectedTier as 'PRO' | 'PREMIUM']
    const opcion = plan?.vendible ? plan[selectedInterval] : null
    return opcion ? (opcion.netCents / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null
  }, [cotizacion, isPaidTier, selectedTier, selectedInterval])
  // B2 (revisión #6): con la cotización, un plan elegido que ya no tiene opción no enseña precio (ni el del catálogo).
  const elegidoFueraDeVenta = isPaidTier && !!cotizacion && netoCotizado === null
  // D5: sin cotización, sólo un 200 de la oferta vigente puede decir que el plan elegido hoy no se vende (como lo marca el selector).
  const elegidoFueraDeVentaEnOferta =
    isPaidTier && !cotizacion && ofertaVigente.estado === 'servidor' && !ofertaVigente[selectedTier as 'PRO' | 'PREMIUM'].onSale
  // Sin cotización: el neto de la oferta vigente en pesos; sin ella (cargando o sin dato), ningún monto, nunca el del catálogo.
  const netoVigente = useMemo(() => {
    if (cotizacion || !isPaidTier || ofertaVigente.estado !== 'servidor' || elegidoFueraDeVentaEnOferta) return null
    const cents = ofertaVigente[selectedTier as 'PRO' | 'PREMIUM'][selectedInterval === 'annual' ? 'annual' : 'monthly'].netCents
    return (cents / 100).toLocaleString('es-MX', cents % 100 === 0 ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }, [cotizacion, isPaidTier, ofertaVigente, selectedTier, selectedInterval, elegidoFueraDeVentaEnOferta])
  const nombreElegido = nombreDelPlan(selectedTier)

  const handleNext = async () => {
    let isValid = false

    if (currentStep === 1) {
      // Entity type selection
      isValid = !!entityType
      if (!isValid) {
        toast({
          title: t('conversionWizard.error.title'),
          description: t('conversionWizard.entityType.required'),
          variant: 'destructive',
        })
      }
    } else if (currentStep === 2) {
      // Documents step 1: INE + CSF
      isValid = !!idDocumentUrl && !!rfcDocumentUrl
      if (!isValid) {
        toast({
          title: t('conversionWizard.error.title'),
          description: t('conversionWizard.documents.step1Required'),
          variant: 'destructive',
        })
      }
    } else if (currentStep === 3) {
      // Documents step 2: Comprobante domicilio + Carátula bancaria
      isValid = !!comprobanteDomicilioUrl && !!caratulaBancariaUrl
      if (!isValid) {
        toast({
          title: t('conversionWizard.error.title'),
          description: t('conversionWizard.documents.step2Required'),
          variant: 'destructive',
        })
      }
    } else if (currentStep === 4 && entityType === 'PERSONA_MORAL') {
      // Documents step 3 (PERSONA_MORAL only): Acta + Poder Legal
      isValid = !!actaDocumentUrl
      if (!isValid) {
        toast({
          title: t('conversionWizard.error.title'),
          description: t('conversionWizard.documents.actaRequired'),
          variant: 'destructive',
        })
      }
    } else if (currentStep === getStepForPlan()) {
      // Plan selection — a tier is always selected (defaults to FREE).
      isValid = true
    } else {
      isValid = true
    }

    if (isValid && currentStep < totalSteps) {
      setCurrentStep(currentStep + 1)
    }
  }

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1)
    }
  }

  const handleSubmit = async () => {
    if (isSubmitting) return

    // Defensive validation - ensure all required data is present
    if (!entityType) {
      toast({
        title: t('conversionWizard.error.title'),
        description: t('conversionWizard.entityType.required'),
        variant: 'destructive',
      })
      setCurrentStep(1)
      return
    }

    if (!idDocumentUrl || !rfcDocumentUrl) {
      toast({
        title: t('conversionWizard.error.title'),
        description: t('conversionWizard.documents.step1Required'),
        variant: 'destructive',
      })
      setCurrentStep(2)
      return
    }

    if (!comprobanteDomicilioUrl || !caratulaBancariaUrl) {
      toast({
        title: t('conversionWizard.error.title'),
        description: t('conversionWizard.documents.step2Required'),
        variant: 'destructive',
      })
      setCurrentStep(3)
      return
    }

    if (entityType === 'PERSONA_MORAL' && !actaDocumentUrl) {
      toast({
        title: t('conversionWizard.error.title'),
        description: t('conversionWizard.documents.actaRequired'),
        variant: 'destructive',
      })
      setCurrentStep(4)
      return
    }

    // B2 (b2-r1 #9): con la cotización, el plan elegido viaja con el comprobante de su opción. Si ya no está a la venta, no se
    // convierte (ni a Gratis): se dice y se vuelve a elegir.
    const pedido = pedidoDelPlan(cotizacion, selectedTier === 'PRO' || selectedTier === 'PREMIUM' ? selectedTier : 'FREE', selectedInterval)
    if (pedido.kind === 'FUERA_DE_VENTA' || elegidoFueraDeVentaEnOferta) {
      toast({
        title: t('conversionWizard.error.title'),
        description: tBilling('plan.notOnSale'),
        variant: 'destructive',
      })
      setCurrentStep(getStepForPlan())
      return
    }

    setIsSubmitting(true)

    try {
      // Build request payload - business info will be extracted from CSF document during KYC.
      // NOTE: we no longer send à-la-carte `selectedFeatures`. The venue converts to the
      // Free tier by default; paid tiers are sold via the Stripe checkout redirect below.
      const payload: Record<string, unknown> = {
        entityType,
        // Required documents for all
        idDocumentUrl,
        rfcDocumentUrl,
        comprobanteDomicilioUrl,
        caratulaBancariaUrl,
      }

      // Add PERSONA_MORAL documents if applicable
      if (entityType === 'PERSONA_MORAL') {
        payload.actaDocumentUrl = actaDocumentUrl
        if (poderLegalUrl) {
          payload.poderLegalUrl = poderLegalUrl
        }
      }

      // B2: sólo con la cotización; sin ella, el cuerpo de hoy.
      if (pedido.kind === 'PEDIDO') payload.plan = pedido.plan

      // Step 1 — always convert the demo into a real (Free-tier) venue.
      const response = await api.post(`/api/v1/dashboard/venues/${venueId}/convert-from-demo`, payload)

      if (!response.data.success) {
        throw new Error('Conversion failed')
      }
      sessionStorage.removeItem(llaveDelBorrador(venueId))

      // Step 2a — paid tier: open Stripe hosted checkout. The venue is already a real
      // Free venue; the Stripe webhook upgrades it to the paid plan after payment.
      if (isPaidTier) {
        try {
          // B2: con la cotización, el checkout de la aceptación que la conversión guardó; sin ella, la llamada de hoy.
          const checkoutUrl =
            pedido.kind === 'PEDIDO'
              ? await createPlanCheckoutSession(
                  venueId,
                  selectedTier as 'PRO' | 'PREMIUM',
                  selectedInterval,
                  opcionesDelCheckout(response.data.data ?? {}),
                )
              : await createPlanCheckoutSession(venueId, selectedTier as 'PRO' | 'PREMIUM', selectedInterval)
          onOpenChange(false)
          window.location.href = checkoutUrl
          return
        } catch (checkoutError) {
          console.error('Error creating plan checkout session:', checkoutError)
          // Conversion succeeded but checkout failed — the venue is on Free. Tell the
          // user they can upgrade later from Settings → Billing.
          toast({
            title: t('conversionWizard.error.title'),
            description: tOnboarding('plan.checkoutFailedFreeFallback'),
            variant: 'destructive',
          })
          onOpenChange(false)
          setTimeout(() => {
            window.location.reload()
          }, 2500)
          return
        }
      }

      // Step 2b — Free tier: activate the free account and drop the user into the dashboard.
      toast({
        title: t('conversionWizard.success.title'),
        description: t('conversionWizard.success.description'),
      })

      onOpenChange(false)

      // Reload page to update venue status
      setTimeout(() => {
        window.location.reload()
      }, 1500)
    } catch (error: any) {
      console.error('Error converting venue:', error)
      // B2: la oferta cambió o el plan salió de venta mientras se elegía: el mensaje del SERVIDOR y los precios de nuevo, sin checkout.
      const code = error?.response?.data?.code
      if (OFERTA_CAMBIADA.includes(code)) {
        void queryClient.invalidateQueries({ queryKey: ['venuePlan', venueId] })
        setCurrentStep(getStepForPlan())
      }
      toast({
        title: t('conversionWizard.error.title'),
        description: error?.response?.data?.message || t('conversionWizard.error.description'),
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Helper to get dynamic button text
  const getNextButtonText = () => {
    if (currentStep === getStepForPlan()) {
      return tOnboarding('plan.continueWithPlan', { plan: nombreElegido })
    }
    return t('conversionWizard.next')
  }

  const getFinalButtonText = () => {
    // Paid tier → next stop is Stripe checkout; Free → just activate the account.
    return isPaidTier ? tOnboarding('plan.continueToCheckout') : tOnboarding('shared.activateFreeAccount')
  }

  // Render document upload box
  const renderDocumentUpload = (
    id: string,
    label: string,
    hint: string,
    file: File | null,
    setFile: (file: File | null) => void,
    url: string | null,
    setUrl: (url: string | null) => void,
    uploading: boolean,
    setUploading: (uploading: boolean) => void,
    docType: DocumentType,
    required: boolean = true,
  ) => (
    <div
      className={`border-2 border-dashed rounded-lg p-6 text-center hover:border-primary transition-colors ${
        url ? 'border-green-500 bg-green-50 dark:bg-green-950/20' : 'border-border'
      }`}
    >
      <Upload className={`h-10 w-10 mx-auto mb-3 ${url ? 'text-green-600' : 'text-muted-foreground'}`} />
      <p className="text-sm font-medium mb-1">
        {label}
        {required && <span className="text-destructive ml-1">*</span>}
      </p>
      <p className="text-xs text-muted-foreground mb-3">{hint}</p>
      <div className="flex flex-col items-center gap-2">
        <label
          htmlFor={id}
          className="cursor-pointer inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 border border-input bg-background hover:bg-accent hover:text-accent-foreground h-9 px-3 py-2"
        >
          <Upload className="mr-2 h-4 w-4" />
          {url ? t('conversionWizard.shared.changeFile') : t('conversionWizard.shared.selectFile')}
        </label>
        <Input
          id={id}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          className="hidden"
          onChange={async e => {
            const selectedFile = e.target.files?.[0]
            if (selectedFile) {
              setFile(selectedFile)
              setUploading(true)

              // El documento es del negocio con el que EMPEZÓ la subida: si mientras tanto se cambió de sucursal, no se le pone al otro.
              const negocioDeLaSubida = venueId
              const claveDeLaSubida = `${negocioDeLaSubida}:${id}`
              const turno = ++turnoDeSubida
              ultimaSubida.set(claveDeLaSubida, turno)
              const uploadedUrl = await uploadFile(selectedFile, docType)
              const esLaUltima = ultimaSubida.get(claveDeLaSubida) === turno
              if (uploadedUrl && esLaUltima) {
                guardarEnBorrador(negocioDeLaSubida, `${id}Url`, uploadedUrl)
                if (borradorDe.current === negocioDeLaSubida) setUrl(uploadedUrl)
              }

              if (esLaUltima) setUploading(false)
              e.target.value = ''
            }
          }}
        />
        {uploading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary"></div>
            <span>{t('conversionWizard.shared.uploading')}</span>
          </div>
        )}
        {file && !uploading && url && (
          <div className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <span className="text-green-600 truncate max-w-[200px]">{file.name}</span>
          </div>
        )}
        {!file && !uploading && url && (
          <div className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <span className="text-green-600">
              {t('conversionWizard.documents.alreadyUploaded', { defaultValue: 'Documento ya cargado' })}
            </span>
          </div>
        )}
      </div>
    </div>
  )

  const renderStepContent = () => {
    // Step 1: Entity Type Selection
    if (currentStep === 1) {
      return (
        <div className="space-y-6">
          <div className="flex items-center gap-3 p-4 bg-muted/50 rounded-lg">
            <Building2 className="h-5 w-5 text-primary" />
            <div>
              <h4 className="font-semibold text-sm">{t('conversionWizard.entityType.title')}</h4>
              <p className="text-xs text-muted-foreground">{t('conversionWizard.entityType.description')}</p>
            </div>
          </div>

          <RadioGroup
            value={entityType || ''}
            onValueChange={value => setEntityType(value as EntityType)}
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <div>
              <RadioGroupItem value="PERSONA_FISICA" id="persona-fisica" className="peer sr-only" />
              <Label
                htmlFor="persona-fisica"
                className="flex flex-col items-center justify-between rounded-lg border-2 border-muted bg-popover p-6 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
              >
                <User className="h-10 w-10 mb-3 text-primary" />
                <span className="font-semibold">{t('conversionWizard.entityType.fisica')}</span>
                <span className="text-xs text-muted-foreground text-center mt-2">{t('conversionWizard.entityType.fisicaDescription')}</span>
              </Label>
            </div>
            <div>
              <RadioGroupItem value="PERSONA_MORAL" id="persona-moral" className="peer sr-only" />
              <Label
                htmlFor="persona-moral"
                className="flex flex-col items-center justify-between rounded-lg border-2 border-muted bg-popover p-6 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
              >
                <Building2 className="h-10 w-10 mb-3 text-primary" />
                <span className="font-semibold">{t('conversionWizard.entityType.moral')}</span>
                <span className="text-xs text-muted-foreground text-center mt-2">{t('conversionWizard.entityType.moralDescription')}</span>
              </Label>
            </div>
          </RadioGroup>

          {entityType && (
            <div className="p-4 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-blue-600 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-blue-900 dark:text-blue-100">{t('conversionWizard.entityType.documentsNeeded')}</p>
                  <ul className="mt-2 space-y-1 text-xs text-blue-800 dark:text-blue-200">
                    <li>• {t('conversionWizard.documents.ine')}</li>
                    <li>• {t('conversionWizard.documents.csf')}</li>
                    <li>• {t('conversionWizard.documents.comprobanteDomicilio')}</li>
                    <li>• {t('conversionWizard.documents.caratulaBancaria')}</li>
                    {entityType === 'PERSONA_MORAL' && (
                      <>
                        <li>• {t('conversionWizard.documents.actaConstitutiva')}</li>
                        <li>
                          • {t('conversionWizard.documents.poderLegal')} ({t('conversionWizard.documents.optional')})
                        </li>
                      </>
                    )}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )
    }

    // Step 2: Documents Part 1 (INE + CSF)
    if (currentStep === 2) {
      return (
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-4 bg-muted/50 rounded-lg">
            <FileText className="h-5 w-5 text-primary" />
            <div>
              <h4 className="font-semibold text-sm">{t('conversionWizard.documents.step1Title')}</h4>
              <p className="text-xs text-muted-foreground">{t('conversionWizard.documents.step1Description')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderDocumentUpload(
              'idDocument',
              t('conversionWizard.documents.ine'),
              t('conversionWizard.documents.ineHint'),
              idDocumentFile,
              setIdDocumentFile,
              idDocumentUrl,
              setIdDocumentUrl,
              uploadingIdDoc,
              setUploadingIdDoc,
              'ID',
              true,
            )}
            {renderDocumentUpload(
              'rfcDocument',
              t('conversionWizard.documents.csf'),
              t('conversionWizard.documents.csfHint'),
              rfcDocumentFile,
              setRfcDocumentFile,
              rfcDocumentUrl,
              setRfcDocumentUrl,
              uploadingRfcDoc,
              setUploadingRfcDoc,
              'CSF',
              true,
            )}
          </div>
        </div>
      )
    }

    // Step 3: Documents Part 2 (Comprobante Domicilio + Carátula Bancaria)
    if (currentStep === 3) {
      return (
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-4 bg-muted/50 rounded-lg">
            <FileText className="h-5 w-5 text-primary" />
            <div>
              <h4 className="font-semibold text-sm">{t('conversionWizard.documents.step2Title')}</h4>
              <p className="text-xs text-muted-foreground">{t('conversionWizard.documents.step2Description')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderDocumentUpload(
              'comprobanteDomicilio',
              t('conversionWizard.documents.comprobanteDomicilio'),
              t('conversionWizard.documents.comprobanteDomicilioHint'),
              comprobanteDomicilioFile,
              setComprobanteDomicilioFile,
              comprobanteDomicilioUrl,
              setComprobanteDomicilioUrl,
              uploadingComprobante,
              setUploadingComprobante,
              'DOMICILIO',
              true,
            )}
            {renderDocumentUpload(
              'caratulaBancaria',
              t('conversionWizard.documents.caratulaBancaria'),
              t('conversionWizard.documents.caratulaBancariaHint'),
              caratulaBancariaFile,
              setCaratulaBancariaFile,
              caratulaBancariaUrl,
              setCaratulaBancariaUrl,
              uploadingCaratula,
              setUploadingCaratula,
              'CARATULA',
              true,
            )}
          </div>
        </div>
      )
    }

    // Step 4 (PERSONA_MORAL only): Documents Part 3 (Acta + Poder Legal)
    if (currentStep === 4 && entityType === 'PERSONA_MORAL') {
      return (
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-4 bg-muted/50 rounded-lg">
            <FileText className="h-5 w-5 text-primary" />
            <div>
              <h4 className="font-semibold text-sm">{t('conversionWizard.documents.step3Title')}</h4>
              <p className="text-xs text-muted-foreground">{t('conversionWizard.documents.step3Description')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderDocumentUpload(
              'actaDocument',
              t('conversionWizard.documents.actaConstitutiva'),
              t('conversionWizard.documents.actaHint'),
              actaDocumentFile,
              setActaDocumentFile,
              actaDocumentUrl,
              setActaDocumentUrl,
              uploadingActaDoc,
              setUploadingActaDoc,
              'ACTA',
              true,
            )}
            {renderDocumentUpload(
              'poderLegal',
              t('conversionWizard.documents.poderLegal'),
              t('conversionWizard.documents.poderLegalHint'),
              poderLegalFile,
              setPoderLegalFile,
              poderLegalUrl,
              setPoderLegalUrl,
              uploadingPoderLegal,
              setUploadingPoderLegal,
              'PODER',
              false,
            )}
          </div>
        </div>
      )
    }

    // Plan selection step (replaces the old à-la-carte features step)
    if (currentStep === getStepForPlan()) {
      return (
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-4 bg-muted/50 rounded-lg">
            <Sparkles className="h-5 w-5 text-primary" />
            <div>
              <h4 className="font-semibold text-sm">{tOnboarding('plan.title')}</h4>
              <p className="text-xs text-muted-foreground">{tOnboarding('plan.description')}</p>
            </div>
          </div>

          {/* Reuse the billing PlanPicker — same cards + monthly/annual toggle.
              `currentTier` is bound to the in-wizard selection so the chosen tier
              reads as "selected"; `selectionMode="choice"` is what makes that selection
              stay live (whole card clickable, no disabled "Tu plan actual" CTA).
              Enterprise routes to "contact" (no self-serve). */}
          {leyendoElPlan ? (
            <p className="text-sm text-muted-foreground" data-testid="conversion-plan-loading">
              {tOnboarding('plan.loadingPrices')}
            </p>
          ) : (
            <div data-tour="conversion-plan-picker">
              <PlanPicker
                currentTier={selectedTier}
                selectionMode="choice"
                preciosSinIva={precios?.preciosSinIva}
                fueraDeVenta={precios?.fueraDeVenta}
                onSelectTier={(tier, interval) => {
                  if (tier === 'ENTERPRISE') {
                    // Enterprise is contact-sales only — no self-serve conversion path.
                    window.open(
                      salesWhatsAppLink('Hola, me interesa el plan Enterprise de Avoqado para mi negocio.'),
                      '_blank',
                      'noopener,noreferrer',
                    )
                    return
                  }
                  setSelectedTier(tier)
                  setSelectedInterval(interval)
                }}
              />
            </div>
          )}

          {isPaidTier ? (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="pt-6">
                <div className="flex items-start gap-2">
                  <Sparkles className="h-4 w-4 text-primary mt-0.5" />
                  <p className="text-sm text-foreground">{tOnboarding('plan.paidNotice', { plan: nombreElegido })}</p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50">
              <CardContent className="pt-6">
                <div className="space-y-3">
                  <div className="flex items-start gap-2">
                    <div className="rounded-full bg-blue-100 dark:bg-blue-900 p-1 mt-0.5">
                      <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-blue-900 dark:text-blue-100">{tOnboarding('shared.freeAccountIncludes')}</p>
                      <ul className="mt-2 space-y-1.5 text-sm text-blue-800 dark:text-blue-200">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {tOnboarding('shared.freeFeatures.menuManagement')}
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {tOnboarding('shared.freeFeatures.orderProcessing')}
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {tOnboarding('shared.freeFeatures.staffIncluded')}
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {tOnboarding('shared.freeFeatures.basicReports')}
                        </li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 pt-2 border-t border-blue-200 dark:border-blue-800">
                    <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5" />
                    <p className="text-xs text-blue-700 dark:text-blue-300">
                      <strong>{tOnboarding('shared.tip')}</strong> {tOnboarding('shared.tipPremiumLater')}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )
    }

    // Summary step
    if (currentStep === getStepForSummary()) {
      const allDocuments = [
        { label: t('conversionWizard.documents.ine'), completed: !!idDocumentUrl, required: true },
        { label: t('conversionWizard.documents.csf'), completed: !!rfcDocumentUrl, required: true },
        { label: t('conversionWizard.documents.comprobanteDomicilio'), completed: !!comprobanteDomicilioUrl, required: true },
        { label: t('conversionWizard.documents.caratulaBancaria'), completed: !!caratulaBancariaUrl, required: true },
        ...(entityType === 'PERSONA_MORAL'
          ? [
              { label: t('conversionWizard.documents.actaConstitutiva'), completed: !!actaDocumentUrl, required: true },
              { label: t('conversionWizard.documents.poderLegal'), completed: !!poderLegalUrl, required: false },
            ]
          : []),
      ]

      return (
        <div className="space-y-4">
          {/* Success header */}
          <div className="flex items-center gap-3 p-4 bg-green-50 dark:bg-green-950/50 border border-green-200 dark:border-green-800 rounded-lg">
            <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
            <div>
              <h4 className="font-semibold text-sm text-green-900 dark:text-green-100">{tOnboarding('shared.allReady')}</h4>
              <p className="text-xs text-green-700 dark:text-green-300">{tOnboarding('shared.reviewBeforeConfirm')}</p>
            </div>
          </div>

          <Card>
            <CardContent className="pt-6 space-y-4">
              {/* Entity Type */}
              <div>
                <h5 className="font-semibold text-sm mb-2">{t('conversionWizard.entityType.title')}</h5>
                <div className="flex items-center gap-2">
                  {entityType === 'PERSONA_FISICA' ? (
                    <User className="h-4 w-4 text-primary" />
                  ) : (
                    <Building2 className="h-4 w-4 text-primary" />
                  )}
                  <span className="font-medium">
                    {entityType === 'PERSONA_FISICA' ? t('conversionWizard.entityType.fisica') : t('conversionWizard.entityType.moral')}
                  </span>
                </div>
              </div>

              {/* Plan summary */}
              <div className="pt-3 border-t">
                <h5 className="font-semibold text-sm mb-3">{tOnboarding('shared.selectedPlan')}</h5>
                {isPaidTier ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <selectedPlan.icon className="h-4 w-4 text-primary" />
                      <span className="font-medium text-primary">{nombreElegido}</span>
                    </div>
                    {elegidoFueraDeVenta || elegidoFueraDeVentaEnOferta ? (
                      <p className="text-xs font-medium text-destructive" data-tour="conversion-plan-not-on-sale">
                        {tBilling('plan.notOnSale')}
                      </p>
                    ) : (netoCotizado ?? netoVigente) !== null ? (
                      <p className="text-xs text-muted-foreground">
                        {selectedInterval === 'annual'
                          ? tOnboarding('plan.summaryAnnual', { price: netoCotizado ?? netoVigente })
                          : tOnboarding('plan.summaryMonthly', { price: netoCotizado ?? netoVigente })}
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">{tOnboarding('plan.summaryCheckoutNote')}</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                      <span className="font-medium text-foreground">
                        {/* D8: con la versión del editor, el nombre de FREE es el de la oferta; sin ella, el texto fijo de hoy. */}
                        {cotizacion ||
                        (ofertaVigente.estado === 'servidor' && ofertaVigente.offerVersion !== null && ofertaVigente.offerVersion >= 2)
                          ? tOnboarding('shared.freePlanNamed', { name: nombreDelPlan('FREE') })
                          : tOnboarding('shared.freePlan')}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {tOnboarding('shared.noMonthlyCharge')} • {tOnboarding('shared.addPremiumAnytime')}
                    </p>
                  </div>
                )}
              </div>

              {/* Business info */}
              <div className="pt-3 border-t">
                <h5 className="font-semibold text-sm mb-3">{tOnboarding('shared.businessInfo')}</h5>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tOnboarding('shared.venueName')}</span>
                    <span className="font-medium">{venueName}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    {t('conversionWizard.summary.businessInfoNote', {
                      defaultValue:
                        'La información fiscal (RFC, razón social) se extraerá de tu Constancia de Situación Fiscal durante el proceso de verificación.',
                    })}
                  </p>
                </div>
              </div>

              {/* Documents */}
              <div className="pt-3 border-t">
                <h5 className="font-semibold text-sm mb-3">{t('conversionWizard.documents.title')}</h5>
                <div className="space-y-2 text-sm">
                  {allDocuments.map(doc => (
                    <div key={doc.label} className="flex items-center justify-between">
                      <span className="text-muted-foreground">{doc.label}</span>
                      <div className="flex items-center gap-1">
                        {doc.completed ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-green-600" />
                            <span className="text-green-600">{t('conversionWizard.documents.completed')}</span>
                          </>
                        ) : (
                          <>
                            <FileText className="h-4 w-4 text-muted-foreground" />
                            <span className="text-muted-foreground">
                              {doc.required ? t('conversionWizard.documents.pending') : t('conversionWizard.documents.optional')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* KYC Notice */}
          <div className="p-4 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg">
            <p className="text-sm text-amber-800 dark:text-amber-200">
              <strong>{t('conversionWizard.summary.kycNotice.title')}</strong> {t('conversionWizard.summary.kycNotice.description')}
            </p>
          </div>

          {/* Confirmation message */}
          {isPaidTier ? (
            <div className="p-4 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg">
              <p className="text-sm text-blue-800 dark:text-blue-200">
                <strong>{tOnboarding('shared.important')}</strong> {tOnboarding('plan.checkoutRedirectNotice')}
              </p>
            </div>
          ) : (
            <div className="p-4 bg-green-50 dark:bg-green-950/50 border border-green-200 dark:border-green-800 rounded-lg">
              <p className="text-sm text-green-800 dark:text-green-200">
                <strong>{tOnboarding('shared.perfect')}</strong> {tOnboarding('shared.freeAccountReady')}
              </p>
            </div>
          )}
        </div>
      )
    }

    return null
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle className="text-2xl flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" />
            {t('conversionWizard.title')}
          </DialogTitle>
          <DialogDescription>{t('conversionWizard.subtitle')}</DialogDescription>
        </DialogHeader>

        {/* Progress bar */}
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">
              {t('conversionWizard.step')} {currentStep} {t('conversionWizard.of')} {totalSteps}
            </span>
            <span className="font-medium">{Math.round(progress)}%</span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>

        {/* Step content */}
        <div
          key={`step-${currentStep}`}
          className="min-h-[300px] max-h-[55vh] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-muted scrollbar-track-transparent"
        >
          {renderStepContent()}
        </div>

        {/* Navigation buttons */}
        <div className="flex justify-between pt-4 border-t">
          <Button variant="outline" onClick={handleBack} disabled={currentStep === 1}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            {t('conversionWizard.back')}
          </Button>

          {currentStep < totalSteps ? (
            <Button onClick={handleNext} disabled={currentStep === getStepForPlan() && leyendoElPlan} data-tour="conversion-next-btn">
              {getNextButtonText()}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={isSubmitting || !areAllDocumentsComplete} data-tour="conversion-submit-btn">
              {isSubmitting ? (
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current mr-2"></div>
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              {getFinalButtonText()}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
