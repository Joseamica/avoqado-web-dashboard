/**
 * «Generar pólizas» (hz:7dc9092c:D14): antes no mandaba mes y el servidor generaba siempre el mes en curso de Ciudad de México; un
 * mes anterior reabierto no se podía volver a generar. Ahora el contador elige el mes, y el de fábrica es el actual en la zona de la
 * SUCURSAL (30-nov 23:00 en Tijuana ya es diciembre en CDMX).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import Journal from '../Journal'
import en from '@/locales/en/reports.json'
import es from '@/locales/es/reports.json'

const m = vi.hoisted(() => ({
  post: vi.fn(),
  toast: vi.fn(),
  t: (k: string, o?: string | { defaultValue?: string; period?: string }) =>
    typeof o === 'string' ? o : o?.period ? `${k}:${o.period}` : (o?.defaultValue ?? k),
  timezone: 'America/Tijuana',
}))

vi.mock('@/api', () => {
  const get = () => Promise.resolve({ data: { needsFiscalSetup: false, rfc: 'XAXX010101000', entries: [] } })
  return { default: { get, post: m.post, put: m.post, patch: m.post, delete: m.post } }
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: m.timezone } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/accounting/PeriodLockCard', () => ({ PeriodLockCard: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

const pantalla = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <Journal />
      </MemoryRouter>
    </QueryClientProvider>,
  )

const generadoCon = () => {
  const [url, , config] = m.post.mock.lastCall as [string, unknown, { params: Record<string, string> }]
  expect(url).toBe('/api/v1/dashboard/venues/v1/accounting/generate-policies')
  return config.params
}

beforeEach(() => {
  // 2026-12-01 07:00 UTC = 30-nov 23:00 en Tijuana = 1-dic 01:00 en Ciudad de México. Sólo la fecha es falsa.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T07:00:00Z') })
  m.timezone = 'America/Tijuana'
  m.toast.mockReset()
  m.post.mockReset().mockResolvedValue({
    data: { needsFiscalSetup: false, missingMappings: [], period: null, candidates: 0, posted: 0, alreadyPosted: 0, skipped: 0 },
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('🔴 sin tocar nada genera el mes actual de la SUCURSAL (noviembre en Tijuana), y lo manda', async () => {
  pantalla()
  const mes = await screen.findByLabelText('journal.generatePeriod')
  expect(mes).toHaveValue('2026-11')
  fireEvent.click(screen.getByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.post).toHaveBeenCalledTimes(1))
  expect(generadoCon()).toEqual({ period: '2026-11' })
})

it('🔴 el contador elige un mes anterior (reabierto) y se genera ESE mes', async () => {
  pantalla()
  fireEvent.change(await screen.findByLabelText('journal.generatePeriod'), { target: { value: '2026-10' } })
  fireEvent.click(screen.getByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.post).toHaveBeenCalledTimes(1))
  expect(generadoCon()).toEqual({ period: '2026-10' })
})

it('sin mes elegido (campo borrado) el botón no genera nada', async () => {
  pantalla()
  fireEvent.change(await screen.findByLabelText('journal.generatePeriod'), { target: { value: '' } })
  expect(screen.getByRole('button', { name: 'journal.generate' })).toBeDisabled()
})

it('🔴 pestaña abierta de un mes al otro: sin tocar el campo genera el mes NUEVO, no el de cuando se abrió (Codex r1 #3)', async () => {
  pantalla()
  expect(await screen.findByLabelText('journal.generatePeriod')).toHaveValue('2026-11')
  vi.setSystemTime(new Date('2026-12-01T09:00:00Z')) // 1-dic 01:00 en Tijuana, sin que la pantalla se vuelva a pintar
  fireEvent.click(screen.getByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.post).toHaveBeenCalledTimes(1))
  expect(generadoCon()).toEqual({ period: '2026-12' })
})

it('🔴 mes cerrado: el aviso sale en el idioma del panel con el mes, no el texto del servidor (Codex r1 #4)', async () => {
  m.post.mockReset().mockRejectedValue({
    response: { data: { code: 'CONTABILIDAD_PERIODO_CERRADO', message: 'El periodo 2026-10 está cerrado. Reábrelo…' } },
  })
  pantalla()
  fireEvent.change(await screen.findByLabelText('journal.generatePeriod'), { target: { value: '2026-10' } })
  fireEvent.click(screen.getByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(m.toast).toHaveBeenCalledWith({
    title: 'journal.toast.generateError',
    description: 'journal.toast.generatePeriodClosed:2026-10',
    variant: 'destructive',
  })
})

it('otro error del servidor: se sigue mostrando su mensaje', async () => {
  m.post.mockReset().mockRejectedValue({ response: { data: { message: 'Faltan datos fiscales' } } })
  pantalla()
  fireEvent.click(await screen.findByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(m.toast.mock.lastCall?.[0]).toMatchObject({ description: 'Faltan datos fiscales', variant: 'destructive' })
})

it('zona guardada inválida («GMT-6», altas viejas): cae a Ciudad de México sin tronar', async () => {
  m.timezone = 'GMT-6'
  pantalla()
  expect(await screen.findByLabelText('journal.generatePeriod')).toHaveValue('2026-12')
})

it('🔴 D16: pedidos cancelados sin anular por una cuenta inactiva: el aviso dice cuántos, qué cuenta reactivar y que vuelva a generar', async () => {
  m.post.mockReset().mockResolvedValue({
    data: {
      needsFiscalSetup: false,
      missingMappings: [],
      period: '2026-11',
      candidates: 0,
      posted: 1,
      alreadyPosted: 0,
      skipped: 0,
      espejosPendientesPorCuentaInactiva: { pendientes: 2, cuentas: ['205.06 Propinas', '401.01 Ventas'] },
    },
  })
  const tOriginal = m.t
  // Este caso enseña los parámetros con que se pide el texto (cuántos y qué cuentas).
  m.t = ((k: string, o?: string | Record<string, unknown>) =>
    o && typeof o === 'object' && 'cuentas' in o ? `${k}:${JSON.stringify(o)}` : tOriginal(k, o as string)) as typeof m.t
  try {
    pantalla()
    fireEvent.click(await screen.findByRole('button', { name: 'journal.generate' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(m.toast.mock.lastCall?.[0].description).toBe(
      `journal.toast.generateInactiveAccount:${JSON.stringify({ count: 2, cuentas: '205.06 Propinas, 401.01 Ventas' })}`,
    )
    // El catálogo de cuentas no tiene botón para reactivarla: el texto pide a soporte, no manda a buscarlo.
    for (const idioma of [es, en]) {
      const texto = idioma.journal.toast.generateInactiveAccount
      expect(texto).toMatch(/soporte|support/)
      expect(texto).not.toMatch(/catálogo|chart of accounts/i)
    }
  } finally {
    m.t = tOriginal
  }
})

it('sin pedidos pendientes de anular, el aviso de siempre no cambia (sin descripción)', async () => {
  pantalla()
  fireEvent.click(await screen.findByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(m.toast.mock.lastCall?.[0]).toEqual({ title: 'journal.toast.generateNone', description: undefined })
})
