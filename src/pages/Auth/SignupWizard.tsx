/**
 * SignupWizard — Step 1 of the Square-style onboarding
 *
 * Collects email + password + the legal consent checkbox. firstName, lastName and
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
import { useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Icons } from '@/components/icons'
import { SetupWizardLayout } from '@/components/layouts/SetupWizardLayout'
import { useAuth } from '@/context/AuthContext'
import { authService } from '@/services/auth.service'
import { cn } from '@/lib/utils'
import { trackSignup } from '@/lib/gtag'
import { startSessionReplay, stopSessionReplay, track } from '@/lib/posthog'
import { LegalConsentCheckbox } from '@/components/legal/LegalConsentCheckbox'
import { LEGAL_DOCS_VERSION } from '@/config/legal'
import { captureHybridOffer, readHybridOffer } from '@/lib/hybridIntent'
import { capturarLigaDelPlan, leerLigaDelPlan } from '@/lib/ligaDelPlan'
import { capturarAtribucion, leerAtribucion } from '@/lib/acquisition'
import { resolveLaunchCampaignCode } from '@/services/launchOffer.service'
import { descartarIntentoDeAltaGoogle, guardarIntentoDeAltaGoogle } from '@/lib/googleSignupIntent'

import { usePlanOffer } from '@/hooks/usePlanOffer'
import { signupAd, signupScreenProps } from './signupAd'

interface SignupFormInputs {
  email: string
  password: string
}

export default function SignupWizard() {
  const { t } = useTranslation('setup')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { signup, loginWithGoogle, isLoading } = useAuth()
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)

  const { search, state } = useLocation()
  const [showHelp, setShowHelp] = useState(false)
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
  const metaBrowser = screenProps.meta_browser
  const viewed = useRef(false)
  const started = useRef(false)
  const start = (method: 'google' | 'email') => {
    if (started.current) return
    started.current = true
    track('signup_started', { ...screenProps, method })
  }

  // Grabación también aquí: quien entra directo (sin la landing) empieza en esta pantalla, y sólo grabábamos /setup.
  // Los campos van enmascarados (initPostHog: maskAllInputs), así que la contraseña nunca se graba.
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
    formState: { errors, isSubmitting },
  } = useForm<SignupFormInputs>()

  const emailRef = useRef<HTMLInputElement | null>(null)
  const { ref: registerEmail, ...emailField } = register('email', {
    required: t('step1.emailRequired'),
    validate: () => !emailRef.current?.validity.typeMismatch || t('step1.emailInvalid'),
  })
  const busy = isLoading || isSubmitting || isGoogleLoading
  const [consentAccepted, setConsentAccepted] = useState(false)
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
    return {
      launchCampaignCode,
      utm,
      referrer,
      hybridOfferSlug: readHybridOffer() ?? undefined,
      ligaDelPlan: leerLigaDelPlan() ?? undefined,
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
    if (busy) return
    if (metaBrowser) {
      if (!showHelp) track('signup_google_browser_help', screenProps)
      setShowHelp(!showHelp)
      return
    }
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
      const { launchCampaignCode, hybridOfferSlug, ligaDelPlan, utm, referrer } = await resolverAtribucion()
      const saved = guardarIntentoDeAltaGoogle({
        legalVersion: LEGAL_DOCS_VERSION,
        ...(launchCampaignCode ? { launchCampaignCode } : {}),
        ...(hybridOfferSlug ? { hybridOfferSlug } : {}),
        ...(ligaDelPlan ? { ligaDelPlan } : {}),
        ...(utm ? { utm } : {}),
        ...(referrer ? { referrer } : {}),
      })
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

    const { launchCampaignCode, hybridOfferSlug, ligaDelPlan, utm, referrer } = await resolverAtribucion()

    try {
      // V2 signup: only email + password, empty names/org (backend defaults)
      await signup({
        email: formData.email,
        password: formData.password,
        firstName: '',
        lastName: '',
        organizationName: '',
        wizardVersion: 2,
        legalVersion: LEGAL_DOCS_VERSION,
        ...(launchCampaignCode ? { launchCampaignCode } : {}),
        ...(hybridOfferSlug ? { hybridOfferSlug } : {}),
        ...(ligaDelPlan ? { ligaDelPlan } : {}),
        ...(utm ? { utm } : {}),
        ...(referrer ? { referrer } : {}),
      })

      // Account created → GA4 sign_up event so ad-driven signups attribute in
      // Google Ads (mark sign_up as a conversion in GA4 → imported via the link).
      track('signup_email_created', { ...screenProps, method: 'email' })
      trackSignup('email', launchCampaignCode)

      // DEV: Skip email verification with bypass code
      const skipVerification = import.meta.env.DEV && import.meta.env.VITE_SKIP_EMAIL_VERIFICATION === 'true'

      if (skipVerification) {
        await authService.verifyEmail({
          email: formData.email,
          verificationCode: '000000',
        })
        await queryClient.refetchQueries({ queryKey: ['status'], type: 'active' })
        navigate('/setup', { replace: true })
        return
      }

      // Navigate to email verification page
      navigate(`/auth/verify-email?email=${encodeURIComponent(formData.email)}`, {
        state: {
          fromSignup: true,
          email: formData.email,
          timestamp: Date.now(),
          wizardVersion: 2,
        },
      })
    } catch (error) {
      if (!(error as { response?: unknown })?.response) setRequestError(t('step1.checkEmail'))
      track('signup_error', { ...screenProps, method: 'email', reason: 'request' })
    }
  }

  const submitEmail = handleSubmit(onSubmit, invalid => {
    track('signup_error', { ...screenProps, method: 'email', reason: invalid.email ? 'email' : 'password' })
  })

  return (
    <SetupWizardLayout hideFinishLater>
      <form
        data-tour="signup-form"
        noValidate
        className="mx-auto flex w-full max-w-[420px] flex-col gap-5"
        onSubmit={event => {
          event.preventDefault()
          if (busy) return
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
            {ad ? t(`signupAds.${ad.key}.body`) : t('step1.subtitle')}
          </p>
          {ad && <p className="min-h-5 text-sm font-semibold text-(--success-foreground)">{trial ? t('signupAds.trial') : null}</p>}
        </div>

        <div className="grid gap-3" data-tour="signup-methods">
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
          <Button
            type="button"
            variant="outline"
            data-tour="signup-google"
            className="min-h-12 w-full whitespace-normal rounded-xl text-base"
            disabled={busy}
            onClick={onGoogle}
            aria-expanded={metaBrowser ? showHelp : undefined}
            aria-controls={showHelp ? 'signup-browser-help' : undefined}
          >
            {isGoogleLoading ? (
              <Icons.spinner className="size-5 animate-spin" aria-hidden="true" />
            ) : (
              <FcGoogle className="size-5!" aria-hidden="true" />
            )}
            {isGoogleLoading
              ? t('step1.openingGoogle')
              : metaBrowser
                ? t('step1.browserButton')
                : t('step1.continueWithGoogle', { defaultValue: 'Continuar con Google' })}
          </Button>
          {requestError && (
            <p role="alert" className="text-sm text-destructive">
              {requestError}
            </p>
          )}
          {showHelp && (
            <p id="signup-browser-help" role="status" className="rounded-xl bg-muted p-3 text-sm">
              {t('step1.browserHelp')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="flex-1 border-t" />
          {t('step1.useEmail')}
          <span className="flex-1 border-t" />
        </div>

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
              className={cn('rounded-xl h-12 text-base', errors.email && 'border-destructive')}
            />
            {errors.email && (
              <p id="signup-email-error" role="alert" className="text-sm text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">{t('step1.passwordLabel')}</Label>
            <Input
              {...register('password', {
                required: t('step1.passwordRequired'),
                minLength: { value: 8, message: t('step1.passwordMinLength') },
              })}
              id="password"
              type="password"
              data-tour="signup-password"
              placeholder={t('step1.passwordPlaceholder')}
              autoComplete="new-password"
              readOnly={busy}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'signup-password-error' : undefined}
              className={cn('rounded-xl h-12 text-base', errors.password && 'border-destructive')}
            />
            {errors.password && (
              <p id="signup-password-error" role="alert" className="text-sm text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>
          <Button type="submit" data-tour="signup-submit" className="h-12 w-full rounded-xl text-base" disabled={busy}>
            {(isLoading || isSubmitting) && !isGoogleLoading && <Icons.spinner className="size-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? t('step1.creating') : trial ? t('signupAds.start') : t('step1.createAccount')}
          </Button>
        </div>

        <p className="text-center text-sm text-muted-foreground">
          {t('step1.alreadyHaveAccount')}{' '}
          <a href="/login" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
            {t('step1.signIn')}
          </a>
        </p>
      </form>
    </SetupWizardLayout>
  )
}
