// Planes libres D2-4: «Empezar mi prueba gratis» de un plan nuevo. La llave se guarda antes de la red y se reusa en el reintento; dos
// toques son una sola petición; cada rechazo del SERVIDOR lleva a su salida (Codex D2 plan r1 #9, r2 #6).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { olvidarLigaDelPlan } from '@/lib/ligaDelPlan'
import { setupService } from '@/services/setup.service'
import { EmpezarPruebaLocal } from '../EmpezarPruebaLocal'
import type { PlanNuevo } from '../planesDelAlta'

vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/setup.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (key: string, params: Record<string, unknown> = {}) => {
        const plural = typeof params.count === 'number' ? lookup(`${key}_${params.count === 1 ? 'one' : 'other'}`) : undefined
        return String(plural ?? lookup(key) ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name]))
      },
    }),
  }
})
vi.mock('@/services/setup.service', () => ({ setupService: { startLocalTrial: vi.fn() } }))
vi.mock('@/lib/ligaDelPlan', () => ({ olvidarLigaDelPlan: vi.fn() }))

const BASICO = {
  id: 'BASICO_2',
  displayName: 'Básico',
  rango: 1,
  features: [],
  usuarios: 3,
  monthly: { netCents: 49900, grossCents: 57884 },
  annual: null,
  requiresCard: false,
  trialDays: 30,
  camino: 'PRUEBA_LOCAL',
} as PlanNuevo

const errorHttp = (status: number, code?: string, message?: string) =>
  Object.assign(new Error('http'), { response: { status, data: { code, message } } })

function abrir(over: Partial<Parameters<typeof EmpezarPruebaLocal>[0]> = {}) {
  const props = {
    organizationId: 'org_1',
    plan: BASICO,
    onCerrar: vi.fn(),
    onEmpezada: vi.fn(),
    onOfertaCambio: vi.fn(),
    onAltaCambio: vi.fn(),
    ...over,
  }
  render(<EmpezarPruebaLocal {...props} />)
  return props
}
const boton = () => screen.getByRole('button', { name: 'Empezar mi prueba gratis' })

