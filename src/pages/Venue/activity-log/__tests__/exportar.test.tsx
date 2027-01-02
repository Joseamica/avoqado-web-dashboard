/** «Exportar» en la bitácora: el archivo se lee igual que la pantalla (hz:a42a8345:D2). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import VenueActivityLog from '@/pages/Venue/VenueActivityLog'
import { renglonesDelExcel } from '@/pages/Venue/activity-log/bitacoraExcel'
import { tituloDe } from '@/pages/Venue/activity-log/formatActivity'
import type { VenueActivityLogEntry } from '@/services/venueActivity.service'

const m = vi.hoisted(() => ({ get: vi.fn(), excel: vi.fn(), toast: vi.fn(), total: 1 }))
vi.mock('@/api', async original => ({ ...(await original<object>()), default: { get: m.get } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Centro' } }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: async () => ({ data: [] }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/utils/export', () => ({ exportToExcel: m.excel, generateFilename: (a: string, b: string) => `${a}-${b}` }))

const CLIENTA = 'cmclienta0000000000000001'
const CUENTA = 'cmcuenta00000000000000001'
const renglon = (cambios: Partial<VenueActivityLogEntry> = {}): VenueActivityLogEntry => ({
  id: 'log1',
  action: 'CUSTOMER_UPDATED',
  entity: 'Customer',
  entityId: CLIENTA,
  data: { customerIds: [CLIENTA] },
  ipAddress: null,
  createdAt: '2027-01-01T05:30:00Z',
  staff: { id: 's1', firstName: 'Ana', lastName: 'Prueba' },
  venueName: 'Centro',
  ...cambios,
})
const armar = (log: VenueActivityLogEntry, personas: Record<string, string> = {}) => {
  const t = i18n.getFixedT('es', 'organization') as never
  return renglonesDelExcel(
    [log],
    personas,
    t,
    'America/Mexico_City',
    iso => `<${iso}>`,
    iso => `dia(${iso})`,
  )[0]
}

beforeEach(async () => {
  await i18n.changeLanguage('es')
  m.total = 1
  m.toast.mockReset()
  m.excel.mockReset().mockResolvedValue(undefined)
  m.get.mockReset().mockImplementation(async (url: string) => ({
    data: {
      data: url.endsWith('/actions')
        ? ['CUSTOMER_UPDATED']
        : {
            logs: m.total ? [renglon()] : [],
            personas: { [CLIENTA]: 'Lupita Prueba' },
            pagination: { page: 1, pageSize: 25, total: m.total, totalPages: 1 },
          },
    },
  }))
})

describe('renglonesDelExcel', () => {
  it('🔴 dice la acción, la clienta y el detalle en español y con nombres; la hora es la del negocio', () => {
    const fila = armar(renglon(), { [CLIENTA]: 'Lupita Prueba' })
    expect(Object.keys(fila)).toEqual(['Cuándo', 'Quién', 'Acción', 'Sobre qué', 'Cuál', 'Detalles'])
    expect(fila).toMatchObject({
      Cuándo: '2026-12-31 23:30:00',
      Quién: 'Ana Prueba',
      Acción: 'Cliente actualizado',
      'Sobre qué': 'Cliente',
      Cuál: 'Lupita Prueba',
    })
    expect(fila.Detalles).toContain('Lupita Prueba')
    expect(JSON.stringify(fila)).not.toMatch(/CUSTOMER_UPDATED|customerIds|cmclienta/)
  })

  it('el día en que quedaron de pagar un encargo se lee como fecha', () => {
    const entregado = { action: 'WORK_ORDER_DELIVERED', entity: 'WorkOrder', data: { amount: 3000, dueOn: '2027-01-06' } }
    expect(armar(renglon(entregado)).Detalles).toBe('Monto: $3,000.00 | Queda de pagar el: dia(2027-01-06)')
  })

  it('lo que no tiene nombre lleva su código completo, no cortado: en un archivo no hay dónde pasar el ratón', () => {
    expect(armar(renglon({ entity: 'Order', entityId: CUENTA, data: null }))).toMatchObject({ Cuál: CUENTA, Detalles: '' })
  })

  it('el dinero de un encargo se lee con la misma frase que en pantalla', () => {
    const abono = renglon({ action: 'WORK_ORDER_PAYMENT_ADDED', entity: 'WorkOrder', data: { amount: 500, method: 'CASH' } })
    expect(armar(abono).Acción).toBe(tituloDe(abono, i18n.getFixedT('es', 'organization') as never))
    expect(armar(abono).Acción).toContain('$500.00')
  })

  it('sin persona dice «Sistema», y una contraseña nunca sale', () => {
    const fila = armar(renglon({ staff: null, data: { password: 'abc123' } }))
    expect(fila.Quién).toBe('Sistema')
    expect(JSON.stringify(fila)).not.toContain('abc123')
  })

  it('un detalle enorme no rompe el archivo: Excel admite 32,767 letras por celda', () => {
    const { Detalles } = armar(renglon({ data: { nota: 'x'.repeat(40_000) } }))
    expect(Detalles.length).toBeLessThanOrEqual(32_767)
    expect(Detalles.endsWith('…')).toBe(true)
  })
})

describe('el botón «Exportar»', () => {
  const abrir = (busqueda = '') =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/venues/centro/settings/activity-log${busqueda}`]}>
          <VenueActivityLog />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  const boton = () => screen.findByRole('button', { name: /^Exportar$/ })
  const listo = async () => {
    await waitFor(async () => expect(await boton()).toBeEnabled())
    return boton()
  }

  it('baja lo que está filtrado en pantalla, con el nombre del negocio', async () => {
    abrir('?dia=2026-12-31&persona=s1')
    await userEvent.click(await listo())
    await waitFor(() => expect(m.excel).toHaveBeenCalledTimes(1))
    const [filas, archivo] = m.excel.mock.calls[0]
    expect(filas).toEqual([expect.objectContaining({ Acción: 'Cliente actualizado', Cuál: 'Lupita Prueba' })])
    expect(archivo).toBe('Registro de actividad-Centro')
    const url = String(m.get.mock.calls.map(([u]) => u).pop())
    expect(Object.fromEntries(new URLSearchParams(url.split('?')[1]))).toEqual({
      page: '1',
      pageSize: '100',
      staffId: 's1',
      businessDay: '2026-12-31',
    })
  })

  it('sin movimientos, el botón está apagado', async () => {
    m.total = 0
    abrir()
    await screen.findByText('No se ha registrado actividad aún')
    expect(await boton()).toBeDisabled()
  })

  it('mientras baja dice cuántos lleva y no deja pedirlo dos veces', async () => {
    abrir()
    const b = await listo()
    let suelta: () => void = () => {}
    m.excel.mockReturnValue(new Promise<void>(r => (suelta = r)))
    await userEvent.dblClick(b)
    const ocupado = await screen.findByRole('button', { name: 'Preparando 1 de 1…' })
    expect(ocupado).toBeDisabled()
    await waitFor(() => expect(m.excel).toHaveBeenCalledTimes(1))
    suelta()
    expect(await boton()).toBeEnabled()
    expect(m.excel).toHaveBeenCalledTimes(1)
  })

  it('si son demasiados, dice cuántos son y qué hacer, y no baja nada', async () => {
    m.total = 45_000
    abrir()
    await userEvent.click(await listo())
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
    expect(m.toast.mock.calls[0][0]).toMatchObject({
      title: 'Son demasiados movimientos para un archivo',
      description: 'Hay 45,000 y caben 20,000. Elige menos días en «Fecha» y vuelve a exportar.',
      variant: 'destructive',
    })
    expect(m.excel).not.toHaveBeenCalled()
  })

  it('si falla, lo dice y se puede repetir', async () => {
    abrir()
    const b = await listo()
    m.excel.mockRejectedValueOnce(new Error('x'))
    await userEvent.click(b)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'No se pudo exportar. Inténtalo otra vez.', variant: 'destructive' }))
    expect(await boton()).toBeEnabled()
  })
})
