/**
 * El registro con consentimiento y atribución de campaña (§3.5 y §4.1).
 *
 * 🔴 Lo que se protege aquí:
 *  - sin la casilla marcada NO se envía nada (el servidor exige el consentimiento para terminar,
 *    así que dejar pasar el alta sin él produce un callejón al final, no un error temprano);
 *  - el cuerpo lleva `legalVersion`, el CÓDIGO de campaña resuelto y las UTMs;
 *  - un `?oferta=` que no resuelve deja un registro NORMAL: un anuncio caducado nunca puede
 *    impedir que alguien se dé de alta.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestCode = vi.fn()
const verify = vi.fn()
vi.mock('@/services/auth.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/auth.service')>()),
  requestEmailCode: (...args: unknown[]) => requestCode(...args),
  verifyEmailCode: (...args: unknown[]) => verify(...args),
}))
vi.mock('@/lib/posthog', () => ({track: vi.fn(), startSessionReplay: vi.fn(), stopSessionReplay: vi.fn()}))
const navigate = vi.fn()
const trackSignup = vi.fn()
const resolveLaunchCampaignCode = vi.fn()

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ finishSignIn: async () => true, isLoading: false }) }))
vi.mock('react-router-dom', () => ({ useLocation: () => window.location, useNavigate: () => navigate, Link: () => null }))
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanOffer: () => ({ estado: 'sinDato' }) }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ refetchQueries: vi.fn() }) }))
vi.mock('@/lib/gtag', () => ({ trackSignup: (...a: unknown[]) => trackSignup(...a) }))
vi.mock('@/services/launchOffer.service', () => ({
  resolveLaunchCampaignCode: (...a: unknown[]) => resolveLaunchCampaignCode(...a),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => (typeof o?.defaultValue === 'string' ? o.defaultValue : k) }),
  Trans: ({ defaults }: { defaults?: string }) => <span>{defaults ?? ''}</span>,
}))
vi.mock('@/components/layouts/SetupWizardLayout', () => ({
  SetupWizardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import SignupWizard from '../SignupWizard'
import { ACQUISITION_STORAGE_KEY } from '@/lib/acquisition'
import { LEGAL_DOCS_VERSION } from '@/config/legal'

function sembrarAtribucion(offerParam: string | null, utm: Record<string, string> = {}, referrer: string | null = null) {
  const datos = new Map<string, string>()
  if (offerParam || Object.keys(utm).length || referrer) {
    datos.set(ACQUISITION_STORAGE_KEY, JSON.stringify({ offerParam, utm, referrer, savedAt: new Date().toISOString() }))
  }
  Object.defineProperty(window, 'sessionStorage', {
    value: {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    },
    writable: true,
    configurable: true,
  })
}

/** `/signup?plan=…` con un navegador que sí guarda: el `localStorage` del setup es un simulacro vacío. */
function llegarConLiga(liga: string) {
  const guardado = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => void guardado.set(k, v),
      removeItem: (k: string) => void guardado.delete(k),
    },
    writable: true,
    configurable: true,
  })
  window.history.replaceState(null, '', `/signup?plan=${liga}`)
}

async function llenarYEnviar(marcarCasilla: boolean) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/correo|email/i), 'nuevo@negocio.mx')
  expect(screen.queryByLabelText(/contraseña|password/i)).toBeNull()
  if (marcarCasilla) await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByText('emailCode.send'))
  if (!marcarCasilla) return
  await user.type(await screen.findByLabelText('emailCode.label'), '012345')
  expect(verify).not.toHaveBeenCalled()
  await user.click(screen.getByText('emailCode.verify'))
}

