import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

// «Mi perfil»: el PIN sólo viaja si la persona lo cambió; quien trae un PIN histórico de 8 debe poder cambiar su teléfono.

const patch = vi.fn()
vi.mock('@/api', () => ({ __esModule: true, default: { patch: (...a: any[]) => patch(...a), get: vi.fn() } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/v1' }) }))
const sesion = vi.hoisted(() => ({ role: 'CASHIER', sucursal: {} as Record<string, unknown>, configs: [] as unknown[] }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      email: 'ana@example.com',
      firstName: 'Ana',
      lastName: 'López',
      phone: '5511111111',
      role: sesion.role,
      venues: [{ id: 'v1', pin: '12345678', ...sesion.sucursal }],
    },
  }),
}))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => ({ configs: sesion.configs, getDisplayName: (r: string) => `puestos:${r}` }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: () => '', formatDateTime: () => '' }) }))
vi.mock('@/services/googleCalendar.service', () => ({ default: { listConnections: vi.fn().mockResolvedValue({ connections: [] }) } }))
vi.mock('@/services/supportWhatsapp.service', () => ({ getSupportStatus: vi.fn().mockResolvedValue({}) }))
vi.mock('@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard', () => ({ GoogleCalendarConnectionCard: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))

import ProfileSettings from '../ProfileSettings'

const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ProfileSettings />
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('Mi perfil: PIN', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    patch.mockResolvedValue({ data: {} })
  })

  it('con un PIN guardado de 8, cambiar sólo el teléfono no manda pin ni da error de PIN', async () => {
    montar()
    const tel = await screen.findByDisplayValue('5511111111')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5522222222')
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(patch).toHaveBeenCalled())
    const cuerpo = patch.mock.calls[0][1]
    expect(cuerpo.phone).toBe('5522222222')
    expect('pin' in cuerpo).toBe(false)
  })

  it('cambiar el PIN a 1234567 sí lo manda', async () => {
    montar()
    const pin = await screen.findByDisplayValue('12345678')
    await userEvent.clear(pin)
    await userEvent.type(pin, '1234567')
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(patch).toHaveBeenCalled())
    expect(patch.mock.calls[0][1].pin).toBe('1234567')
  })

  it('pegar «1234-567890» manda los 10 dígitos (el guion no cuenta para el tope)', async () => {
    montar()
    const pin = (await screen.findByDisplayValue('12345678')) as HTMLInputElement
    await userEvent.clear(pin)
    await userEvent.paste('1234-567890')
    expect(pin.value).toBe('1234567890')
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(patch).toHaveBeenCalled())
    expect(patch.mock.calls[0][1].pin).toBe('1234567890')
  })

  // hz:4c6cc82a:D9: «Cancelar» regresaba al PIN con que se abrió la pantalla, y el siguiente «Guardar» lo volvía a mandar (o lo borraba).
  it.each([
    ['tenía PIN', '4444'],
    ['no tenía PIN', ''],
  ])('%s: tras guardar otro, «Cancelar» recupera el guardado y cambiar el teléfono no lo toca', async (_caso, deAntes) => {
    sesion.sucursal = { pin: deAntes }
    patch.mockImplementation(async (_url: string, cuerpo: any) => {
      if ('pin' in cuerpo) sesion.sucursal = { pin: cuerpo.pin }
      return { data: {} }
    })
    montar()
    const pin = document.querySelector<HTMLInputElement>('input[name="pin"]')!
    const guardar = () => userEvent.click(screen.getByRole('button', { name: 'common:save' }))
    await userEvent.clear(pin)
    await userEvent.type(pin, '5555')
    await guardar()
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'common:cancel' })).toBeEnabled())

    await userEvent.clear(pin)
    await userEvent.type(pin, '6666')
    await userEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    expect(pin.value).toBe('5555')

    const tel = screen.getByDisplayValue('5511111111')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5522222222')
    await guardar()
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
    expect(patch.mock.calls[1][1]).toMatchObject({ phone: '5522222222' })
    expect('pin' in patch.mock.calls[1][1]).toBe(false)
    sesion.sucursal = {}
  })

  it('un teléfono vacío no se manda: tras guardar, la pantalla y «Cancelar» enseñan el que sigue guardado', async () => {
    montar()
    const tel = (await screen.findByDisplayValue('5511111111')) as HTMLInputElement
    const nombre = screen.getByDisplayValue('Ana')
    await userEvent.clear(tel)
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Anita')
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(patch.mock.calls[0][1]).toEqual({ id: 'u1', firstName: 'Anita', lastName: 'López', email: 'ana@example.com' })
    await waitFor(() => expect(tel.value).toBe('5511111111'))

    await userEvent.type(tel, '9')
    await userEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    expect(tel.value).toBe('5511111111')
    expect(screen.getByDisplayValue('Anita')).toBeInTheDocument()
  })

  it('guardar un PIN y regresar al anterior antes de que se actualice la sesión sí lo manda', async () => {
    sesion.sucursal = { pin: '4444' } // y se queda así: la sesión todavía no se entera del cambio
    montar()
    const pin = await screen.findByDisplayValue('4444')
    for (const nuevo of ['5555', '4444']) {
      await userEvent.clear(pin)
      await userEvent.type(pin, nuevo)
      await userEvent.click(screen.getByRole('button', { name: 'common:save' }))
      await waitFor(() => expect(patch.mock.lastCall?.[1].pin).toBe(nuevo))
      await waitFor(() => expect(screen.getByRole('button', { name: 'common:cancel' })).toBeEnabled())
    }
    sesion.sucursal = {}
  })
})

describe('Mi perfil: el puesto (hz:99e19f75:D11)', () => {
  const CONFIGS = [{ role: 'OWNER' }]
  it.each([
    [
      'sin permiso para ver los puestos, el nombre que trae la sesión',
      'CASHIER',
      { role: 'CASHIER', roleDisplayName: 'Recepcionista' },
      [],
      'Recepcionista',
    ],
    ['si la sesión no trae nombre, el de su giro', 'CASHIER', { role: 'CASHIER' }, [], 'puestos:CASHIER'],
    ['🔴 con otro puesto en otra sucursal, el de ésta', 'CASHIER', { role: 'WAITER', roleDisplayName: 'Especialista' }, [], 'Especialista'],
    [
      '🔴 dueña en otro negocio y cajera aquí, el de aquí',
      'OWNER',
      { role: 'CASHIER', roleDisplayName: 'Recepcionista' },
      [],
      'Recepcionista',
    ],
    [
      '🔴 dueña sin ficha aquí (la sesión trae el genérico), el de «Roles y permisos»',
      'OWNER',
      { role: 'OWNER', roleDisplayName: 'Propietario' },
      CONFIGS,
      'puestos:OWNER',
    ],
    ['SUPERADMIN conserva el suyo', 'SUPERADMIN', { role: 'OWNER', roleDisplayName: 'Propietario' }, [], 'puestos:SUPERADMIN'],
  ])('%s', async (_, role, sucursal, configs, dice) => {
    Object.assign(sesion, { role, sucursal, configs })
    montar()
    expect(await screen.findByText(dice)).toBeInTheDocument()
    expect(screen.queryByText(role)).not.toBeInTheDocument()
  })
})
