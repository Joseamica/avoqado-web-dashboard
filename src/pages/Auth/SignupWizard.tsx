/**
 * SignupWizard — Step 1 of the Square-style onboarding
 *
 * Collects email, legal consent and a code to confirm the email. firstName, lastName and
 * organizationName are collected later in the setup wizard.
 *
 * 🔴 Dos cosas viajan con el alta y ninguna puede romperla (§3.5 del spec de campañas ligeras):
 *  - `legalVersion`: la VERSIÓN de los documentos que la persona marcó. Antes se mandaba la fecha
 *    del día, así que nadie podía saber qué texto aceptó cada quien.
 *  - la atribución del anuncio (`?oferta=` + UTMs), que se resuelve a un CÓDIGO de campaña contra
 *    la API pública. Si no resuelve —oferta caducada, sin red, valor basura— el registro sigue
 *    exactamente igual, sin campaña.
 */

import { capturarPlazoDeLaLanding } from '@/lib/plazoDeLaLanding'
import { FcGoogle } from 'react-icons/fc'
import { useEffect, useRef, useState } from 'react'
import { useForm, type SubmitHandler } from 'react-hook-form'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Icons } from '@/components/icons'
import { SetupWizardLayout } from '@/components/layouts/SetupWizardLayout'
import { useAuth } from '@/context/AuthContext'
import { emailCodeErrorKey, requestEmailCode } from '@/services/auth.service'
import { EmailCodeForm } from './components/EmailCodeForm'
import { restoreEmailCodeChallenge, saveEmailCodeChallenge } from './emailCodeChallenge'
import { cn } from '@/lib/utils'
import { trackSignup } from '@/lib/gtag'
import { startSessionReplay, stopSessionReplay, track } from '@/lib/posthog'
import { LegalConsentCheckbox } from '@/components/legal/LegalConsentCheckbox'
import { LEGAL_DOCS_VERSION } from '@/config/legal'
import { captureHybridOffer, readHybridOffer } from '@/lib/hybridIntent'
import { capturarLigaDelPlan, leerLigaDelPlan } from '@/lib/ligaDelPlan'
import { capturarAtribucion, leerAtribucion, UTM_KEYS } from '@/lib/acquisition'
import { resolveLaunchCampaignCode } from '@/services/launchOffer.service'
import { descartarIntentoDeAltaGoogle, guardarIntentoDeAltaGoogle } from '@/lib/googleSignupIntent'

import { usePlanOffer } from '@/hooks/usePlanOffer'
import { signupAd, signupScreenProps } from './signupAd'
import { SignupAdExplainer } from './components/SignupAdExplainer'

interface SignupFormInputs {
  email: string
}

