// hz:dffff673:D9 · Codex código r5 #3: guardó 10, se perdió la respuesta, corrigió a 20, y al saberse que el 10 sí había llegado el campo volvía a 10.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PerdidasCard, RetencionCard } from './Isr'

const m = vi.hoisted(() => ({
  contesta: undefined as unknown as { bien: () => void; mal: (e: unknown) => void },
  avisos: [] as any[],
  guardado: 0,
}))
const servicio = vi.hoisted(() => (leer: string, guardar: string, campo: string) => async (original: () => Promise<object>) => ({
  ...(await original()),
  [leer]: async () => ({ [campo]: m.guardado, hasEntry: true }),
  [guardar]: (_v: string, x: Record<string, number>) =>
    new Promise<void>((bien, mal) => (m.contesta = { bien: () => bien(void (m.guardado = x[campo])), mal })),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: any) => void m.avisos.push(a) }) }))
vi.mock('@/services/fiscal/salesRetention.service', servicio('getSalesRetention', 'setSalesRetention', 'isrRetenidoCents'))
vi.mock('@/services/fiscal/fiscalLoss.service', servicio('getFiscalLoss', 'setFiscalLoss', 'pendingCents'))

beforeEach(() => {
  m.avisos = []
  m.guardado = 0
})

describe.each([
  ['retención', <RetencionCard key="r" period="2026-12" enabled />, 'isr.retencion', 'isrLabel'],
  ['pérdidas', <PerdidasCard key="p" enabled />, 'isr.perdidas', 'saldoLabel'],
] as const)('%s, mientras se guarda', (_nombre, tarjeta, textos, etiqueta) => {
  const guardarDiez = async () => {
    render(<QueryClientProvider client={new QueryClient()}>{tarjeta}</QueryClientProvider>)
    const campo = screen.getByLabelText(`${textos}.${etiqueta}`)
    await waitFor(() => expect(campo).toBeEnabled())
    fireEvent.change(campo, { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: `${textos}.save` }))
    await screen.findByRole('button', { name: `${textos}.saving` })
    return campo
  }

  it('🔴 no se puede escribir encima; al terminar queda lo guardado y se puede corregir', async () => {
    const campo = await guardarDiez()
    expect(campo).toBeDisabled()
    expect(screen.getByLabelText(`${textos}.noteLabel`)).toBeDisabled()
    await act(async () => m.contesta.bien())
    await waitFor(() => expect(campo).toBeEnabled())
    expect(campo).toHaveValue(10)
  })

  it('si no se supo, dice eso y no «No se pudo guardar»', async () => {
    await guardarDiez()
    const message = 'No pudimos confirmar si se guardó.'
    await act(async () => m.contesta.mal({ response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message } } }))
    await waitFor(() => expect(m.avisos).toEqual([{ title: message, variant: 'destructive' }]))
  })
})
