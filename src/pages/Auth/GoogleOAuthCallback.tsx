import React, { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LoadingScreen } from '@/components/spinner'
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { salesWhatsAppLink } from '@/config/plan-catalog'
import * as authService from '@/services/auth.service'
import { clearInviteToken, resolvePostLoginRedirect } from '@/lib/pendingInvitation'
import { tomarIntentoDeAltaGoogle, tomarTurnoParaCanjear, GOOGLE_RETURN_KEY, rutaDeRegresoDeGoogle } from '@/lib/googleSignupIntent'
import { trackSignup } from '@/lib/gtag'
import { track } from '@/lib/posthog'
import { signupAd, signupScreenProps } from './signupAd'

const GoogleOAuthCallback: React.FC = () => {
  const { t } = useTranslation('common')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  useEffect(() => {
    // 🔴 UNA vez por code (ver `tomarTurnoParaCanjear`): el code de Google es de un solo uso y esta
    // pantalla se ejecuta varias veces (StrictMode, re-render, re-montaje del enrutador).
    if (!tomarTurnoParaCanjear(searchParams.toString())) return
    const handleCallback = async () => {
      const code = searchParams.get('code')
      const error = searchParams.get('error')
      // 🔴 El intento del ALTA se toma (y se borra) al entrar: si esta vuelta de Google venía de
      // «Continuar con Google» en /signup, el servidor tiene que saberlo para crear el negocio con
      // la campaña del anuncio. Y cualquier fallo regresa al alta, no al login.
      const intentoDeAlta = tomarIntentoDeAltaGoogle()
      const supportIntent = !intentoDeAlta && sessionStorage.getItem('avoqado_support_google_intent') === '1'
      // La pantalla a la que iba antes de «Continuar con Google» (hz:e67a0fbc:D2); el alta nueva no la usa.
      const regreso = !intentoDeAlta ? rutaDeRegresoDeGoogle(sessionStorage.getItem(GOOGLE_RETURN_KEY)) : null
      sessionStorage.removeItem(GOOGLE_RETURN_KEY)
      const returnTo = supportIntent ? '/support/whatsapp' : regreso
      // Si no se pudo, a su invitación se regresa directo: ahí la termina, con el PIN que pide o con otro correo. En /login no
      // puede entrar quien todavía no tiene cuenta (hz:99e19f75:D8).
      const login = returnTo ? `/login?returnTo=${encodeURIComponent(returnTo)}` : '/login'
      const paginaDeRegreso = intentoDeAlta ? '/signup' : returnTo?.startsWith('/invite/') ? returnTo : login

      const { utm, launchCampaignCode, hybridOfferSlug, ligaDelPlan } = intentoDeAlta ?? {}
      const ad = utm && !launchCampaignCode && !hybridOfferSlug && !ligaDelPlan ? signupAd(new URLSearchParams(utm)) : null
      // Keep the retry on a clean URL. Never copy Google's code, state or the original query into it.
      const volver = (reason: 'cancelled' | 'missing_code' | 'callback') => {
        if (intentoDeAlta) {
          track('signup_error', { ...signupScreenProps(ad), method: 'google', reason })
        }
        navigate(paginaDeRegreso, intentoDeAlta?.utm ? { replace: true, state: { signupRetry: true } } : { replace: true })
      }

      if (error) {
        sessionStorage.removeItem('avoqado_support_google_intent')
        clearInviteToken()
        toast({
          title: t('auth.google.error'),
          variant: 'destructive',
          description: t('auth.google.cancelled'),
        })
        volver(error === 'access_denied' ? 'cancelled' : 'callback')
        return
      }

      if (!code) {
        sessionStorage.removeItem('avoqado_support_google_intent')
        clearInviteToken()
        toast({
          title: t('auth.google.error'),
          variant: 'destructive',
          description: t('auth.google.codeNotFound'),
        })
        volver('missing_code')
        return
      }

      try {
        // El `state` que Google devolvió: el servidor lo compara con la cookie de este navegador (login CSRF).
        const result = supportIntent
          ? await authService.googleOAuthCallback(code, searchParams.get('state'), undefined, 'support-whatsapp')
          : await authService.googleOAuthCallback(code, searchParams.get('state'), intentoDeAlta ?? undefined)

        // SECURITY: Use refetchQueries to wait for auth state before navigating
        // invalidateQueries doesn't wait - causes race condition on slow networks
        await queryClient.refetchQueries({ queryKey: ['status'] })

        const isNewUser = result?.isNewUser
        // Venía de CREAR su cuenta pero ya tenía una con ese correo (decisión del founder, 25-sep, como
        // Square: un correo = una cuenta). Entra a la suya y se le DICE; antes entraba en silencio y la
        // oferta del anuncio se perdía sin que nadie lo explicara. Hoy sólo Avoqado agrega sucursales,
        // así que el aviso dice a quién pedírselo en vez de mandarlo a un botón que no tiene.
        const cuentaYaExistia = !!intentoDeAlta && !isNewUser && result?.businessCreated !== true
        if (cuentaYaExistia) {
          const escribirnos = t('auth.google.existingAccountAction', { defaultValue: 'Escríbenos' })
          toast({
            title: t('auth.google.existingAccountTitle', { defaultValue: 'Ya tenías una cuenta con este correo' }),
            description: t('auth.google.existingAccountBody', {
              defaultValue: 'Entraste a tu cuenta. Si querías abrir otro negocio, escríbenos y lo agregamos como sucursal.',
            }),
            duration: 20000,
            action: (
              <ToastAction
                altText={escribirnos}
                onClick={() =>
                  window.open(
                    salesWhatsAppLink('Hola, ya tengo cuenta en Avoqado y quiero abrir otro negocio.'),
                    '_blank',
                    'noopener,noreferrer',
                  )
                }
              >
                {escribirnos}
              </ToastAction>
            ),
          })
        } else {
          toast({
            title: t('auth.google.success'),
            description: isNewUser ? t('auth.google.welcomeNewUser') : undefined,
          })
        }

        // An invitation still waiting on this person must win over the normal landing page.
        // The email/password path has always done this (AuthContext's login mutation); Google
        // dropped it, so anyone whose ONLY access was a pending invitation signed in successfully
        // and landed on an empty dashboard with no way to reach the invitation.
        const inviteRedirect = resolvePostLoginRedirect({
          pendingInvitations: result?.pendingInvitations,
          isNewUser,
        })

        // Alta NUEVA desde /signup: la conversión del anuncio (Google y ChatGPT, igual que el alta por
        // correo) y directo al asistente. 🔴 La decide `businessCreated`, NO `isNewUser`: ése también
        // es true cuando la cuenta nace de una invitación, y un empleado invitado no es una conversión
        // ni tiene negocio que configurar. Una cuenta que ya existía sólo inicia sesión.
        const altaNueva = !!intentoDeAlta && result?.businessCreated === true
        if (altaNueva) {
          track('signup_account_verified', { ...signupScreenProps(ad), method: 'google', signup_org_id: result.user?.organizationId ?? undefined })
          trackSignup('google', launchCampaignCode)
        } else if (cuentaYaExistia) {
          track('signup_existing_account_signed_in', { ...signupScreenProps(ad), method: 'google' })
        }

        // La invitación que Google ya dejó aceptada no se vuelve a abrir: diría «ya se usó». La que sigue pendiente es `inviteRedirect`.
        const yaAceptada = isNewUser && regreso?.startsWith('/invite/')
        const destino = (!yaAceptada && regreso) || '/'

        navigate(supportIntent ? '/support/whatsapp' : (inviteRedirect ?? (altaNueva ? '/setup' : destino)), { replace: true })
      } catch (error: any) {
        clearInviteToken()
        const rechazo = error.response?.data?.code
        // El SERVIDOR dice «Ábrela desde su correo» y «ya no es válida»: a quien regresa a su invitación eso lo confunde.
        const enSuInvitacion = paginaDeRegreso.startsWith('/invite/')
        const aviso =
          // Este navegador no empezó este inicio de sesión (una liga ajena, o un intento viejo): se dice claro.
          rechazo === 'GOOGLE_OAUTH_STATE_INVALID'
            ? 'auth.google.stateInvalid'
            : enSuInvitacion && rechazo === 'INVITACION_PIDE_PIN'
              ? 'auth.google.invitePin'
              : enSuInvitacion && rechazo === 'INVITACION_NO_VALIDA'
                ? 'auth.google.inviteOtherAccount'
                : null
        toast({
          title: t('auth.google.error'),
          variant: 'destructive',
          description: aviso ? t(aviso) : error.response?.data?.message || t('auth.google.genericError'),
        })
        volver('callback')
      } finally {
        sessionStorage.removeItem('avoqado_support_google_intent')
      }
    }

    handleCallback()
  }, [searchParams, navigate, queryClient, toast, t])

  return <LoadingScreen message={t('auth.google.authenticating')} />
}

export default GoogleOAuthCallback
