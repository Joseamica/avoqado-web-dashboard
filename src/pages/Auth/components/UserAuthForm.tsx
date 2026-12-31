import React, { useEffect, useState } from 'react'
import { SubmitHandler, useForm } from 'react-hook-form'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Eye, EyeOff } from 'lucide-react'

import { Icons } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { descartarIntentoDeAltaGoogle } from '@/lib/googleSignupIntent'
import { emailCodeErrorKey, requestEmailCode, type LoginDto } from '@/services/auth.service'
import { canUseGoogle } from '../signupAd'
import { EmailCodeForm } from './EmailCodeForm'
import { restoreEmailCodeChallenge, saveEmailCodeChallenge } from '../emailCodeChallenge'

// Usando la interfaz LoginDto del servicio de autenticación
type Inputs = LoginDto

export function UserAuthForm({ className, ...props }: React.ComponentProps<'form'>) {
  const { t } = useTranslation('auth')
  // «Regístrate» se lleva la `?oferta=`/UTMs con que llegó al login: /signup las captura.
  const { search, key } = useLocation()
  const storageScope = 'login:' + key
  // NOTE: Redirect logic moved to AuthContext - it handles ALL login redirects synchronously
  // after refetch completes to avoid race conditions with useEffect-based redirects
  const { login, loginWithGoogle, isLoading, isSigningIn, loginError, clearLoginError } = useAuth()
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)
  const [challenge, setChallenge] = useState(() => restoreEmailCodeChallenge(storageScope))
  const [codeMode, setCodeMode] = useState(!!challenge)
  const [codeError, setCodeError] = useState('')
  const googleAvailable = canUseGoogle()
  const [shouldShake, setShouldShake] = useState(false)
  const [errorCount, setErrorCount] = useState(0)
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(() => {
    // Load remember me preference from localStorage
    return localStorage.getItem('rememberMe') === 'true'
  })

  // Increment error count when login error occurs (triggers shake even for same error message)
  useEffect(() => {
    if (loginError) {
      setErrorCount(prev => prev + 1)
    }
  }, [loginError])

  // Trigger shake animation on every error (triggered by errorCount change)
  useEffect(() => {
    if (errorCount > 0) {
      setShouldShake(true)
      // Remove shake class after animation completes (800ms)
      const timer = setTimeout(() => setShouldShake(false), 800)
      return () => clearTimeout(timer)
    }
  }, [errorCount])

  // Clear error when user starts typing
  const handleInputChange = () => {
    if (loginError) {
      clearLoginError()
    }
  }

  // Pre-fill demo credentials for demo environment
  const isDemoEnvironment = window.location.hostname === 'demo.dashboard.avoqado.io'
  const demoCredentials = isDemoEnvironment
    ? {
        email: 'owner@owner.com',
        password: 'owner',
      }
    : {}

  // Email validation regex (standard RFC 5322 compliant)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  const {
    register,
    handleSubmit,
    setFocus,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<Inputs>({
    defaultValues: challenge ? { email: challenge.email } : demoCredentials,
  })

  // Mientras se revisa si ya había sesión se puede escribir, pero no mandar: esa respuesta puede borrar la sesión o traer la de otra persona,
  // y guardar el clic para después lo mandaba cuando ya había cambiado de pantalla (hz:18da2479:D2).
  const busy = isSigningIn || isSubmitting || isGoogleLoading
  const sinMandar = busy || isLoading
  const onSubmit: SubmitHandler<Inputs> = async formData => {
    if (isLoading || isGoogleLoading) return
    if (codeMode) {
      const email = formData.email.trim().toLowerCase()
      setCodeError('')
      try {
        const { challengeId, reused } = await requestEmailCode(email, 'login')
        const next = { email, challengeId, sentAt: Date.now(), reused }
        saveEmailCodeChallenge(storageScope, next)
        setChallenge(next)
      } catch (error) {
        setCodeError(emailCodeErrorKey(error))
      }
      return
    }

    // Clear any previous error before attempting login
    // This ensures each failed attempt triggers a new shake animation
    if (loginError) {
      clearLoginError()
    }
    // Add rememberMe to login data
    const loginData = {
      ...formData,
      rememberMe,
    }
    // No need for try/catch here since login is handled by React Query mutation
    // which has its own error handling in the AuthContext
    login(loginData)
  }

  const handleGoogleLogin = async () => {
    if (sinMandar || !googleAvailable) return
    // Esto es INICIAR sesión: un intento de alta que haya quedado de otra pestaña o de un «atrás» no
    // puede viajar con él (el callback lo leería como alta y mostraría «Ya tenías una cuenta…»).
    descartarIntentoDeAltaGoogle()
    try {
      setIsGoogleLoading(true)
      await loginWithGoogle()
    } catch {
      // Error is handled in the context
    } finally {
      setIsGoogleLoading(false)
    }
  }

  if (challenge) {
    return (
      <EmailCodeForm
        challenge={challenge}
        storageScope={storageScope}
        onBack={() => {
          saveEmailCodeChallenge(storageScope)
          setChallenge(undefined)
          requestAnimationFrame(() => setFocus('email'))
        }}
      />
    )
  }

  return (
    <form
      className={cn('flex flex-col gap-6', shouldShake && 'animate-shake', className)}
      {...props}
      onSubmit={handleSubmit(onSubmit)}
      aria-labelledby="login-title"
      aria-busy={busy}
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 id="login-title" className="text-2xl font-bold">
          {t('login.title')}
        </h1>
        <p className="text-muted-foreground text-sm text-balance">{t('login.subtitle')}</p>
        {isDemoEnvironment && (
          <div className="mt-2 px-3 py-1.5 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-md">
            <p className="text-blue-800 dark:text-blue-200 text-xs font-medium">{t('login.demoEnvironment')}</p>
          </div>
        )}
      </div>
      <div className="grid gap-6">
        <div className="grid gap-3">
          <Label htmlFor="email">{t('login.emailLabel')}</Label>
          <Input
            {...register('email', {
              required: t('login.emailRequired'),
              pattern: {
                value: emailRegex,
                message: t('login.emailInvalid'),
              },
            })}
            id="email"
            type="email"
            placeholder={t('login.emailPlaceholder')}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect="off"
            disabled={busy}
            aria-invalid={errors.email ? 'true' : 'false'}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className={cn('ph-no-capture h-11 w-full text-base', errors.email && 'border-destructive')}
            onChange={e => {
              register('email').onChange(e)
              handleInputChange()
              if (codeError) setCodeError('')
            }}
          />
          {errors.email && (
            <span id="email-error" role="alert" className="text-destructive text-xs pl-1">
              {errors.email.message}
            </span>
          )}
        </div>
        {!codeMode && (
          <>
            <div className="grid gap-3">
              <div className="flex items-center">
                <Label htmlFor="password">{t('login.passwordLabel')}</Label>
                <Link to="/auth/forgot-password" className="ml-auto text-sm underline-offset-4 hover:underline" tabIndex={-1}>
                  {t('login.forgotPassword')}
                </Link>
              </div>
              <div className="relative">
                <Input
                  {...register('password', { required: !codeMode && t('login.passwordRequired') })}
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="********"
                  disabled={busy}
                  aria-invalid={errors.password ? 'true' : 'false'}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  className={cn('w-full ph-no-capture pr-10', errors.password && 'border-destructive')}
                  onChange={e => {
                    register('password').onChange(e)
                    handleInputChange()
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  disabled={busy}
                  aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {errors.password && (
                <span id="password-error" role="alert" className="text-destructive text-xs pl-1">
                  {errors.password.message}
                </span>
              )}
            </div>
            {/* Inline login error message (Stripe pattern) */}
            {loginError && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-center gap-2 px-3 py-2.5 -mt-3 rounded-md bg-destructive/10 border border-destructive/20"
              >
                <AlertCircle className="h-4 w-4 text-destructive shrink-0" aria-hidden="true" />
                <span className="text-destructive text-xs">{loginError}</span>
              </div>
            )}
            {/* Remember me checkbox */}
            <div className="flex items-center space-x-2">
              <Checkbox
                id="rememberMe"
                checked={rememberMe}
                onCheckedChange={checked => {
                  setRememberMe(checked as boolean)
                  localStorage.setItem('rememberMe', String(checked))
                }}
                disabled={busy}
              />
              <Label
                htmlFor="rememberMe"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
              >
                {t('login.rememberMe')}
              </Label>
            </div>
          </>
        )}
        {codeMode && codeError && <p className="text-sm text-destructive" role="alert">{t(codeError)}</p>}
        <Button type="submit" className="h-11 w-full" disabled={sinMandar} data-tour={codeMode ? 'login-email-code-send' : undefined}>
          {(isLoading || isSubmitting) && <Icons.spinner className="mr-2 size-4 animate-spin" aria-hidden="true" />}
          {codeMode
            ? t(isSubmitting ? 'emailCode.sending' : 'emailCode.send')
            : isSigningIn ? t('login.signingIn', { defaultValue: 'Iniciando sesión...' }) : t('login.signInButton')}
        </Button>
        {!isDemoEnvironment && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full"
            data-tour="login-email-code-toggle"
            disabled={busy}
            onClick={() => {
              clearLoginError?.()
              clearErrors('password')
              setCodeError('')
              setCodeMode(!codeMode)
            }}
          >
            {t(codeMode ? 'emailCode.enterWithPassword' : 'emailCode.enterWithCode')}
          </Button>
        )}
        {googleAvailable && (
          <>
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="bg-background px-4 text-muted-foreground">{t('login.orContinueWith')}</span>
              </div>
            </div>
            <Button variant="outline" className="h-11 w-full" type="button" disabled={sinMandar} onClick={handleGoogleLogin}>
              {isGoogleLoading ? (
                <Icons.spinner className="mr-2 w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Icons.google className="mr-2 w-4 h-4" aria-hidden="true" />
              )}
              {t('login.continueWithGoogle')}
            </Button>
          </>
        )}
      </div>
      <div className="text-center text-sm">
        {t('login.noAccount')}{' '}
        <Link to={`/signup${search}`} className="underline underline-offset-4">
          {t('login.signUp')}
        </Link>
      </div>
      {/* Auth errors are surfaced via toasts in AuthContext */}
    </form>
  )
}
