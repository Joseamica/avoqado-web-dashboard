/**
 * hz:0adff0ce:D9 — la DUEÑA apagaba «Disponible» al CREAR un servicio o una clase y el panel no lo mandaba: nacía activo y se podía
 * reservar y vender. Y al crearlo desde «Crear cita» o «Agendar clase», uno apagado no debe quedar elegido: esas pantallas sólo
 * ofrecen activos, así que quedaría puesto sin que se vea.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ServiceFormDialog } from '../ServiceFormDialog'

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k }))
vi.mock('@/api', () => ({ default: { get: m.get, post: m.post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/n' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/components/ui/full-screen-modal', () => ({
  useIsInsideFullScreenModal: () => false,
  FullScreenModal: ({ children, actions }: { children: ReactNode; actions: ReactNode }) => (
    <div>
      {actions}
      {children}
    </div>
  ),
}))
vi.mock('@/components/search-combobox', () => ({
  SearchCombobox: ({
    items,
    onSelect,
  }: {
    items: { id: string; label: string }[]
    onSelect: (i: { id: string; label: string }) => void
  }) => (
    <>
      {items.map(i => (
        <button key={i.id} type="button" onClick={() => onSelect(i)}>
          {i.label}
        </button>
      ))}
    </>
  ),
}))

vi.setConfig({ testTimeout: 30_000 })

async function crear(serviceType: 'APPOINTMENTS_SERVICE' | 'CLASS', apagar: boolean, otros: Record<string, string> = {}, seGuarda = true) {
  const onSuccess = vi.fn()
  const onOpenChange = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ServiceFormDialog open onOpenChange={onOpenChange} mode="create" serviceType={serviceType} onSuccess={onSuccess} />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Servicios' }, { timeout: 15_000 }))
  fireEvent.change(document.querySelector('input#name')!, { target: { value: 'Corte' } })
  fireEvent.change(document.querySelector('input#price')!, { target: { value: '250' } })
  for (const [campo, value] of Object.entries(otros)) fireEvent.change(document.querySelector(`input#${campo}`)!, { target: { value } })
  // «Disponible» es el interruptor de la tarjeta que dice «Activo» / «Inactivo».
  const disponible = screen.getByText('services.filters.active').closest('.rounded-lg')!.querySelector('[role=switch]')!
  if (apagar) fireEvent.click(disponible)
  fireEvent.click(screen.getByRole('button', { name: 'create' }))
  if (seGuarda) await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  return { mandado: m.post.mock.calls[0]?.[1].product.active, onSuccess }
}

describe('Crear servicio: «Disponible» viaja en el alta', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.get.mockImplementation((url: string) =>
      Promise.resolve({ data: /categor/i.test(url) ? [{ id: 'cat1', name: 'Servicios', active: true }] : [] }),
    )
    m.post.mockResolvedValue({ data: { success: true, data: { productId: 'nuevo' } } })
  })

  it.each(['APPOINTMENTS_SERVICE', 'CLASS'] as const)('%s apagado: se manda inactivo y no queda elegido', async tipo => {
    const { mandado, onSuccess } = await crear(tipo, true)
    expect(mandado).toBe(false)
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it.each(['APPOINTMENTS_SERVICE', 'CLASS'] as const)('%s sin tocarlo: se manda activo y queda elegido', async tipo => {
    const { mandado, onSuccess } = await crear(tipo, false)
    expect(mandado).toBe(true)
    // La cita nace con 60 min escritos; la clase no lleva duración.
    expect(onSuccess).toHaveBeenCalledWith('nuevo', tipo === 'CLASS' ? undefined : 60)
  })
  it('una cita con duración la avisa a quien abrió la ventana (hz:0adff0ce:D11)', async () => {
    const { onSuccess } = await crear('APPOINTMENTS_SERVICE', false, { duration: '90' })
    expect(onSuccess).toHaveBeenCalledWith('nuevo', 90)
  })

  it.each([
    ['bufferAfterMin', 'services.form.bufferAfterInteger'],
    ['duration', 'services.form.durationInteger'],
  ])('%s con decimales dice qué está mal y no se manda', async (campo, aviso) => {
    await crear('APPOINTMENTS_SERVICE', false, { [campo]: '7.5' }, false)
    await screen.findByText(aviso)
    expect(m.post).not.toHaveBeenCalled()
  })
})
