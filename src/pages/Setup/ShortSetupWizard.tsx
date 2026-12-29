/**
 * ShortSetupWizard — el alta en TRES momentos: cuenta, negocio y oferta (§4.1).
 *
 * Se monta cuando el SERVIDOR dice `featureFlags.shortOnboarding === true`. La bandera se lee del
 * servidor y no de una variable de build a propósito: así encenderla no necesita otro despliegue
 * del dashboard, que es lo que produjo el desfase de dos meses del interruptor anterior.
 *
 * 🔴 Tres diferencias con el asistente largo, y las tres nacen de defectos medidos:
 *  1. **Cada guardado se ESPERA y, si falla, no se avanza.** El largo se tragaba el error
 *     (`console.error` + seguir), así que el alta moría al final sin explicación.
 *  2. **El mensaje de `complete` se MUESTRA.** El largo solo lo registraba en consola.
 *  3. **Se reanuda por PREDICADOS sobre los datos, no por `currentStep`**: ese contador lo mueven
 *     `acceptV2Terms` (lo fija en 7) y `saveV2StepData` (stepNumber + 1), así que no describe el
 *     alta corta.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { SetupWizardLayout } from '@/components/layouts/SetupWizardLayout'
import { Icons } from '@/components/icons'
import { setupService } from '@/services/setup.service'
import { leerLigaDelPlan } from '@/lib/ligaDelPlan'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { StaffRole } from '@/types'
import type { AuthStatusResponse } from '@/services/auth.service'
import { readTrialWelcome, saveTrialWelcome, trialWelcomeKey } from '@/lib/trialWelcome'
import { track } from '@/lib/posthog'
import { LEGAL_DOCS_VERSION } from '@/config/legal'
import { capturarAtribucion, leerAtribucion } from '@/lib/acquisition'
import { BACKEND_STEP_BY_ID, estadoDeActivacion, resolveShortResumeStep, type ShortSetupStepId } from './stepRegistry'
import { BusinessBasicsStep } from './steps/BusinessBasicsStep'
import { BusinessTypeStep } from './steps/BusinessTypeStep'
import { ConsentStep } from './steps/ConsentStep'
import { OfferStep } from './steps/OfferStep'
import { SetupDoneStep } from './steps/SetupDoneStep'
import type { LaunchOfferState, PlanActivationState, PlanQuote, TarjetaVisible } from './launchOffer.types'
import type { SetupData } from './types'

/** Pantallas visibles del contador «Paso X de N» (la cuenta ya ocurrió: cuenta como una más). */
const PANTALLAS_VISIBLES: ShortSetupStepId[] = ['businessBasics', 'businessType', 'offer']

// Nombres de marca, iguales en español e inglés; con la versión del editor manda su `displayName`.
const NOMBRE_DEL_PLAN = { PRO: 'Pro', PREMIUM: 'Premium' } as const

/**
 * Lo que dice la pantalla final de la prueba, de la respuesta del cobro. `tarjetaQueCobrara` sólo cuenta si VIAJÓ: si Stripe no
 * dejó leerla, el SERVIDOR la omite («no se sabe»), y entonces se usa la de `progress`.
 */
interface CierreDelCobro {
  trialModality?: 'RENEWS_AS_PRO' | 'ENDS_FREE'
  trialEndsAt?: string
  sinTarjeta?: boolean
  noHabraCobro?: boolean
  tarjeta?: { valor: TarjetaVisible | null }
  tier?: 'PRO' | 'PREMIUM'
}

interface ShortSetupWizardProps {
  organizationId: string
}

function aplanarV2(raw: unknown): Partial<SetupData> {
  if (!raw || typeof raw !== 'object') return {}
  return Object.values(raw as Record<string, unknown>).reduce<Partial<SetupData>>((acc, stepData) => {
    if (stepData && typeof stepData === 'object') return { ...acc, ...(stepData as Partial<SetupData>) }
    return acc
  }, {})
}