describe('SignupWizard — consentimiento y campaña', () => {
  beforeEach(() => {
    requestCode.mockReset().mockResolvedValue({ challengeId: 'reto' })
    verify.mockReset().mockResolvedValue({ businessCreated: true })
    navigate.mockReset()
    trackSignup.mockReset()
    resolveLaunchCampaignCode.mockReset().mockResolvedValue(null)
    sembrarAtribucion(null)
  })

  it('sin la casilla marcada NO envía el registro', async () => {
    render(<SignupWizard />)
    await llenarYEnviar(false)
    await waitFor(() => expect(screen.getByText(/acepta|accept/i)).toBeInTheDocument())
    expect(requestCode).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
  })

  it('con la casilla marcada manda la VERSIÓN legal, y NO la fecha del día', async () => {
    // El dashboard de producción manda `new Date().toISOString().split('T')[0]`: la fecha de HOY.
    // Se mueve el reloj para que las dos no puedan coincidir por casualidad.
    vi.setSystemTime(new Date('2027-03-04T12:00:00Z'))
    try {
      render(<SignupWizard />)
      await llenarYEnviar(true)
      await waitFor(() => expect(verify).toHaveBeenCalled())
      const cuerpo = verify.mock.calls[0][0].signup
      expect(cuerpo.legalVersion).toBe(LEGAL_DOCS_VERSION)
      expect(cuerpo.legalVersion).not.toBe(new Date().toISOString().split('T')[0])
    } finally {
      vi.setSystemTime(new Date())
      vi.useRealTimers()
    }
  })

  it('manda el CÓDIGO resuelto de la campaña y las UTMs guardadas', async () => {
    sembrarAtribucion('pos-22', { utm_source: 'google', utm_medium: 'cpc' })
    resolveLaunchCampaignCode.mockResolvedValue('POS22')

    render(<SignupWizard />)
    await llenarYEnviar(true)

    await waitFor(() => expect(verify).toHaveBeenCalled())
    expect(resolveLaunchCampaignCode).toHaveBeenCalledWith('pos-22')
    const cuerpo = verify.mock.calls[0][0].signup
    expect(cuerpo.launchCampaignCode).toBe('POS22')
    expect(cuerpo.utm).toEqual({ utm_source: 'google', utm_medium: 'cpc' })
    expect(trackSignup).toHaveBeenCalledWith('email', 'POS22')
  })

  it('un ?oferta= que no resuelve deja un registro NORMAL, sin campaña y sin error', async () => {
    sembrarAtribucion('no-existe')
    resolveLaunchCampaignCode.mockResolvedValue(null)

    render(<SignupWizard />)
    await llenarYEnviar(true)

    await waitFor(() => expect(verify).toHaveBeenCalled())
    const cuerpo = verify.mock.calls[0][0].signup
    expect(cuerpo.launchCampaignCode).toBeUndefined()
    expect(verify.mock.calls[0][0].email).toBe('nuevo@negocio.mx')
    expect(trackSignup).toHaveBeenCalledWith('email', undefined)
  })

  it('si la resolución del código REVIENTA, el alta sigue igual', async () => {
    sembrarAtribucion('pos-22')
    resolveLaunchCampaignCode.mockRejectedValue(new Error('sin red'))

    render(<SignupWizard />)
    await llenarYEnviar(true)

    await waitFor(() => expect(verify).toHaveBeenCalled())
    expect(verify.mock.calls[0][0].signup.launchCampaignCode).toBeUndefined()
  })

  it('manda de qué sitio llegó (`referrer`, sólo el host) como campo propio, junto a `utm`', async () => {
    sembrarAtribucion(null, {}, 'avoqado.io')
    render(<SignupWizard />)
    await llenarYEnviar(true)
    await waitFor(() => expect(verify).toHaveBeenCalled())
    const cuerpo = verify.mock.calls[0][0].signup
    expect(cuerpo.referrer).toBe('avoqado.io')
    expect(cuerpo.utm).toBeUndefined()
  })

  it('sin referrer guardado el cuerpo no lleva el campo', async () => {
    sembrarAtribucion('pos-22', { utm_source: 'google' })
    render(<SignupWizard />)
    await llenarYEnviar(true)
    await waitFor(() => expect(verify).toHaveBeenCalled())
    expect(verify.mock.calls[0][0].signup).not.toHaveProperty('referrer')
  })

  it('sin atribución guardada no se consulta la API pública', async () => {
    render(<SignupWizard />)
    await llenarYEnviar(true)
    await waitFor(() => expect(verify).toHaveBeenCalled())
    expect(resolveLaunchCampaignCode).not.toHaveBeenCalled()
    expect(verify.mock.calls[0][0].signup.utm).toBeUndefined()
    expect(verify.mock.calls[0][0].signup).not.toHaveProperty('ligaDelPlan')
  })

  it('🔴 la liga del anuncio de un plan oculto (`?plan=`) viaja con la cuenta, para terminar el alta en otro aparato', async () => {
    llegarConLiga('Zx_9-aQ4bT7kLm2NpR5sWd')
    render(<SignupWizard />)
    await llenarYEnviar(true)
    await waitFor(() => expect(verify).toHaveBeenCalled())
    expect(verify.mock.calls[0][0].signup.ligaDelPlan).toBe('Zx_9-aQ4bT7kLm2NpR5sWd')
  })
})
