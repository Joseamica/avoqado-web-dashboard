import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Icons } from '@/components/icons'
import { useAuth } from '@/context/AuthContext'
import { emailCodeErrorKey, requestEmailCode, verifyEmailCode, type EmailCodeSignIn } from '@/services/auth.service'
import { saveEmailCodeChallenge, type EmailCodeChallenge } from '../emailCodeChallenge'

interface Props {
  challenge: EmailCodeChallenge
  storageScope: string
  onBack: () => void
  onResendRequested?: () => void
  onResent?: () => void
  onError?: (stage: 'verify' | 'resend' | 'session') => void
  onVerified?: (result: EmailCodeSignIn) => void
}

export function EmailCodeForm({ challenge, storageScope, onBack, onResendRequested, onResent, onError, onVerified }: Props) {
  const { t } = useTranslation('auth')
  const { search } = useLocation()
  const { finishSignIn } = useAuth()
  const [issued, setIssued] = useState(challenge)
  const { signup } = issued
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'verify' | 'resend' | null>(null)
  const [error, setError] = useState(() => Date.now() - challenge.sentAt >= 600000 ? 'emailCode.expired' : '')
  const [resent, setResent] = useState(false)
  const [confirmed, setConfirmed] = useState<EmailCodeSignIn | null>(null)
  const [seconds, setSeconds] = useState(30)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
  }, [])

  useEffect(() => {
    const tick = () => setSeconds(Math.max(0, Math.ceil((issued.sentAt + 30000 - Date.now()) / 1000)))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [issued.sentAt])

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || (!confirmed && code.length !== 6)) return
    setBusy('verify')
    setError('')
    let result = confirmed
    try {
      if (!result) {
        // A receipt only correlates this form's creation after a lost response. It never authenticates.
        let signupReceipt = issued.signupReceipt
        if (signup && !signupReceipt) {
          signupReceipt = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
          const pending = { ...issued, signupReceipt }
          saveEmailCodeChallenge(storageScope, pending)
          setIssued(pending)
        }
        result = await verifyEmailCode({
          email: issued.email, challengeId: issued.challengeId, code,
          ...(signup ? { signup, signupReceipt } : {}),
        })
        // A network failure while fetching the session can be retried without reusing the confirmed code.
        saveEmailCodeChallenge(storageScope)
        setConfirmed(result)
        setCode('')
        onVerified?.(result)
      }
      if (!(await finishSignIn(result))) {
        setError('emailCode.sessionError')
        onError?.('session')
      }
    } catch (err) {
      setError(result ? 'emailCode.sessionError' : emailCodeErrorKey(err))
      onError?.(result ? 'session' : 'verify')
    } finally {
      setBusy(null)
    }
  }

  const resend = async () => {
    if (busy || confirmed || seconds > 0) return
    setBusy('resend')
    setError('')
    setResent(false)
    onResendRequested?.()
    try {
      const { challengeId, reused } = await requestEmailCode(issued.email, signup ? 'signup' : 'login', issued.challengeId)
      const next = { ...issued, reused, challengeId, sentAt: Date.now() }
      saveEmailCodeChallenge(storageScope, next)
      setIssued(next)
      setSeconds(30)
      setCode('')
      setResent(!reused)
      if (!reused) onResent?.()
      input.current?.focus()
    } catch (err) {
      setError(emailCodeErrorKey(err))
      onError?.('resend')
    } finally {
      setBusy(null)
    }
  }

  return (
    <form
      data-tour="email-code-form"
      className="ph-no-capture mx-auto flex w-full max-w-[420px] flex-col gap-4"
      onSubmit={verify}
      aria-busy={!!busy}
    >
      <div className="space-y-2 ph-no-capture">
        <h1 className="text-balance text-2xl font-semibold tracking-tight">{t(confirmed ? 'emailCode.confirmed' : 'emailCode.title')}</h1>
        {!confirmed && (
          <p id="email-code-destination" className="text-sm text-muted-foreground">
            {t('emailCode.sentTo')}
            <span className="ph-mask block break-words font-medium text-foreground">{issued.email}</span>
          </p>
        )}
      </div>
      {!confirmed && (
        <div className="grid gap-2">
          <Label htmlFor="email-code">{t('emailCode.label')}</Label>
          <Input
            ref={input}
            id="email-code"
            data-tour="email-code-input"
            className="ph-no-capture h-12 rounded-xl text-center font-mono text-lg tracking-[0.35em]"
            aria-invalid={error === 'emailCode.invalid'}
            aria-describedby={error ? 'email-code-error' : 'email-code-destination'}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            spellCheck={false}
            readOnly={!!busy}
            value={code}
            onChange={event => {
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
              if (error) setError('')
            }}
          />
        </div>
      )}
      {error && (
        <p id="email-code-error" role="alert" className="ph-no-capture text-sm text-destructive">
          {t(error)}
        </p>
      )}
      {(resent || issued.reused) && !confirmed && !error && !busy && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(issued.reused ? 'emailCode.reused' : 'emailCode.resent')}
        </p>
      )}
      <Button
        type="submit"
        data-tour="email-code-verify"
        disabled={!!busy || (!confirmed && code.length !== 6)}
        className="h-12 w-full rounded-xl text-base"
      >
        {busy === 'verify' && <Icons.spinner className="size-4 animate-spin" aria-hidden="true" />}
        {busy === 'verify' ? t('emailCode.verifying') : confirmed ? t('emailCode.continue') : t('emailCode.verify')}
      </Button>
      {confirmed ? (
        <Button variant="ghost" className="min-h-11" type="button" disabled={!!busy} onClick={onBack}>
          {t('emailCode.changeEmail')}
        </Button>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('emailCode.spam')}</p>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <Button variant="ghost" className="min-h-11 px-2" type="button" disabled={!!busy} onClick={onBack}>
              {t('emailCode.changeEmail')}
            </Button>
            <Button variant="ghost" className="min-h-11 px-2" type="button" disabled={!!busy || seconds > 0} onClick={resend}>
              {busy === 'resend' ? t('emailCode.sending') : seconds > 0 ? t('emailCode.resendIn', { seconds }) : t('emailCode.resend')}
            </Button>
          </div>
          {error === 'emailCode.termsChanged' && (
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                saveEmailCodeChallenge(storageScope)
                window.location.reload()
              }}
            >
              {t('emailCode.reload')}
            </Button>
          )}
          {!signup && error === 'emailCode.signUpFirst' && (
            <Link className="min-h-11 content-center text-center text-sm underline underline-offset-4" to={`/signup${search}`}>
              {t('login.signUp')}
            </Link>
          )}
          {signup && (error === 'emailCode.useSignIn' || error === 'emailCode.usePassword') && (
            <Link className="min-h-11 content-center text-center text-sm underline underline-offset-4" to={`/login${search}`}>
              {t('login.signInButton')}
            </Link>
          )}
        </>
      )}
    </form>
  )
}