export default function ShortSetupWizard({ organizationId }: ShortSetupWizardProps) {
  const { t, i18n } = useTranslation('setup')
  const navigate = useNavigate()
  const { user, getVenueBasePath, getVenueDefaultPage } = useAuth()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [pantalla, setPantalla] = useState<ShortSetupStepId | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [errorFinal, setErrorFinal] = useState<string | null>(null)
  const reclamoIntentado = useRef(false)
  // Modalidad REAL de la prueba: de la respuesta directa del cobro, o (al reanudar) de `GET progress`.
  const [modalidadDirecta, setModalidadDirecta] = useState<CierreDelCobro | null>(null)
  // Planes editables (b2-r3 #3): la prueba sin tarjeta terminó antes de cerrar el alta; el cierre lo dice.
  const [pruebaTerminada, setPruebaTerminada] = useState<string | null>(null)

  const liga = organizationId ? leerLigaDelPlan(organizationId) : null
  const progressKey = useMemo(() => ['onboarding-progress', organizationId, liga], [organizationId, liga])
  const {
    data: progressData,
    isLoading,
    refetch,
  } = useQuery({
    // Planes libres D2: la liga va en la llave (Codex D2 plan r1 #7) y la reclama esta alta (r2 #5).
    queryKey: progressKey,
    queryFn: async () => {
      const response = await setupService.getProgress(organizationId, leerLigaDelPlan(organizationId))
      return response.data
    },
    enabled: !!organizationId,
    retry: false,
  })

  const progress = (progressData as { progress?: Record<string, any> } | undefined)?.progress
  const datos = useMemo(() => aplanarV2(progress?.v2SetupData), [progress?.v2SetupData])
  // Lo que ya escribió en el formulario de la landing (el SERVIDOR lo manda como sugerencia): el paso «Tu negocio» ya no
  // le pide en blanco el nombre que acaba de dar (27-oct). Lo guardado en el alta siempre gana.
  const sugerido = progress?.suggestedBusiness as { name?: string; phone?: string | null } | undefined
  const datosDelNegocio = useMemo(
    () => ({ ...datos, businessName: datos.businessName || sugerido?.name, phone: datos.phone || sugerido?.phone || undefined }),
    [datos, sugerido?.name, sugerido?.phone],
  )
  const launchOffer = (progress?.launchOffer ?? null) as LaunchOfferState | null
  const planQuote = (progress?.planQuote ?? null) as PlanQuote | null
  const venueId: string | undefined = progress?.venueId ?? undefined
  const planActivation = (progress?.planActivation ?? undefined) as Partial<PlanActivationState> | undefined
  // El plan que el SERVIDOR (o el respaldo del paso 10) dejó en la raíz de `v2SetupData`.
  const planGuardado = (progress?.v2SetupData as { plan?: { tier?: string; pruebaSinTarjetaTerminada?: boolean } } | undefined)?.plan
  // 🔴 T6-C1: `completedAt` manda: el alta está terminada aunque el cobro diga `IN_PROGRESS` (la prueba sin tarjeta terminó y
  // «Terminar» corrió antes del cierre en Gratis). Manda también si el SERVIDOR no pudo leer la oferta y `planQuote` llegó sin
  // ella (M1): un alta terminada nunca vuelve a la oferta con su pago «sin confirmar». La pantalla final sale con «Entrar», que
  // termina el alta como hoy (renueva la sesión con la sucursal).
  const altaTerminada = !!progress?.completedAt

  // Alguien que YA tenía cuenta y llega por un anuncio: el código viene en la URL (§3.5). Se
  // reclama una sola vez y solo si el progreso todavía no tiene campaña.
  useEffect(() => {
    if (!progress || reclamoIntentado.current) return
    capturarAtribucion()
    const atribucion = leerAtribucion()
    if (!atribucion?.offerParam) return
    if (progress.launchCampaignId || progress.launchOffer) return
    reclamoIntentado.current = true
    const valor = atribucion.offerParam
    const cuerpo = /^[a-z0-9-]+$/.test(valor) ? { slug: valor } : { code: valor.toUpperCase() }
    setupService
      .attachLaunchCampaign(organizationId, { ...cuerpo, ...(Object.keys(atribucion.utm).length ? { utm: atribucion.utm } : {}) })
      .then(() => refetch())
      // Una campaña que no se pudo asociar NUNCA bloquea el alta: se sigue sin oferta.
      .catch(() => undefined)
  }, [organizationId, progress, refetch])

  // Pantalla inicial: se resuelve UNA vez, cuando llega el progreso. Después manda la navegación.
  useEffect(() => {
    if (pantalla !== null) return
    if (isLoading || !progress) return
    setPantalla(altaTerminada ? 'done' : resolveShortResumeStep(progress as never))
  }, [isLoading, progress, pantalla, altaTerminada])

  // Un cobro que quedó sin cerrar (recarga a media confirmación) mantiene el plan bloqueado en la
  // oferta; cuando el servidor lo da por ACTIVO al volver a preguntar, el alta avanza sola.
  const estadoDelCobro = estadoDeActivacion(progress as never)
  useEffect(() => {
    if (pantalla === 'offer' && (estadoDelCobro === 'ACTIVE' || altaTerminada)) setPantalla('done')
  }, [pantalla, estadoDelCobro, altaTerminada])

  // La confirmación también llega por progreso si se perdió la respuesta de activate-plan.
  const planFinal = modalidadDirecta?.tier ?? planGuardado?.tier
  const pruebaSinTarjeta = modalidadDirecta?.sinTarjeta ?? planActivation?.sinTarjeta ?? undefined
  useEffect(() => {
    if (!pantalla) return
    track('setup_step_viewed', {
      step_id: pantalla,
      ...(pantalla === 'offer' && { offer_version: 'pro_direct_v1' }),
      ...(pantalla === 'done' && { tier: planFinal, sin_tarjeta: pruebaSinTarjeta }),
      flow: 'short',
      launch_offer_code: launchOffer && launchOffer.available ? launchOffer.code : undefined,
    })
  }, [pantalla, launchOffer, planFinal, pruebaSinTarjeta])

  const avisarFallo = useCallback(
    (error: unknown) => {
      const mensaje =
        (error as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        t('wizard.saveError', { defaultValue: 'No pudimos guardar. Revisa tu conexión e intenta otra vez.' })
      toast({ title: mensaje, variant: 'destructive' })
    },
    [t, toast],
  )

  /** Guarda y AVANZA solo si el servidor confirmó. Nada de tragarse el error. */
  const guardarYAvanzar = useCallback(
    async (accion: () => Promise<unknown>, siguiente: ShortSetupStepId) => {
      setGuardando(true)
      try {
        await accion()
        track('setup_step_completed', { step_id: pantalla, flow: 'short' })
        await refetch()
        setPantalla(siguiente)
        return true
      } catch (error) {
        avisarFallo(error)
        return false
      } finally {
        setGuardando(false)
      }
    },
    [avisarFallo, pantalla, refetch],
  )

  const tarjetaQueCobrara = modalidadDirecta?.tarjeta ? modalidadDirecta.tarjeta.valor : planActivation?.tarjetaQueCobrara
  const terminada = !!pruebaTerminada || !!planGuardado?.pruebaSinTarjetaTerminada

  const terminar = useCallback(async () => {
    setGuardando(true)
    setErrorFinal(null)
    try {
      const { data: cierre } = await setupService.completeSetup(organizationId, i18n.language?.startsWith('en') ? 'en' : 'es')
      track('setup_completed', { flow: 'short', signup_org_id: organizationId })
      const prevUpdates = queryClient.getQueryState(['status'])?.dataUpdateCount ?? 0
      await queryClient.refetchQueries({ queryKey: ['status'], type: 'active' })
      // Un refresco pausado, inactivo o fallido conserva la sesión vieja en caché. En ese caso decide la ruta habitual.
      const status = queryClient.getQueryState<AuthStatusResponse>(['status'])
      const session =
        status?.status === 'success' && status.fetchStatus === 'idle' && status.dataUpdateCount > prevUpdates && status.data?.authenticated
          ? status.data.user
          : null
      // La lectura de la tarjeta puede terminar mientras se cierra el alta o se renueva la sesión.
      const actual = queryClient.getQueryData<{ progress?: typeof progress }>(progressKey)?.progress ?? progress
      const sucursal = cierre?.venue?.id ?? actual?.venueId ?? venueId
      const sinTarjeta =
        cierre?.sinTarjeta ?? (!cierre?.trialModality && (modalidadDirecta?.sinTarjeta ?? actual?.planActivation?.sinTarjeta))
      const tarjetaPrevia = actual?.planActivation?.tarjetaQueCobrara ?? tarjetaQueCobrara
      const tarjeta = cierre?.tarjetaQueCobrara === undefined ? tarjetaPrevia : cierre.tarjetaQueCobrara
      const local = actual?.pruebaLocal
      const elegible =
        !terminada &&
        !actual?.v2SetupData?.plan?.pruebaSinTarjetaTerminada &&
        (local ? local.conTarjeta === false : sinTarjeta === true && !tarjeta)
      const bienvenida = elegible ? trialWelcomeKey(user?.id, sucursal) : null
      if (bienvenida && !readTrialWelcome(bienvenida)) saveTrialWelcome(bienvenida, 'new')
      const venue =
        bienvenida && session && session.id === user?.id && session.venues?.length > 1
          ? session.venues.find(v => v.id === sucursal && v.role === StaffRole.OWNER)
          : undefined
      navigate(venue ? getVenueBasePath(venue) + '/' + getVenueDefaultPage(venue) : '/', { replace: true })
    } catch (error) {
      const mensaje =
        (error as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        t('done.completeError', { defaultValue: 'No pudimos terminar tu alta. Intenta de nuevo en un momento.' })
      setErrorFinal(mensaje)
    } finally {
      setGuardando(false)
    }
  }, [
    getVenueBasePath,
    getVenueDefaultPage,
    i18n.language,
    navigate,
    organizationId,
    modalidadDirecta?.sinTarjeta,
    progress,
    progressKey,
    queryClient,
    t,
    tarjetaQueCobrara,
    terminada,
    user?.id,
    venueId,
  ])

  if (isLoading || pantalla === null) {
    return (
      <SetupWizardLayout hideFinishLater>
        <div className="flex items-center justify-center py-20">
          <Icons.spinner className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </SetupWizardLayout>
    )
  }

  /** El nombre del plan de la prueba: el de la versión del editor si la hay; si no, el de siempre. */
  const nombreDelPlan = (tier: string | undefined) =>
    tier === 'PRO' || tier === 'PREMIUM' ? (planQuote?.oferta?.planes?.[tier]?.displayName ?? NOMBRE_DEL_PLAN[tier]) : undefined

  const indiceVisible = PANTALLAS_VISIBLES.indexOf(pantalla)
  const contador = indiceVisible >= 0 ? t('wizard.step', { current: indiceVisible + 2, total: PANTALLAS_VISIBLES.length + 1 }) : null

  return (
    // Los 3 planes caben en fila sólo con la columna ancha (la misma que usa el alta largo), desde el primer pintado.
    <SetupWizardLayout hideFinishLater wide={pantalla === 'offer'}>
      {guardando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/50">
          <Icons.spinner className="h-8 w-8 animate-spin text-foreground" />
        </div>
      )}
      <div className="relative">
        {contador && <p className="mb-6 text-xs text-muted-foreground">{contador}</p>}

        {pantalla === 'consent' && (
          <ConsentStep
            saving={guardando}
            onAccept={async () => {
              await guardarYAvanzar(
                () =>
                  setupService.acceptTerms(organizationId, {
                    termsAccepted: true,
                    privacyAccepted: true,
                    termsVersion: LEGAL_DOCS_VERSION,
                  }),
                'businessBasics',
              )
            }}
          />
        )}

        {pantalla === 'businessBasics' && (
          <BusinessBasicsStep
            data={datosDelNegocio}
            saving={guardando}
            onNext={async stepData => {
              await guardarYAvanzar(
                () => setupService.saveStep(organizationId, BACKEND_STEP_BY_ID.businessBasics, stepData),
                'businessType',
              )
            }}
          />
        )}

        {pantalla === 'businessType' && (
          <BusinessTypeStep
            data={datos}
            onNext={stepData =>
              void guardarYAvanzar(() => setupService.saveStep(organizationId, BACKEND_STEP_BY_ID.businessType, stepData), 'offer')
            }
          />
        )}

        {pantalla === 'offer' && (
          <OfferStep
            organizationId={organizationId}
            venueId={venueId}
            launchOffer={launchOffer}
            planQuote={planQuote}
            data={datos}
            onActivated={result => {
              setModalidadDirecta({
                trialModality: result?.trialModality,
                trialEndsAt: result?.trialEndsAt,
                sinTarjeta: result?.sinTarjeta,
                noHabraCobro: result?.noHabraCobro,
                ...(result && 'tarjetaQueCobrara' in result ? { tarjeta: { valor: result.tarjetaQueCobrara ?? null } } : {}),
                tier: result?.tier,
              })
              setPantalla('done')
              // I1: la respuesta de la prueba sin tarjeta no trajo la tarjeta (Stripe no dejó leerla a tiempo). Se pide el progreso
              // UNA vez, que la vuelve a leer en Stripe; mientras, y si tampoco la trae, la pantalla final dice el texto neutro.
              // Sólo lee: no toca el alta ni el cobro.
              if (result?.sinTarjeta && !('tarjetaQueCobrara' in result)) void refetch()
            }}
            onPruebaTerminada={setPruebaTerminada}
            onFinish={() => void terminar()}
            // Devuelve la PROMESA: «Volver a comprobar» se queda apagado hasta que el progreso llega (Codex R12).
            // Por defecto, una lectura NUEVA: se llama después de escribir (la prueba, el cobro), y una que salió antes no decide (Codex
            // D2 código r8 #2). Sólo el sondeo del recuadro de la compra (`esperarLaQueVa`) se espera a la que va en camino: cancelarla
            // cada 5 s dejaba sin llegar una respuesta lenta (Codex D2 código r5 #3, r7 #3).
            onRefreshProgress={async opciones => {
              await refetch({ cancelRefetch: !opciones?.esperarLaQueVa })
            }}
            activacionEnCurso={estadoDelCobro === 'IN_PROGRESS' && !altaTerminada}
            onFreePlan={plan => guardarYAvanzar(() => setupService.saveStep(organizationId, BACKEND_STEP_BY_ID.offer, { plan }), 'done')}
            // Planes libres D2: lo que dice el SERVIDOR (el interruptor y la compra del alta, Codex D2 plan r1 #6 y r2 #1).
            planesLibresListos={progress?.planesLibresListos === true}
            compraDelAlta={(progress?.compraDelAlta as { id: string; status: string } | undefined) ?? null}
          />
        )}

        {pantalla === 'done' && (
          <SetupDoneStep
            onFinish={terminar}
            saving={guardando}
            error={errorFinal}
            businessName={datos.businessName}
            trialModality={modalidadDirecta?.trialModality ?? progress?.planActivation?.trialModality ?? undefined}
            trialEndsAt={modalidadDirecta?.trialEndsAt ?? progress?.planActivation?.trialEndsAt ?? undefined}
            // Planes editables (b2-r8 #9, b2-r9 #7): de la respuesta del cobro o, tras recargar o perder el 200, de `progress`.
            sinTarjeta={pruebaSinTarjeta}
            tarjetaQueCobrara={tarjetaQueCobrara}
            noHabraCobro={modalidadDirecta?.noHabraCobro ?? planActivation?.noHabraCobro ?? undefined}
            planName={nombreDelPlan(planFinal)}
            // Planes libres D2 (r2 #2): la prueba local que concedió el SERVIDOR, también tras recargar.
            pruebaLocal={
              (progress?.pruebaLocal as { planName: string; endsAt: string; cobraEl?: string | null; conTarjeta?: boolean } | undefined) ??
              null
            }
            pruebaTerminada={
              pruebaTerminada ??
              (planGuardado?.pruebaSinTarjetaTerminada === true
                ? t('offer.trialEnded', {
                    defaultValue: 'Tu prueba terminó sin tarjeta y tu negocio quedó en Gratis. No se te cobró nada.',
                  })
                : null)
            }
          />
        )}
      </div>
    </SetupWizardLayout>
  )
}
