// «Volver a activarlas» (hz:4f44541a:D13): volver a un plan de pago ya no prende a nadie solo. El aviso dice quién está apagado,
// manda SÓLO a quienes enseña y caben, y un doble clic no manda dos veces. Textos reales de es/team.json.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeatStatus } from '@/services/features.service'
import { SeatCapSuspendedNotice } from '../components/SeatCapSuspendedNotice'

const m = vi.hoisted(() => ({ reactivar: vi.fn(), toast: vi.fn() }))

vi.mock('react-i18next', async () => {
  const team = (await import('@/locales/es/team.json')).default as Record<string, unknown>
  const buscar = (k: string) => k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown> | undefined)?.[p], team)
  const t = (k: string, o: Record<string, unknown> = {}) => {
    const plural = typeof o.count === 'number' ? buscar(`${k}_${o.count === 1 ? 'one' : 'other'}`) : undefined
    const v = (plural ?? buscar(k)) as string | undefined
    return (v ?? k).replace(/\{\{(\w+)\}\}/g, (_, n: string) => String(o[n] ?? ''))
  }
  return { useTranslation: () => ({ t }) }
})
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/services/features.service', () => ({ reactivateSeatCapSuspended: (...a: unknown[]) => m.reactivar(...a) }))

const persona = (id: string, firstName: string) => ({ id, firstName, lastName: 'Ruiz', role: 'WAITER', since: '2026-12-01T18:00:00.000Z' })
const estado = (
  cap: number | null,
  current: number,
  people = [persona('sv-ana', 'Ana'), persona('sv-beto', 'Beto')],
  total = people.length,
) => ({ cap, current, allowed: cap === null || current < cap, exempt: false, suspendedByCap: { total, people } }) as SeatStatus

function pintar(seatStatus: SeatStatus | undefined, onUpgrade = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <SeatCapSuspendedNotice venueId="v1" seatStatus={seatStatus} onUpgrade={onUpgrade} onRestored={() => {}} />
    </QueryClientProvider>,
  )
  return { onUpgrade }
}

beforeEach(() => {
  m.reactivar.mockReset()
  m.toast.mockReset()
})

describe('SeatCapSuspendedNotice', () => {
  it('sin nadie apagado (o con un SERVIDOR que no manda la lista) no enseña nada', () => {
    pintar({ cap: null, current: 1, allowed: true, exempt: false })
    pintar(estado(null, 1, [], 0))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('con plan de pago dice quiénes son y manda a las dos', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana', 'sv-beto'], cap: null, remaining: 0 })
    pintar(estado(null, 1))

    expect(screen.getByText('2 personas están apagadas por el límite de tu plan')).toBeInTheDocument()
    expect(screen.getByText('Ana Ruiz, Beto Ruiz')).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activarlas' })))

    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-ana', 'sv-beto'])
    expect(m.toast).toHaveBeenCalledWith({ title: 'Volvieron 2 personas' })
  })

  it('con un solo lugar manda sólo a la que se apagó al último y lo dice antes', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], cap: 2, remaining: 1 })
    pintar(estado(2, 1))

    expect(screen.getByText(/Tu plan tiene lugar para 1/)).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activar a 1' })))

    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-ana'])
  })

  it('con el plan lleno no ofrece activar: lleva a mejorar el plan', () => {
    const { onUpgrade } = pintar(estado(2, 2))
    expect(screen.queryByRole('button', { name: /Volver a activar/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' }))
    expect(onUpgrade).toHaveBeenCalled()
  })

  it('más de 5 personas: enseña 5 nombres y «y N más» con el total real', () => {
    const seis = ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => persona(`sv-${i}`, n))
    pintar(estado(null, 1, seis, 30))
    expect(screen.getByText('30 personas están apagadas por el límite de tu plan')).toBeInTheDocument()
    expect(screen.getByText('A Ruiz, B Ruiz, C Ruiz, D Ruiz, E Ruiz y 25 más')).toBeInTheDocument()
  })

  it('🔴 doble clic: un solo envío', async () => {
    let soltar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (soltar = r)))
    pintar(estado(null, 1))
    const boton = screen.getByRole('button', { name: 'Volver a activarlas' })

    fireEvent.click(boton)
    fireEvent.click(boton)
    await act(async () => soltar({ restored: ['sv-ana', 'sv-beto'], cap: null, remaining: 0 }))

    expect(m.reactivar).toHaveBeenCalledTimes(1)
  })

  it('si alguien no cabe o tiene un puesto mayor, lo dice en vez de «Volvieron 2»', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], cap: null, remaining: 1 })
    pintar(estado(null, 1))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activarlas' })))
    expect(m.toast).toHaveBeenCalledWith({ title: expect.stringContaining('Volvieron 1 de 2') })
  })
})
