import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({
  listTenderTypes: vi.fn(),
  getTenderCommissions: vi.fn(),
  createTenderType: vi.fn(),
  updateTenderType: vi.fn(),
}))
vi.mock('@/services/tenderType.service', () => svc)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
// Radix Select no abre en jsdom: un <select> nativo con las mismas opciones.
vi.mock('@/components/ui/select', async () => {
  const React = await import('react')
  return {
    Select: ({ value, onValueChange, children }: any) =>
      React.createElement('select', { value, onChange: (e: any) => onValueChange(e.target.value) }, children),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }: any) => children,
    SelectItem: ({ value, children }: any) => React.createElement('option', { value }, children),
  }
})

import TenderTypes from '../TenderTypes'

const uberSinForma = {
  id: 't-uber',
  venueId: 'v1',
  name: 'Uber Eats',
  normalizedName: 'uber eats',
  baseMethod: 'OTHER',
  isSystem: false,
  systemKind: null,
  countsAsPhysicalCash: false,
  captureTip: true,
  showOnPos: true,
  posSection: 'MORE',
  displayOrder: 0,
  commissionPercent: null,
  satFormaPago: null,
  linkedOrderSource: null,
  active: true,
  revision: 1,
  createdAt: '',
  updatedAt: '',
}

const abrir = async (boton: string) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <TenderTypes />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: boton }))
  return (await screen.findByRole('option', { name: /^31/ })).closest('select') as HTMLSelectElement
}
const escribir = (name: string) => fireEvent.change(screen.getByLabelText('form.name'), { target: { value: name } })
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'form.save' }))

beforeEach(() => {
  vi.clearAllMocks()
  svc.listTenderTypes.mockResolvedValue([uberSinForma])
  svc.getTenderCommissions.mockResolvedValue({ rows: [], totalGross: 0, totalCommission: 0, totalNet: 0 })
  svc.createTenderType.mockResolvedValue({})
  svc.updateTenderType.mockResolvedValue({})
})

describe('Forma de pago del SAT de una app de pedidos (hz:e1c9f36f:D4)', () => {
  it.each(['Uber Eats', 'rappi', ' DiDi  Food', 'Ráppi'])('al escribir «%s» propone la 31, se ve, y es lo que se guarda', async name => {
    const sat = await abrir('newButton')
    escribir(name)
    expect(sat).toHaveValue('31')
    guardar()
    await waitFor(() => expect(svc.createTenderType).toHaveBeenCalledWith('v1', expect.objectContaining({ satFormaPago: '31' })))
  })

  // Codex r4 #1: «RappiCard» es una tarjeta que el negocio cobra en SU terminal; proponer 31 por el prefijo la facturaba mal.
  it.each(['RappiCard', 'Uber', 'Didi', 'Rappi centro', 'Vale de despensa'])(
    '🔴 «%s» no es exactamente la app: no propone nada',
    async name => {
      const sat = await abrir('newButton')
      escribir('Rappi')
      expect(sat).toHaveValue('31')
      escribir(name)
      expect(sat).toHaveValue('none')
      guardar()
      await waitFor(() => expect(svc.createTenderType).toHaveBeenCalledWith('v1', expect.objectContaining({ satFormaPago: null })))
    },
  )

  // Codex r4 #4: el SERVIDOR quita acentos al reconocer el nombre; aquí no, y «No facturable» se guardaba sin quedarse.
  it('🔴 «Ráppi» se reconoce igual que en el SERVIDOR: no ofrece «No facturable»', async () => {
    svc.listTenderTypes.mockResolvedValue([{ ...uberSinForma, name: 'Ráppi', satFormaPago: '31' }])
    await abrir('form.editTitle')
    expect(screen.queryByRole('option', { name: 'form.satNone' })).toBeNull()
  })

  it('🔴 si entra al cajón de efectivo, o el nombre lo dice, NO propone la 31: son billetes que recibió el negocio', async () => {
    const sat = await abrir('newButton')
    escribir('Rappi efectivo')
    expect(sat).toHaveValue('none')
    escribir('Rappi')
    expect(sat).toHaveValue('31')
    const cajon = screen.getAllByRole('switch')[0] // «Entra al cajón de efectivo» es el primero de los tres
    fireEvent.click(cajon)
    expect(sat).toHaveValue('none')
    fireEvent.click(cajon)
    expect(sat).toHaveValue('31')
  })

  it('lo que elige el dueño manda, aunque siga escribiendo el nombre', async () => {
    const sat = await abrir('newButton')
    escribir('Rappi')
    fireEvent.change(sat, { target: { value: '04' } })
    escribir('Uber Eats')
    expect(sat).toHaveValue('04')
    guardar()
    await waitFor(() => expect(svc.createTenderType).toHaveBeenCalledWith('v1', expect.objectContaining({ satFormaPago: '04' })))
  })

  // El SERVIDOR lee esos tres nombres sin clave como 31: ofrecer «No facturable» sería ofrecer algo que no se queda.
  it('🔴 «Uber Eats» sin clave se ve con 31, no ofrece «No facturable» y guardar otra cosa la manda escrita', async () => {
    const sat = await abrir('form.editTitle')
    expect(sat).toHaveValue('31')
    expect(screen.queryByRole('option', { name: 'form.satNone' })).toBeNull()
    guardar()
    await waitFor(() => expect(svc.updateTenderType).toHaveBeenCalledWith('v1', 't-uber', expect.objectContaining({ satFormaPago: '31' })))
  })

  it('si entra al cajón o tiene otro nombre, «No facturable» sí se ofrece y se queda', async () => {
    svc.listTenderTypes.mockResolvedValue([{ ...uberSinForma, countsAsPhysicalCash: true }])
    const sat = await abrir('form.editTitle')
    expect(sat).toHaveValue('none')
    fireEvent.click(screen.getAllByRole('switch')[0])
    expect(sat).toHaveValue('31')
    escribir('Uber Eats MX')
    expect(sat).toHaveValue('none')
  })

  it('dos toques a «Guardar» en el mismo instante mandan una sola, y tras un rechazo se puede volver a guardar', async () => {
    svc.createTenderType.mockRejectedValueOnce(new Error('sin red'))
    await abrir('newButton')
    escribir('Uber Eats')
    const boton = screen.getByRole('button', { name: 'form.save' })
    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(boton).toBeEnabled())
    expect(svc.createTenderType).toHaveBeenCalledTimes(1)
    guardar()
    await waitFor(() => expect(svc.createTenderType).toHaveBeenCalledTimes(2))
  })

  it('se puede elegir tarjeta de crédito y de débito (la terminal de un banco) y efectivo («Rappi efectivo»)', async () => {
    const sat = await abrir('newButton')
    expect([...sat.options].map(o => o.value)).toEqual(expect.arrayContaining(['01', '04', '28', '31']))
  })
})

it('🔴 al cambiar el nombre, la tabla de comisiones se vuelve a pedir: cada renglón lleva el nombre de hoy (hz:9509ef76:D5)', async () => {
  await abrir('form.editTitle')
  await waitFor(() => expect(svc.getTenderCommissions).toHaveBeenCalledTimes(1))
  escribir('Uber')
  guardar()
  await waitFor(() => expect(svc.getTenderCommissions).toHaveBeenCalledTimes(2))
})