export default function SignupWizard() {
  const { t } = useTranslation('setup')
  const { t: authT } = useTranslation('auth')
  const { loginWithGoogle, isLoading } = useAuth()
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)

  const { search, state, key } = useLocation()
  const [ad] = useState(() => {
    if (readHybridOffer() || leerLigaDelPlan()) return null
    const params = new URLSearchParams(search)
    // A cancelled OAuth round trip returns to a clean URL. A normal direct visit never uses old attribution for copy.
    if (!search && state?.signupRetry) {
      const saved = leerAtribucion()
      return saved && !saved.offerParam ? signupAd(new URLSearchParams(saved.utm)) : null
    }
    return signupAd(params)
  })
  const params = new URLSearchParams(search)
  const attribution = ['oferta', 'hybridOffer', 'plan', 'pago', ...UTM_KEYS].map(name => params.get(name))
  const storageScope = JSON.stringify(['signup', key, ad?.id, ...attribution])
  const [challenge, setChallenge] = useState(() => {
    const saved = restoreEmailCodeChallenge(storageScope)
    if (saved?.signup?.legalVersion === LEGAL_DOCS_VERSION) return saved
    if (saved) saveEmailCodeChallenge(storageScope)
    return undefined
  })
  const offer = usePlanOffer({ enabled: !!ad })
  const trial =
    !!ad &&
    offer.estado === 'servidor' &&
    offer.PRO.onSale &&
    offer.PRO.trialDays === 30 &&
    !offer.PRO.requiresCard &&
    offer.PRO.displayName === 'Pro' &&
    !!offer.planes?.some(plan => plan.id === 'PRO' && plan.trialDays === 30 && !plan.requiresCard && plan.displayName === 'Pro')
  const [screenProps] = useState(() => signupScreenProps(ad))
  const googleAvailable = screenProps.google_available
  const viewed = useRef(false)
  const started = useRef(false)
  const start = (method: 'google' | 'email') => {
    if (started.current) return
    started.current = true
    track('signup_started', { ...screenProps, method })
  }

  // Grabación también aquí: quien entra directo (sin la landing) empieza en esta pantalla, y sólo grabábamos /setup.
  // Los campos van enmascarados (initPostHog: maskAllInputs), así que el correo y su código nunca se graban.
  useEffect(() => {
    if (!viewed.current) {
      viewed.current = true
      track('signup_screen_viewed', screenProps)
    }
    startSessionReplay()
    return () => stopSessionReplay()
  }, [screenProps])

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormInputs>({ defaultValues: { email: challenge?.email ?? '' } })

  const emailRef = useRef<HTMLInputElement | null>(null)
  const { ref: registerEmail, ...emailField } = register('email', {
    required: t('step1.emailRequired'),
    validate: () => !emailRef.current?.validity.typeMismatch || t('step1.emailInvalid'),
  })
  // Mientras se revisa si ya había sesión se puede escribir, pero no mandar: esa respuesta puede borrar la sesión o traer la de otra persona,
  // y guardar el clic para después lo mandaba cuando ya había cambiado de pantalla (hz:18da2479:D2).
  const busy = isSubmitting || isGoogleLoading
  const sinMandar = busy || isLoading
  const [consentAccepted, setConsentAccepted] = useState(!!challenge)
  const [consentError, setConsentError] = useState('')

  const [requestError, setRequestError] = useState('')
  useEffect(() => {
    if (consentError && !busy) document.getElementById('signupConsent')?.focus()
  }, [consentError, busy])

  // El anuncio manda a `/signup?oferta=…&utm_*`. Se guarda al llegar porque el alta cruza la
  // verificación de correo: la persona se va a su bandeja y vuelve por una URL limpia.
  useEffect(() => {
    capturarAtribucion()
    captureHybridOffer()
    capturarPlazoDeLaLanding()
    capturarLigaDelPlan()
  }, [])

  // Atribución del anuncio. Todo este bloque es «mejor esfuerzo»: cualquier fallo deja el alta
  // sin campaña, nunca sin alta. La usan las DOS puertas (correo y Google).
  const resolverAtribucion = async () => {
    const atribucion = leerAtribucion()
    let launchCampaignCode: string | undefined
    if (atribucion?.offerParam) {
      try {
        launchCampaignCode = (await resolveLaunchCampaignCode(atribucion.offerParam)) ?? undefined
      } catch {
        launchCampaignCode = undefined
      }
    }
    const utm = atribucion && Object.keys(atribucion.utm).length > 0 ? atribucion.utm : undefined
    // De qué sitio llegó (sólo el host): el aviso al equipo distingue la landing de «tecleó el dashboard».
    const referrer = atribucion?.referrer ?? undefined
    // La liga de un plan oculto se guarda con la cuenta: quien termina el alta en otro aparato ya no trae este navegador.
    const hybridOfferSlug = readHybridOffer()
    const ligaDelPlan = leerLigaDelPlan()
    return {
      legalVersion: LEGAL_DOCS_VERSION,
      ...(launchCampaignCode ? { launchCampaignCode } : {}),
      ...(hybridOfferSlug ? { hybridOfferSlug } : {}),
      ...(ligaDelPlan ? { ligaDelPlan } : {}),
      ...(utm ? { utm } : {}),
      ...(referrer ? { referrer } : {}),
    }
  }

  const pedirConsentimiento = (method: 'google' | 'email') => {
    track('signup_error', { ...screenProps, method, reason: 'consent' })
    setConsentError(t('consent.required', { defaultValue: 'Acepta los Términos y el Aviso de Privacidad para continuar' }))
  }

  /**
   * «Continuar con Google»: la MISMA casilla, la MISMA campaña. Lo que se sabe aquí se guarda ANTES
   * de salir a Google, porque al volver sólo llega un `code` — sin esto, quien llegó de un anuncio
   * perdía su oferta y pagaba precio de lista.
   */
  const onGoogle = async () => {
    if (sinMandar || !googleAvailable) return
    setRequestError('')
    start('google')
    track('signup_attempted', { ...screenProps, method: 'google' })
    if (!consentAccepted) {
      pedirConsentimiento('google')
      return
    }
    setConsentError('')
    setIsGoogleLoading(true)
    try {
      const saved = guardarIntentoDeAltaGoogle(await resolverAtribucion())
      if (!saved) {
        descartarIntentoDeAltaGoogle()
        setRequestError(t('step1.googleStorage'))
        track('signup_error', { ...screenProps, method: 'google', reason: 'storage' })
        return
      }
      await loginWithGoogle()
    } catch {
      track('signup_error', { ...screenProps, method: 'google', reason: 'request' })
      // No se pudo salir a Google (el aviso lo pinta AuthContext): el intento no se queda colgado,
      // o convertiría en alta un inicio de sesión posterior desde /login.
      descartarIntentoDeAltaGoogle()
    } finally {
      setIsGoogleLoading(false)
    }
  }

  const onSubmit: SubmitHandler<SignupFormInputs> = async formData => {
    // El servidor exige el consentimiento para TERMINAR el alta. Dejarlo pasar aquí no ahorra un
    // paso: mueve el rechazo al final, cuando la persona ya capturó todo.
    if (!consentAccepted) {
      pedirConsentimiento('email')
      return
    }
    setConsentError('')

    const email = formData.email.trim().toLowerCase()
    track('signup_code_requested', { ...screenProps, method: 'email' })
    try {
      const signup = await resolverAtribucion()
      const { challengeId, reused } = await requestEmailCode(email, 'signup')
      if (!reused) track('signup_code_sent', { ...screenProps, method: 'email' })
      const next = { email, challengeId, sentAt: Date.now(), signup, reused }
      saveEmailCodeChallenge(storageScope, next)
      setChallenge(next)
    } catch (error) {
      setRequestError(authT(emailCodeErrorKey(error)))
      track('signup_error', { ...screenProps, method: 'email', reason: 'request' })
    }
  }

  const submitEmail = handleSubmit(onSubmit, () => {
    track('signup_error', { ...screenProps, method: 'email', reason: 'email' })
  })

  if (challenge) {
    const details = { ...screenProps, method: 'email' }
    return (
      <SetupWizardLayout hideFinishLater>
        <EmailCodeForm
          challenge={challenge}
          storageScope={storageScope}
          onBack={() => {
            saveEmailCodeChallenge(storageScope)
            setChallenge(undefined)
            requestAnimationFrame(() => setFocus('email'))
          }}
          onResendRequested={() => track('signup_code_requested', { ...details, resend: true })}
          onResent={() => track('signup_code_resent', details)}
          onError={reason => track('signup_error', { ...details, reason })}
          onVerified={result => {
            if (result.businessCreated) {
              track('signup_account_verified', { ...details, signup_org_id: result.user?.organizationId ?? undefined })
              track('signup_email_created', details)
              trackSignup('email', challenge.signup?.launchCampaignCode)
            } else if (result.recoveredSignup) {
              // A duplicate tab can also resume the same receipt. Never emit a second ad conversion.
              track('signup_account_recovered', { ...details, signup_org_id: result.user?.organizationId ?? undefined })
            } else {
              track('signup_existing_account_signed_in', details)
            }
          }}
        />
      </SetupWizardLayout>
    )
  }

  const consent = (
    <div>
      <LegalConsentCheckbox
        id="signupConsent"
        checked={consentAccepted}
        disabled={busy}
        errorId={consentError ? 'signup-consent-error' : undefined}
        returnLabel={t('step1.backToSignup')}
        onOpenDocument={doc => track('signup_document_opened', { ...screenProps, document: doc })}
        onCheckedChange={valor => {
          setConsentAccepted(valor)
          if (valor) setConsentError('')
          track('signup_consent_changed', screenProps)
        }}
      />
      {consentError && (
        <p role="alert" id="signup-consent-error" className="mt-1 text-sm text-destructive">
          {consentError}
        </p>
      )}
    </div>
  )

  return (
    <SetupWizardLayout hideFinishLater>
      <form
        data-tour="signup-form"
        noValidate
        className="mx-auto flex w-full max-w-[420px] flex-col gap-5"
        onSubmit={event => {
          event.preventDefault()
          if (sinMandar) return
          setRequestError('')
          start('email')
          track('signup_attempted', { ...screenProps, method: 'email' })
          void submitEmail(event)
        }}
      >
        <div className="space-y-2" data-tour="signup-intro">
          <h1 className="text-balance text-[1.75rem] font-semibold leading-[1.12] tracking-tight text-foreground sm:text-3xl">
            {ad ? t(`signupAds.${ad.key}.title`) : t('step1.title')}
          </h1>
          <p className="text-pretty text-[0.9375rem] leading-5 text-muted-foreground">
            {ad ? t(`signupAds.${ad.key}.body`) : t(googleAvailable ? 'step1.subtitle' : 'step1.emailOnlySubtitle')}
          </p>
          {ad && <p className="min-h-5 text-sm font-semibold text-(--success-foreground)">{trial ? t('signupAds.trial') : null}</p>}
        </div>

        {googleAvailable && (
          <div className="grid gap-3" data-tour="signup-methods">
            {consent}
            <Button
              type="button"
              variant="outline"
              data-tour="signup-google"
              className="min-h-12 w-full whitespace-normal rounded-xl text-base"
              disabled={sinMandar}
              onClick={onGoogle}
            >
              {isGoogleLoading ? (
                <Icons.spinner className="size-5 animate-spin" aria-hidden="true" />
              ) : (
                <FcGoogle className="size-5!" aria-hidden="true" />
              )}
              {isGoogleLoading ? t('step1.openingGoogle') : t('step1.continueWithGoogle', { defaultValue: 'Continuar con Google' })}
            </Button>
          </div>
        )}

        {googleAvailable && (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="flex-1 border-t" />
            {t('step1.useEmail')}
            <span className="flex-1 border-t" />
          </div>
        )}

        <div className="grid gap-4" data-tour="signup-email-form" onInput={() => start('email')}>
          <div className="grid gap-2">
            <Label htmlFor="email">{t('step1.emailLabel')}</Label>
            <Input
              {...emailField}
              ref={input => {
                registerEmail(input)
                emailRef.current = input
              }}
              id="email"
              type="email"
              data-tour="signup-email"
              placeholder={t('step1.emailPlaceholder')}
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect="off"
              readOnly={busy}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? 'signup-email-error' : undefined}
              className={cn('ph-no-capture rounded-xl h-12 text-base', errors.email && 'border-destructive')}
            />
            {errors.email && (
              <p id="signup-email-error" role="alert" className="text-sm text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>
          {!googleAvailable && consent}
          {requestError && (
            <p role="alert" className="ph-no-capture text-sm text-destructive">{requestError}</p>
          )}
          <Button type="submit" data-tour="signup-submit" className="h-12 w-full rounded-xl text-base" disabled={sinMandar}>
            {(isLoading || isSubmitting) && !isGoogleLoading && <Icons.spinner className="size-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? authT('emailCode.sending') : authT('emailCode.send')}
          </Button>
        </div>

        <p className="text-center text-sm text-muted-foreground">
          {t('step1.alreadyHaveAccount')}{' '}
          <a href="/login" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
            {t('step1.signIn')}
          </a>
        </p>

        {ad && <SignupAdExplainer adKey={ad.key} price={trial ? offer.PRO.monthly : undefined} onStart={() => setFocus('email')} />}
      </form>
    </SetupWizardLayout>
  )
}
