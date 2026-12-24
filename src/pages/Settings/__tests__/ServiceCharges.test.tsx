import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({ listServiceCharges: vi.fn(), createServiceCharge: vi.fn(), updateServiceCharge: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
const permiso = vi.hoisted(() => ({ manage: true }))
vi.mock('@/services/serviceCharge.service', () => svc)
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${Object.values(o).join(' ')}` : k) }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => permiso.manage }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: any) => children }))

import ServiceCharges from '../ServiceCharges'

const descorche = {
  id: 'c1',
  name: 'Descorche',
  type: 'FIXED_AMOUNT',
  value: 250,
  autoApplyMinCovers: null,
  active: true,
  updatedAt: '2026-12-23T18:00:00.000Z',
}
const pintar = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ServiceCharges />
    </QueryClientProvider>,
  )
  await screen.findByText('Descorche')
}
const escribir = (etiqueta: string, value: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value } })
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'form.save' }))

beforeEach(() => {
  vi.clearAllMocks()
  permiso.manage = true
  svc.listServiceCharges.mockResolvedValue([descorche])
  svc.createServiceCharge.mockResolvedValue(descorche)
  svc.updateServiceCharge.mockResolvedValue(descorche)
})

describe('Ajustes › Cobros por servicio', () => {
  it('«Propina 15%» no se manda: dice que la propina va aparte', async () => {
    await pintar()
    fireEvent.click(screen.getByRole('button', { name: 'newButton' }))
    escribir('form.name', 'Propina 15%')
    escribir('form.percent', '15')
    guardar()
    expect(await screen.findByText('form.nameIsTip')).toBeInTheDocument()
    expect(svc.createServiceCharge).not.toHaveBeenCalled()
  })

  it('avisa que dos que se ponen solos se suman, y no cuenta al que se edita ni al apagado', async () => {
    const grupo = { ...descorche, id: 'c2', name: 'Grupo', type: 'PERCENTAGE', value: 10, autoApplyMinCovers: 6 }
    const apagado = { ...grupo, id: 'c3', name: 'Viejo', active: false }
    svc.listServiceCharges.mockResolvedValue([descorche, grupo, apagado])
    await pintar()
    fireEvent.click(screen.getByRole('button', { name: 'newButton' }))
    expect(screen.queryByText(/form\.stacks/)).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'form.auto' }))
    expect(screen.getByText('form.stacks «Grupo»')).toBeInTheDocument()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(await screen.findByRole('button', { name: 'list.edit Grupo' }))
    expect(screen.queryByText(/form\.stacks/)).toBeNull()
  })

  it('da de alta un % que se pone solo desde 8 personas; dos toques seguidos mandan uno', async () => {
    await pintar()
    fireEvent.click(screen.getByRole('button', { name: 'newButton' }))
    escribir('form.name', ' Grupos ')
    escribir('form.percent', '12')
    fireEvent.click(screen.getByRole('switch', { name: 'form.auto' }))
    expect(screen.getByText('form.consent')).toBeInTheDocument()
    escribir('form.covers', '8')
    guardar()
    guardar()
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'toast.created' }))
    expect(svc.createServiceCharge).toHaveBeenCalledTimes(1)
    expect(svc.createServiceCharge).toHaveBeenCalledWith('v1', { name: 'Grupos', type: 'PERCENTAGE', value: 12, autoApplyMinCovers: 8 })
  })

  it.each([
    ['101', 'form.percentInvalid'],
    ['0', 'form.percentInvalid'],
    ['12,5', 'form.percentInvalid'],
    ['0.5', 'form.percentInvalid'],
    ['', 'form.percentInvalid'],
    ['diez', 'form.percentInvalid'],
  ])('un %% de «%s» no se manda y lo dice en el campo', async (valor, texto) => {
    await pintar()
    fireEvent.click(screen.getByRole('button', { name: 'newButton' }))
    escribir('form.name', 'X')
    escribir('form.percent', valor)
    guardar()
    expect(screen.getByRole('alert')).toHaveTextContent(texto)
    expect(svc.createServiceCharge).not.toHaveBeenCalled()
  })

  it('editar manda lo que se vio y avisa que las cuentas que ya lo traen no cambian', async () => {
    await pintar()
    fireEvent.click(screen.getByRole('button', { name: /^list.edit/ }))
    expect(screen.getByText('form.keepsOld')).toBeInTheDocument()
    escribir('form.amount', '300')
    guardar()
    await waitFor(() =>
      expect(svc.updateServiceCharge).toHaveBeenCalledWith(
        'v1',
        'c1',
        expect.objectContaining({ value: 300, expectedUpdatedAt: descorche.updatedAt }),
      ),
    )
  })

  it('si alguien más lo cambió, cierra y recarga; con un nombre repetido conserva lo escrito', async () => {
    svc.updateServiceCharge.mockRejectedValueOnce({ response: { data: { message: 'Alguien más', code: 'SERVICE_CHARGE_CHANGED' } } })
    await pintar()
    fireEvent.click(screen.getByRole('button', { name: /^list.edit/ }))
    guardar()
    await waitFor(() => expect(screen.queryByLabelText('form.name')).not.toBeInTheDocument())
    expect(svc.listServiceCharges.mock.calls.length).toBeGreaterThan(1)

    svc.createServiceCharge.mockRejectedValueOnce({ response: { data: { message: 'Ya tienes', code: 'CONFLICT' } } })
    fireEvent.click(await screen.findByRole('button', { name: 'newButton' }))
    escribir('form.name', 'Descorche')
    escribir('form.percent', '10')
    guardar()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Ya tienes' })))
    expect(screen.getByLabelText('form.name')).toHaveValue('Descorche')
  })

  it('sin respuesta del servidor no dice que falló: pide revisar la lista', async () => {
    svc.updateServiceCharge.mockRejectedValueOnce(new Error('Network Error'))
    await pintar()
    fireEvent.click(screen.getByRole('switch', { name: /^list.toggle/ }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'toast.unconfirmed', description: 'toast.unconfirmedHint' })))
    expect(svc.updateServiceCharge).toHaveBeenCalledWith('v1', 'c1', { active: false, expectedUpdatedAt: descorche.updatedAt })
  })

  it('quien sólo puede ver no tiene botones', async () => {
    permiso.manage = false
    await pintar()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })
})
