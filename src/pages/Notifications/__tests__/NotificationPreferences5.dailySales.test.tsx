import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({ getPreferences: vi.fn(), updatePreferences: vi.fn(), updateManyPreferences: vi.fn() }))
const acceso = vi.hoisted(() => ({ role: 'OWNER' as string | null }))
vi.mock('@/services/notification.service', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/notification.service')>()
  return {
    ...actual,
    getPreferences: (...a: unknown[]) => svc.getPreferences(...a),
    updatePreferences: (...a: unknown[]) => svc.updatePreferences(...a),
    updateManyPreferences: (...a: unknown[]) => svc.updateManyPreferences(...a),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue || k, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: acceso.role }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

import NotificationPreferences5 from '../NotificationPreferences5'

const TIPO = 'DAILY_SALES_SUMMARY'
/** La fila que contesta el SERVIDOR cuando la persona nunca ha guardado nada: ya resuelta y sin `id`. */
const prendida = { type: TIPO, enabled: true, channels: ['EMAIL'] }

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NotificationPreferences5 />
    </QueryClientProvider>,
  )
const buscar = (texto: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value: texto } })
const abrir = async () => fireEvent.click(await screen.findByRole('button', { name: /categories\.reports/ }))
const fila = () => screen.getByText(`types.${TIPO}`).closest('div[class*="px-4"]') as HTMLElement
/** El interruptor general de «Correo»: el segundo de los dos de arriba (el primero del documento es el de anuncios). */
const generalCorreo = () =>
  within(screen.getByText('channelNames.EMAIL', { selector: 'span' }).parentElement as HTMLElement).getByRole('switch')
/** Confirma la ventana del interruptor general y devuelve lo que se mandó del resumen diario. */
const cambiarGeneral = async (confirmar: 'disable' | 'enable', llamada: number) => {
  await waitFor(() => expect(generalCorreo()).toBeEnabled())
  fireEvent.click(generalCorreo())
  fireEvent.click(await screen.findByRole('button', { name: confirmar }))
  await waitFor(() => expect(svc.updateManyPreferences).toHaveBeenCalledTimes(llamada))
  return svc.updateManyPreferences.mock.calls[llamada - 1][0].find((c: { type: string }) => c.type === TIPO)
}

beforeEach(() => {
  acceso.role = 'OWNER'
  svc.getPreferences.mockReset().mockResolvedValue([prendida])
  svc.updatePreferences.mockReset().mockResolvedValue(undefined)
  svc.updateManyPreferences.mockReset().mockResolvedValue(undefined)
})

describe('preferencias — resumen diario de ventas (llega en la mañana, sólo por correo)', () => {
  it.each(['OWNER', 'ADMIN'])('%s: la fila prendida del SERVIDOR (sin id) sale prendida y sin botón de Web', async role => {
    acceso.role = role
    pintar()
    await abrir()

    expect(within(fila()).getByRole('switch')).toBeChecked()
    expect(within(fila()).getByRole('button', { name: /channelNames\.EMAIL/ })).toBeInTheDocument()
    expect(within(fila()).queryByRole('button', { name: /channelNames\.IN_APP/ })).toBeNull()
  })

  it('apagarlo manda { type, enabled: false } una vez', async () => {
    pintar()
    await abrir()
    fireEvent.click(within(fila()).getByRole('switch'))

    await waitFor(() => expect(svc.updatePreferences).toHaveBeenCalledWith({ type: TIPO, enabled: false }, 'v1'))
    expect(svc.updatePreferences).toHaveBeenCalledTimes(1)
  })

  it('apagar y volver a prender «Correo» para todo lo incluye las dos veces', async () => {
    // Un SERVIDOR con memoria: guarda cada lote y lo devuelve en la siguiente lectura (si no, los demás avisos
    // volverían a su default con correo y el interruptor general nunca quedaría apagado).
    const filas = new Map<string, object>([[TIPO, prendida]])
    svc.getPreferences.mockImplementation(async () => [...filas.values()])
    svc.updateManyPreferences.mockImplementation(async (cambios: { type: string; channels: string[] }[]) => {
      for (const c of cambios) filas.set(c.type, { enabled: true, ...filas.get(c.type), ...c })
    })
    pintar()
    await abrir()

    expect(await cambiarGeneral('disable', 1)).toEqual({ type: TIPO, channels: [] })
    expect(await cambiarGeneral('enable', 2)).toEqual({ type: TIPO, channels: ['EMAIL'] })
  })

  it('un gerente no lo ve: ni en la lista, ni al buscar, ni lo toca el interruptor general', async () => {
    acceso.role = 'MANAGER'
    pintar()
    await abrir()

    expect(screen.queryByText(`types.${TIPO}`)).toBeNull()
    expect(screen.getByText('types.EXPORT_READY')).toBeInTheDocument()
    expect((await cambiarGeneral('disable', 1)) ?? null).toBeNull()

    buscar('reports')
    expect(screen.getByText('types.EXPORT_READY')).toBeInTheDocument()
    expect(screen.queryByText(`types.${TIPO}`)).toBeNull()
  })

  it('el dueño sí lo encuentra al buscar', async () => {
    pintar()
    await screen.findByRole('searchbox')
    buscar('reports')

    expect(screen.getByText(`types.${TIPO}`)).toBeInTheDocument()
  })

  it('sin saber el puesto (cargando o falló el acceso), apagar «Correo» para todo también lo apaga', async () => {
    acceso.role = null
    pintar()
    await abrir()

    expect(await cambiarGeneral('disable', 1)).toEqual({ type: TIPO, channels: [] })
  })

  it('sin fila (SERVIDOR anterior) sale apagado', async () => {
    svc.getPreferences.mockResolvedValue([])
    pintar()
    await abrir()

    expect(within(fila()).getByRole('switch')).not.toBeChecked()
  })
})