describe('EmpezarPruebaLocal (planes libres D2-4)', () => {
  let data: Map<string, string>
  beforeEach(() => {
    vi.clearAllMocks()
    data = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
        removeItem: (key: string) => data.delete(key),
      },
    })
    vi.mocked(setupService.startLocalTrial).mockResolvedValue({
      yaExistia: false,
      prueba: { id: 'c1', planId: 'BASICO_2', startsAt: '2026-12-20T00:00:00Z', endsAt: '2027-01-19T00:00:00Z' },
    })
  })

  it('dice el plan, los días sin tarjeta y los 3 días para pagar', () => {
    abrir()
    expect(screen.getByText('Empieza tu prueba de Básico')).toBeInTheDocument()
    expect(screen.getByText('30 días gratis, sin tarjeta')).toBeInTheDocument()
    expect(screen.getByText(/Al terminar tu prueba tienes 3 días para pagar/)).toBeInTheDocument()
  })

  it('🔴 guarda la llave ANTES de mandar, dos toques son UNA petición, y al quedar se olvidan la llave y la liga', async () => {
    let llaveAlMandar: string | undefined
    let soltar!: (v: never) => void
    vi.mocked(setupService.startLocalTrial).mockImplementation(async () => {
      llaveAlMandar = data.get('avq_prueba_local_v1:org_1')
      return new Promise(r => (soltar = r))
    })
    const props = abrir({ ligaToken: 'tok' })
    fireEvent.click(boton())
    fireEvent.click(boton())
    await waitFor(() => expect(setupService.startLocalTrial).toHaveBeenCalledTimes(1))
    const enviado = vi.mocked(setupService.startLocalTrial).mock.calls[0][1]
    // Codex D2 código r3 #5: el idioma de la pantalla, como «Entrar a Avoqado» (el SERVIDOR cierra el alta y manda la bienvenida).
    expect(enviado).toMatchObject({ planId: 'BASICO_2', ligaToken: 'tok', language: 'es' })
    expect(JSON.parse(llaveAlMandar!)).toEqual({ planId: 'BASICO_2', clientKey: enviado.clientKey })
    await act(async () => soltar({} as never))
    await waitFor(() => expect(props.onEmpezada).toHaveBeenCalledTimes(1))
    expect(data.has('avq_prueba_local_v1:org_1')).toBe(false)
    expect(olvidarLigaDelPlan).toHaveBeenCalled()
  })

  it('🔴 red caída: lo dice y el reintento usa la MISMA llave', async () => {
    vi.mocked(setupService.startLocalTrial).mockRejectedValueOnce(new Error('Network Error'))
    const props = abrir()
    fireEvent.click(boton())
    expect(await screen.findByText('No pudimos empezar tu prueba. Vuelve a intentarlo.')).toBeInTheDocument()
    fireEvent.click(boton())
    await waitFor(() => expect(props.onEmpezada).toHaveBeenCalled())
    const [primera, segunda] = vi.mocked(setupService.startLocalTrial).mock.calls.map(c => c[1].clientKey)
    expect(segunda).toBe(primera)
  })

  it.each(['PLAN_FUERA_DE_VENTA', 'PLAN_SIN_PRUEBA_LOCAL', 'PLANES_LIBRES_APAGADO'])(
    '🔴 r1 #9: %s → la oferta cambió (relee y avisa) y la llave se olvida',
    async code => {
      vi.mocked(setupService.startLocalTrial).mockRejectedValue(errorHttp(409, code, 'Ese plan ya no está a la venta.'))
      const props = abrir()
      fireEvent.click(boton())
      await waitFor(() => expect(props.onOfertaCambio).toHaveBeenCalledWith('Ese plan ya no está a la venta.'))
      expect(data.has('avq_prueba_local_v1:org_1')).toBe(false)
    },
  )

  it.each(['ONBOARDING_ALREADY_COMPLETED', 'PLAN_YA_ACTIVO', 'ONBOARDING_YA_PAGADA', 'PLAN_ACTIVATION_IN_PROGRESS'])(
    '🔴 r2 #6: %s → el asistente relee y decide la pantalla con lo del SERVIDOR',
    async code => {
      vi.mocked(setupService.startLocalTrial).mockRejectedValue(errorHttp(409, code, 'Tu alta ya terminó.'))
      const props = abrir()
      fireEvent.click(boton())
      await waitFor(() => expect(props.onAltaCambio).toHaveBeenCalledTimes(1))
      expect(screen.getByText('Tu alta ya terminó.')).toBeInTheDocument()
    },
  )

  // Codex D2 código r1 #3: una compra de «Tu plan» sin terminar (otro aparato) frena la prueba; se relee el progreso para que el alta
  // enseñe esa compra con «Retomar el pago», y la llave se conserva.
  it('🔴 HYBRID_ACTIVATION_PENDING → su mensaje, el asistente relee el progreso y se conserva la llave', async () => {
    vi.mocked(setupService.startLocalTrial).mockRejectedValue(
      errorHttp(409, 'HYBRID_ACTIVATION_PENDING', 'Tienes una compra sin confirmar. Retoma el mismo intento antes de terminar.'),
    )
    const props = abrir()
    fireEvent.click(boton())
    await waitFor(() => expect(props.onAltaCambio).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Tienes una compra sin confirmar. Retoma el mismo intento antes de terminar.')).toBeInTheDocument()
    expect(data.has('avq_prueba_local_v1:org_1')).toBe(true)
  })

  it('un 409 que se resuelve solo (cobro en curso): su mensaje, el botón vuelve y se conserva la llave', async () => {
    vi.mocked(setupService.startLocalTrial).mockRejectedValue(errorHttp(409, 'COBRO_EN_CURSO', 'Hay un cobro en curso.'))
    abrir()
    fireEvent.click(boton())
    expect(await screen.findByText('Hay un cobro en curso.')).toBeInTheDocument()
    expect(boton()).not.toBeDisabled()
    expect(data.has('avq_prueba_local_v1:org_1')).toBe(true)
  })
})
