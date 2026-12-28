/**
 * El asistente corto, montado (§4.1).
 *
 * 🔴 Lo que fija:
 *  - reanuda en la pantalla que corresponde a los DATOS, no a `currentStep`;
 *  - un guardado que falla NO avanza y lo dice (el asistente largo se lo tragaba y el alta moría
 *    al final, sin explicación);
 *  - un `complete` que falla muestra el mensaje del servidor;
 *  - si hay un código de anuncio guardado y el progreso no tiene campaña, se reclama una vez;
 *  - una campaña que no se puede asociar nunca bloquea el alta.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readTrialWelcome, saveTrialWelcome, trialWelcomeKey } from '@/lib/trialWelcome'
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user_1' },
    getVenueBasePath: (v: { slug: string }) => '/venues/' + v.slug,
    getVenueDefaultPage: () => 'home',
  }),
}))

const getProgress = vi.fn()
const saveStep = vi.fn()
const acceptTerms = vi.fn()
const completeSetup = vi.fn()
const attachLaunchCampaign = vi.fn()
const toast = vi.fn()
const navigate = vi.fn()

vi.mock('@/services/setup.service', () => ({
  setupService: {
    getProgress: (...a: unknown[]) => getProgress(...a),
    saveStep: (...a: unknown[]) => saveStep(...a),
    acceptTerms: (...a: unknown[]) => acceptTerms(...a),
    completeSetup: (...a: unknown[]) => completeSetup(...a),
    attachLaunchCampaign: (...a: unknown[]) => attachLaunchCampaign(...a),
    planSetupIntent: vi.fn().mockResolvedValue({ data: { data: { clientSecret: 'seti' } } }),
  },
}))
let ligaGuardada: string | null = null
vi.mock('@/lib/ligaDelPlan', () => ({ leerLigaDelPlan: () => ligaGuardada }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }))
vi.mock('@/lib/posthog', () => ({ track: vi.fn() }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: any) => {
      const base = typeof o?.defaultValue === 'string' ? o.defaultValue : k
      return base.replace(/\{\{(\w+)\}\}/g, (_: string, n: string) => String(o?.[n] ?? ''))
    },
    i18n: { language: 'es' },
  }),
  Trans: ({ defaults }: { defaults?: string }) => <span>{defaults ?? ''}</span>,
}))
vi.mock('@/components/layouts/SetupWizardLayout', () => ({
  SetupWizardLayout: ({ children, wide }: { children: React.ReactNode; wide?: boolean }) => (
    <div data-testid="layout" data-wide={String(!!wide)}>
      {children}
    </div>
  ),
}))
const refrescoDevuelto = vi.hoisted(() => ({ valor: undefined as unknown }))
vi.mock('../steps/OfferStep', () => ({
  OfferStep: ({
    activacionEnCurso,
    onRefreshProgress,
    data,
  }: {
    activacionEnCurso?: boolean
    onRefreshProgress?: (opciones?: { esperarLaQueVa?: boolean }) => void | Promise<void>
    data?: { ligaDelPlan?: string }
  }) => (
    <div data-testid="pantalla-oferta" data-activacion-en-curso={String(!!activacionEnCurso)} data-liga={data?.ligaDelPlan}>
      <button type="button" onClick={() => (refrescoDevuelto.valor = onRefreshProgress?.())}>
        simular-volver-a-comprobar
      </button>
      <button type="button" onClick={() => (refrescoDevuelto.valor = onRefreshProgress?.({ esperarLaQueVa: true }))}>
        simular-sondeo
      </button>
    </div>
  ),
}))
vi.mock('../steps/BusinessTypeStep', () => ({
  BusinessTypeStep: ({ onNext }: { onNext: (d: unknown) => void }) => (
    <button onClick={() => onNext({ businessType: 'CAFE' })}>giro-continuar</button>
  ),
}))

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import ShortSetupWizard from '../ShortSetupWizard'
import { ACQUISITION_STORAGE_KEY } from '@/lib/acquisition'
import { LEGAL_DOCS_VERSION } from '@/config/legal'

function progresoDe(over: Record<string, unknown> = {}) {
  return {
    data: {
      progress: {
        legal: { currentVersion: '2026-09-17', acceptedVersion: '2026-09-17', consentRequired: false },
        v2SetupData: { step2: { businessName: 'Café Testarudo' }, step3: { businessType: 'CAFE' } },
        planActivationStatus: 'NONE',
        launchOffer: null,
        planQuote: null,
        venueId: 'venue_1',
        ...over,
      },
      featureFlags: { shortOnboarding: true },
    },
  }
}

function sembrarAtribucion(offerParam: string | null) {
  const datos = new Map<string, string>()
  if (offerParam) datos.set(ACQUISITION_STORAGE_KEY, JSON.stringify({ offerParam, utm: {}, savedAt: new Date().toISOString() }))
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

function Sesion({ obtener }: { obtener: () => Promise<unknown> }) {
  useQuery({ queryKey: ['status'], queryFn: obtener, staleTime: Infinity })
  return null
}

function pintar(
  venues: object[] = [],
  refrescar?: () => Promise<unknown>,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  client.setQueryData(['status'], { authenticated: true, user: { id: 'user_1', venues } })
  return render(
    <QueryClientProvider client={client}>
      {refrescar && <Sesion obtener={refrescar} />}
      <ShortSetupWizard organizationId="org_1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  getProgress.mockReset().mockResolvedValue(progresoDe())
  saveStep.mockReset().mockResolvedValue({})
  acceptTerms.mockReset().mockResolvedValue({})
  completeSetup.mockReset().mockResolvedValue({})
  attachLaunchCampaign.mockReset().mockResolvedValue({})
  toast.mockReset()
  navigate.mockReset()
  sembrarAtribucion(null)
  ligaGuardada = null
})

describe('ShortSetupWizard — dónde reanuda', () => {
  it('con consentimiento pendiente abre en la casilla', async () => {
    getProgress.mockResolvedValue(progresoDe({ legal: { currentVersion: '2026-09-17', acceptedVersion: null, consentRequired: true } }))
    pintar()
    expect(await screen.findByText(/Antes de empezar/i)).toBeInTheDocument()
  })

  it('sin nombre del negocio abre en «Tu negocio»', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    pintar()
    expect(await screen.findByLabelText(/Nombre del negocio/i)).toBeInTheDocument()
  })

  it('con lo básico capturado abre en la oferta', async () => {
    pintar()
    expect(await screen.findByTestId('pantalla-oferta')).toBeInTheDocument()
  })

  it('planes libres D2: el progreso se pide con la liga guardada (la cotización de un Pro/Premium oculto)', async () => {
    ligaGuardada = 'tok_abc'
    pintar()
    await screen.findByTestId('pantalla-oferta')
    expect(getProgress).toHaveBeenCalledWith('org_1', 'tok_abc')
  })

  it('🔴 en otro aparato, la liga que se guardó con la cuenta (`v2SetupData.hybrid`) llega a «Elige tu plan»', async () => {
    getProgress.mockResolvedValue(
      progresoDe({
        v2SetupData: { step2: { businessName: 'Café' }, step3: { businessType: 'CAFE' }, hybrid: { ligaDelPlan: 'liga_de_la_cuenta' } },
      }),
    )
    pintar()
    expect(await screen.findByTestId('pantalla-oferta')).toHaveAttribute('data-liga', 'liga_de_la_cuenta')
  })

  it('antes del paso de planes la columna es angosta', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    pintar()
    await screen.findByLabelText(/Nombre del negocio/i)
    expect(screen.getByTestId('layout')).toHaveAttribute('data-wide', 'false')
  })

  it('la columna del paso de planes es ancha sin esperar ningún aviso de la pantalla', async () => {
    pintar()
    await screen.findByTestId('pantalla-oferta')
    expect(screen.getByTestId('layout')).toHaveAttribute('data-wide', 'true')
  })

  it('con el plan ya cobrado abre en el cierre', async () => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'ACTIVE' }))
    pintar()
    expect(await screen.findByText(/Todo listo/i)).toBeInTheDocument()
  })

  it('al reanudar, «Todo listo» enseña la modalidad REAL de la prueba que manda GET progress', async () => {
    getProgress.mockResolvedValue(
      progresoDe({
        planActivationStatus: 'ACTIVE',
        planActivation: { status: 'ACTIVE', trialModality: 'ENDS_FREE', trialEndsAt: '2026-12-15T18:00:00.000Z' },
      }),
    )
    pintar()
    expect(await screen.findByText(/Tu prueba de Pro termina el 15 de diciembre sin cobro/)).toBeInTheDocument()
  })
})

describe('ShortSetupWizard — guardados', () => {
  it('🔴 un guardado que FALLA no avanza y lo dice', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    saveStep.mockRejectedValue({ response: { data: { message: 'El servidor dijo que no' } } })

    pintar()
    const campo = await screen.findByLabelText(/Nombre del negocio/i)
    const user = userEvent.setup()
    await user.type(campo, 'Café Testarudo')
    await user.type(screen.getByLabelText(/Teléfono/i), '55 1234 5678')
    await user.click(screen.getByRole('button', { name: /Continuar/i }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'El servidor dijo que no' })))
    expect(await screen.findByLabelText(/Nombre del negocio/i)).toBeInTheDocument()
  })

  it('un guardado que funciona avanza a la pantalla siguiente', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    pintar()
    const campo = await screen.findByLabelText(/Nombre del negocio/i)
    const user = userEvent.setup()
    await user.type(campo, 'Café Testarudo')
    await user.type(screen.getByLabelText(/Teléfono/i), '55 1234 5678')
    await user.click(screen.getByRole('button', { name: /Continuar/i }))

    // Se guarda con la lada (+52 por default), como el resto de los teléfonos del panel.
    await waitFor(() => expect(saveStep).toHaveBeenCalledWith('org_1', 2, { businessName: 'Café Testarudo', phone: '+525512345678' }))
    expect(await screen.findByText('giro-continuar')).toBeInTheDocument()
  })

  it('la lada viene en México (+52) y cambia si pegan un número con otra', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    pintar()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Nombre del negocio/i), 'Café Testarudo')
    expect(screen.getByRole('combobox')).toHaveTextContent('+52')

    // Elegirla en el selector se prueba en el navegador; aquí, el camino de pegar el número completo.
    await user.click(screen.getByLabelText(/Teléfono/i))
    await user.paste('+1 555 123 4567')
    expect(screen.getByRole('combobox')).toHaveTextContent('+1')
    await user.click(screen.getByRole('button', { name: /Continuar/i }))

    await waitFor(() => expect(saveStep).toHaveBeenCalledWith('org_1', 2, { businessName: 'Café Testarudo', phone: '+15551234567' }))
  })

  it('un teléfono sugerido sin lada (de la landing) se guarda con +52', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {}, suggestedBusiness: { name: 'Tacos Lupita', phone: '5512345678' } }))
    pintar()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Continuar/i }))

    await waitFor(() => expect(saveStep).toHaveBeenCalledWith('org_1', 2, { businessName: 'Tacos Lupita', phone: '+525512345678' }))
  })

  // 🔴 Founder, 30-oct: del registro directo sólo llegaba el correo («Nuevo registro directo» y «Empezó el alta» con
  // «Tel: —») y ventas no podía escribirle a quien se atoraba en el plan. El teléfono se pide aquí, no en el registro.
  it('sin teléfono no avanza y lo pide', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    pintar()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Nombre del negocio/i), 'Café Testarudo')
    await user.click(screen.getByRole('button', { name: /Continuar/i }))

    expect(await screen.findByText(/Escribe un teléfono/i)).toBeInTheDocument()
    expect(saveStep).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/Nombre del negocio/i)).toBeInTheDocument()
  })

  it('un teléfono a medias tampoco avanza', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {} }))
    pintar()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Nombre del negocio/i), 'Café Testarudo')
    await user.type(screen.getByLabelText(/Teléfono/i), '5512')
    await user.click(screen.getByRole('button', { name: /Continuar/i }))

    expect(await screen.findByText(/al menos 8 dígitos/i)).toBeInTheDocument()
    expect(saveStep).not.toHaveBeenCalled()
  })

  it('el giro se guarda en el paso 3 — nunca en el 9 ni en el 5', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: { step2: { businessName: 'X' } } }))
    pintar()
    await userEvent.setup().click(await screen.findByText('giro-continuar'))
    await waitFor(() => expect(saveStep).toHaveBeenCalledWith('org_1', 3, { businessType: 'CAFE' }))
  })

  it('el consentimiento manda la VERSIÓN, no la fecha', async () => {
    getProgress.mockResolvedValue(progresoDe({ legal: { currentVersion: '2026-09-17', acceptedVersion: null, consentRequired: true } }))
    pintar()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: /Continuar/i }))
    // Se compara contra la constante declarada, no contra un literal: el literal que estaba aquí
    // era `'2026-09-17'` — una FECHA, que es justo lo que el título dice que NO se manda, y lo que
    // el servidor lee como el marcador legacy del asistente viejo.
    await waitFor(() =>
      expect(acceptTerms).toHaveBeenCalledWith('org_1', {
        termsAccepted: true,
        privacyAccepted: true,
        termsVersion: LEGAL_DOCS_VERSION,
      }),
    )
    // 🔴 Y el título se comprueba de verdad, no solo se afirma en el nombre del test.
    expect(acceptTerms.mock.calls[0][1].termsVersion).not.toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('ShortSetupWizard — cierre', () => {
  const key = trialWelcomeKey('user_1', 'venue_1')
  it.each([
    [{ planActivation: { sinTarjeta: true, tarjetaQueCobrara: null } }, 'new'],
    [{ planActivation: { sinTarjeta: true } }, 'new'],
    [{ pruebaLocal: { planName: 'Básico', endsAt: '2027-12-01', conTarjeta: false } }, 'new'],
    [{ pruebaLocal: { planName: 'Básico', endsAt: '2027-12-01', conTarjeta: true } }, null],
    [{ planActivation: { sinTarjeta: true, tarjetaQueCobrara: { last4: '9876' } } }, null],
    [{ planActivation: { sinTarjeta: false } }, null],
    [{}, null],
  ] as const)('recuerda la bienvenida sólo al terminar la prueba sin tarjeta %j', async (extra, expected) => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'ACTIVE', ...extra }))
    pintar()
    const enter = await screen.findByRole('button', { name: /Entrar a Avoqado/i })
    expect(readTrialWelcome(key)).toBeNull()
    await userEvent.setup().click(enter)
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(readTrialWelcome(key)).toBe(expected)
    expect(readTrialWelcome(trialWelcomeKey('user_2', 'venue_1'))).toBeNull()
    expect(readTrialWelcome(trialWelcomeKey('user_1', 'venue_2'))).toBeNull()
  })

  it.each([
    [{ sinTarjeta: true }, {}, 'new'],
    [{ sinTarjeta: true, tarjetaQueCobrara: { last4: '9876' } }, { sinTarjeta: true }, null],
    [{ trialModality: 'RENEWS_AS_PRO' }, { sinTarjeta: true }, null],
    [{ sinTarjeta: true, tarjetaQueCobrara: null }, { sinTarjeta: true, tarjetaQueCobrara: { last4: '9876' } }, 'new'],
  ] as const)('usa la modalidad y sucursal que confirma el cierre %j', async (final, previa, esperado) => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'ACTIVE', planActivation: previa }))
    completeSetup.mockResolvedValue({ data: { venue: { id: 'venue_final' }, ...final } })
    pintar()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Entrar a Avoqado/i }))
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(readTrialWelcome(key)).toBeNull()
    expect(readTrialWelcome(trialWelcomeKey('user_1', 'venue_final'))).toBe(esperado)
  })

  it('respeta una tarjeta confirmada durante el cierre aunque el cierre la omita', async () => {
    const client = new QueryClient()
    const inicial = { planActivationStatus: 'ACTIVE', planActivation: { sinTarjeta: true } }
    getProgress.mockResolvedValue(progresoDe(inicial))
    completeSetup.mockImplementation(async () => {
      client.setQueryData(
        ['onboarding-progress', 'org_1', null],
        progresoDe({
          ...inicial,
          planActivation: { sinTarjeta: true, tarjetaQueCobrara: { last4: '9876' } },
        }).data,
      )
      return { data: { sinTarjeta: true } }
    })
    pintar([], undefined, client)
    await userEvent.setup().click(await screen.findByRole('button', { name: /Entrar a Avoqado/i }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    expect(readTrialWelcome(key)).toBeNull()
  })

  it('mantiene minimizado el ejemplo al repetir un alta que ya terminó', async () => {
    saveTrialWelcome(key!, 'compact')
    getProgress.mockResolvedValue(progresoDe({ completedAt: '2026-12-27', pruebaLocal: { conTarjeta: false } }))
    pintar()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Entrar a Avoqado/i }))
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(readTrialWelcome(key)).toBe('compact')
  })

  it.each(['renovada', 'fallida', 'inactiva'])('sólo dirige al negocio nuevo con una sesión renovada (%s)', async estado => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'ACTIVE', planActivation: { sinTarjeta: true } }))
    const venues = [
      { id: 'venue_2', slug: 'original', role: 'OWNER' },
      { id: 'venue_1', slug: 'vieja', role: 'OWNER' },
    ]
    pintar(
      venues,
      estado === 'inactiva'
        ? undefined
        : async () => {
            if (estado === 'fallida') throw Error('offline')
            return { authenticated: true, user: { id: 'user_1', venues: [venues[0], { ...venues[1], slug: 'nueva' }] } }
          },
    )
    await userEvent.setup().click(await screen.findByRole('button', { name: /Entrar a Avoqado/i }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(estado === 'renovada' ? '/venues/nueva/home' : '/', { replace: true }))
  })

  it('un complete que falla MUESTRA el mensaje del servidor y no navega', async () => {
    getProgress.mockResolvedValue(
      progresoDe({ planActivationStatus: 'ACTIVE', planActivation: { sinTarjeta: true, tarjetaQueCobrara: null } }),
    )
    completeSetup.mockRejectedValue({ response: { data: { message: 'Acepta los términos para terminar' } } })

    pintar()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Entrar a Avoqado/i }))

    expect(await screen.findByText(/Acepta los términos para terminar/)).toBeInTheDocument()
    expect(readTrialWelcome(key)).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('un complete exitoso entra al dashboard', async () => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'ACTIVE' }))
    pintar()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Entrar a Avoqado/i }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
  })
})

describe('ShortSetupWizard — campaña del anuncio', () => {
  it('con un código guardado y sin campaña en el progreso, lo reclama UNA vez', async () => {
    sembrarAtribucion('pos-22')
    pintar()
    await waitFor(() => expect(attachLaunchCampaign).toHaveBeenCalledWith('org_1', { slug: 'pos-22' }))
    expect(attachLaunchCampaign).toHaveBeenCalledTimes(1)
  })

  it('si el progreso YA tiene campaña no se vuelve a reclamar', async () => {
    sembrarAtribucion('pos-22')
    getProgress.mockResolvedValue(progresoDe({ launchCampaignId: 'lc_1' }))
    pintar()
    await screen.findByTestId('pantalla-oferta')
    expect(attachLaunchCampaign).not.toHaveBeenCalled()
  })

  it('sin código guardado no se llama al endpoint', async () => {
    pintar()
    await screen.findByTestId('pantalla-oferta')
    expect(attachLaunchCampaign).not.toHaveBeenCalled()
  })

  it('🔴 un reclamo que REVIENTA no bloquea el alta', async () => {
    sembrarAtribucion('pos-22')
    attachLaunchCampaign.mockRejectedValue(new Error('500'))
    pintar()
    expect(await screen.findByTestId('pantalla-oferta')).toBeInTheDocument()
  })
})

describe('🔴 Codex ronda 10 — recargar con un cobro sin cerrar', () => {
  it('la oferta llega BLOQUEADA y, cuando el servidor lo da por activo, el alta avanza sola', async () => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'IN_PROGRESS' }))
    pintar()
    const oferta = await screen.findByTestId('pantalla-oferta')
    expect(oferta).toHaveAttribute('data-activacion-en-curso', 'true')

    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'ACTIVE' }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'simular-volver-a-comprobar' }))
    await waitFor(() => expect(screen.queryByTestId('pantalla-oferta')).not.toBeInTheDocument())
  })

  it('🔴 Codex R12: el refresco devuelve su PROMESA — «Volver a comprobar» se apaga hasta que llega el progreso', async () => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'IN_PROGRESS' }))
    pintar()
    await screen.findByTestId('pantalla-oferta')

    await userEvent.setup().click(screen.getByRole('button', { name: 'simular-volver-a-comprobar' }))
    expect(typeof (refrescoDevuelto.valor as Promise<void> | undefined)?.then).toBe('function')
    await refrescoDevuelto.valor
  })

  // Codex D2 código r5 #3 y r7 #3: el recuadro de la compra pide releer el progreso cada vuelta (5 s); una relectura que tarda más no se
  // cancela con la siguiente (su respuesta llega y cuenta) y no se pide otra encima.
  it('🔴 el sondeo del recuadro relee mientras la anterior no contesta y NO la cancela: se espera a esa misma respuesta', async () => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'IN_PROGRESS' }))
    pintar()
    await screen.findByTestId('pantalla-oferta')
    let contestar!: (v: unknown) => void
    let senal: AbortSignal | undefined
    getProgress.mockReset().mockImplementation((_org: string, _liga: unknown, opciones?: { signal?: AbortSignal }) => {
      senal = opciones?.signal
      return new Promise(r => (contestar = r))
    })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'simular-sondeo' }))
    await user.click(screen.getByRole('button', { name: 'simular-sondeo' }))
    await user.click(screen.getByRole('button', { name: 'simular-sondeo' }))
    expect(getProgress).toHaveBeenCalledTimes(1)
    expect(senal?.aborted ?? false).toBe(false)

    contestar(progresoDe({ planActivationStatus: 'ACTIVE' }))
    await waitFor(() => expect(screen.queryByTestId('pantalla-oferta')).not.toBeInTheDocument())
  })

  it('🔴 después de escribir (la prueba empezó, el cobro cerró), relee de nuevo: una lectura que salió ANTES no decide (Codex r8 #2)', async () => {
    getProgress.mockResolvedValue(progresoDe({ planActivationStatus: 'IN_PROGRESS' }))
    pintar()
    await screen.findByTestId('pantalla-oferta')
    const pendientes: { contestar: (v: unknown) => void }[] = []
    getProgress.mockReset().mockImplementation(() => new Promise(r => pendientes.push({ contestar: r })))
    const user = userEvent.setup()
    // Una lectura sale ANTES de la escritura (el sondeo, o volver a la pestaña) y todavía no contesta.
    await user.click(screen.getByRole('button', { name: 'simular-sondeo' }))
    expect(pendientes).toHaveLength(1)
    // El SERVIDOR ya terminó el alta; la pantalla pide el progreso.
    await user.click(screen.getByRole('button', { name: 'simular-volver-a-comprobar' }))
    await waitFor(() => expect(pendientes).toHaveLength(2))

    // La de antes contesta con lo de antes: no decide. La nueva sí.
    pendientes[0].contestar(progresoDe({ planActivationStatus: 'IN_PROGRESS' }))
    pendientes[1].contestar(progresoDe({ planActivationStatus: 'ACTIVE' }))
    await waitFor(() => expect(screen.queryByTestId('pantalla-oferta')).not.toBeInTheDocument())
  })

  it('sin cobro abierto, la oferta NO llega bloqueada (regresión)', async () => {
    pintar()
    expect(await screen.findByTestId('pantalla-oferta')).toHaveAttribute('data-activacion-en-curso', 'false')
  })
})

describe('ShortSetupWizard — lo que ya escribió en la landing (27-oct)', () => {
  it('«Tu negocio» llega con el nombre y el WhatsApp del formulario, no en blanco', async () => {
    getProgress.mockResolvedValue(progresoDe({ v2SetupData: {}, suggestedBusiness: { name: 'Tacos Lupita', phone: '5512345678' } }))
    pintar()
    expect(await screen.findByLabelText(/Nombre del negocio/i)).toHaveValue('Tacos Lupita')
    expect(screen.getByLabelText(/Teléfono/i)).toHaveValue('5512345678')
  })

  it('lo que ya guardó en el alta gana sobre la sugerencia', async () => {
    getProgress.mockResolvedValue(
      progresoDe({ v2SetupData: { step2: { phone: '5599999999' } }, suggestedBusiness: { name: 'Tacos Lupita', phone: '5512345678' } }),
    )
    pintar()
    expect(await screen.findByLabelText(/Nombre del negocio/i)).toHaveValue('Tacos Lupita')
    expect(screen.getByLabelText(/Teléfono/i)).toHaveValue('5599999999')
  })
})
