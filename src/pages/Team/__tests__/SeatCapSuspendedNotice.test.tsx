// «Volver a activarlas» (hz:4f44541a:D13): volver a un plan de pago ya no prende a nadie solo. El aviso dice quién está apagado,
// manda SÓLO a quienes enseña y caben, y un doble clic no manda dos veces. Textos reales de es/team.json.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeatStatus } from '@/services/features.service'
import { SeatCapSuspendedNotice } from '../components/SeatCapSuspendedNotice'

const m = vi.hoisted(() => ({
  reactivar: vi.fn(),
  toast: vi.fn(),
  access: { role: 'OWNER', permisos: ['teams:update', 'billing:read', 'billing:subscriptions:read', 'billing:subscriptions:manage'] },
}))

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
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: m.access.role, can: (p: string) => m.access.permisos.includes(p) }),
}))
vi.mock('@/services/features.service', () => ({ reactivateSeatCapSuspended: (...a: unknown[]) => m.reactivar(...a) }))

const persona = (id: string, firstName: string, role = 'WAITER') => ({
  id,
  firstName,
  lastName: 'Ruiz',
  role,
  since: '2026-12-01T18:00:00.000Z',
})
const ana = persona('sv-ana', 'Ana')
const beto = persona('sv-beto', 'Beto')
/**
 * `wouldRestore` y `withinReach` son lo que el SERVIDOR calcula con el lugar y el puesto de quien mira; por omisión, vuelven
 * todas y todas están a su alcance.
 */
const estado = (
  cap: number | null,
  current: number,
  people = [ana, beto],
  wouldRestore: typeof people | undefined = people,
  total = people.length,
  withinReach: number | undefined = total,
) =>
  ({
    cap,
    current,
    allowed: cap === null || current < cap,
    exempt: false,
    suspendedByCap: { total, people, wouldRestore, withinReach },
  }) as SeatStatus

function pintar(seatStatus: SeatStatus | undefined, onUpgrade = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const arbol = (estadoNuevo: SeatStatus | undefined) => (
    <QueryClientProvider client={qc}>
      <SeatCapSuspendedNotice venueId="v1" seatStatus={estadoNuevo} onUpgrade={onUpgrade} onRestored={() => {}} />
    </QueryClientProvider>
  )
  const { rerender } = render(arbol(seatStatus))
  return { onUpgrade, repintar: (estadoNuevo: SeatStatus) => rerender(arbol(estadoNuevo)) }
}

beforeEach(() => {
  m.reactivar.mockReset()
  m.toast.mockReset()
  m.access = { role: 'OWNER', permisos: ['teams:update', 'billing:read', 'billing:subscriptions:read', 'billing:subscriptions:manage'] }
})

describe('SeatCapSuspendedNotice', () => {
  it('sin nadie apagado (o con un SERVIDOR que no manda la lista) no enseña nada', () => {
    pintar({ cap: null, current: 1, allowed: true, exempt: false })
    pintar(estado(null, 1, [], [], 0))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('con plan de pago nombra a quiénes vuelven y manda a esas dos', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana', 'sv-beto'], cap: null, remaining: 0 })
    pintar(estado(null, 1))

    expect(screen.getByText('2 personas están apagadas por el límite de tu plan')).toBeInTheDocument()
    expect(screen.getByText('Volverán: Ana Ruiz, Beto Ruiz.')).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activarlas' })))

    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-ana', 'sv-beto'])
    expect(m.toast).toHaveBeenCalledWith({ title: 'Volvieron 2 personas' })
  })

  it('con un solo lugar nombra a la que vuelve, dice por qué la otra no, y manda sólo a ella', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], cap: 2, remaining: 1 })
    pintar(estado(2, 1, [ana, beto], [ana]))

    expect(screen.getByText('Volverán: Ana Ruiz.')).toBeInTheDocument()
    expect(screen.getByText(/1 más se queda apagada: ya no cabe en tu plan/)).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activar a 1' })))

    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-ana'])
  })

  it('🔴 seis que vuelven: nombra a las seis y manda exactamente esas seis (Codex c3 #1)', async () => {
    const seis = ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => persona(`sv-${i}`, n))
    m.reactivar.mockResolvedValue({ restored: seis.map(p => p.id), cap: null, remaining: 0 })
    pintar(estado(null, 1, seis))

    expect(screen.getByText('Volverán: A Ruiz, B Ruiz, C Ruiz, D Ruiz, E Ruiz, F Ruiz.')).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activarlas' })))
    expect(m.reactivar).toHaveBeenCalledWith(
      'v1',
      seis.map(p => p.id),
    )
  })

  it('🔴 un gerente con un lugar: vuelve la mesera que el SERVIDOR le da, no la administradora (Codex c3 #8)', async () => {
    m.access = { role: 'MANAGER', permisos: ['teams:update'] }
    const admin = persona('sv-admin', 'Alma', 'ADMIN')
    const mesera = persona('sv-mesera', 'Mía')
    m.reactivar.mockResolvedValue({ restored: ['sv-mesera'], cap: 2, remaining: 1 })
    pintar(estado(2, 1, [admin, mesera], [mesera], 2, 1))

    expect(screen.getByText('Volverán: Mía Ruiz.')).toBeInTheDocument()
    expect(screen.getByText(/1 más se queda apagada: tiene un puesto mayor al tuyo/)).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activar a 1' })))
    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-mesera'])
  })

  it('con lugar pero todas con un puesto mayor: lo dice y no ofrece botón', () => {
    m.access = { role: 'MANAGER', permisos: ['teams:update'] }
    pintar(estado(null, 1, [persona('sv-admin', 'Alma', 'ADMIN')], []))
    expect(
      screen.getByText(/Tiene un puesto mayor al tuyo: pídele a quien administra el negocio que la vuelva a activar/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('con el plan lleno, quien ve Facturación va a mejorar el plan', () => {
    const { onUpgrade } = pintar(estado(2, 2, [ana, beto], []))
    expect(screen.queryByRole('button', { name: /Volver a activar/ })).toBeNull()
    expect(screen.getByText('Ana Ruiz, Beto Ruiz')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' }))
    expect(onUpgrade).toHaveBeenCalled()
  })

  it('🔴 con el plan lleno, un gerente sin Facturación no ve un botón que lo rebotaría: le dice a quién pedirlo (Codex c3 #8)', () => {
    m.access = { role: 'MANAGER', permisos: ['teams:update'] }
    pintar(estado(2, 2, [ana, beto], []))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/pídele a quien administra el plan que lo mejore/)).toBeInTheDocument()
  })

  it('🔴 21 apagadas y lugar de sobra: vuelven 20 y la otra «en otro toque», no «tiene un puesto mayor» (Codex c4 #2)', () => {
    const veinte = Array.from({ length: 20 }, (_, i) => persona(`sv-${i}`, `P${i}`))
    pintar(estado(null, 1, veinte, veinte, 21, 21))
    expect(screen.getByText(/vuelve a tocar el botón para activar a 1 más/)).toBeInTheDocument()
    expect(screen.queryByText(/puesto mayor/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Volver a activar a 20' })).toBeInTheDocument()
  })

  it('🔴 25 apagadas y 22 lugares: vuelven 20, «las otras 2» en otro toque y 3 ya no caben (Codex c5 #4)', () => {
    const veinte = Array.from({ length: 20 }, (_, i) => persona(`sv-${i}`, `P${i}`))
    pintar(estado(24, 2, veinte, veinte, 25, 25))
    expect(screen.getByText(/vuelve a tocar el botón para activar a las otras 2\./)).toBeInTheDocument()
    expect(screen.getByText(/3 más se quedan apagadas: ya no caben en tu plan/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver a activar a 20' })).toBeInTheDocument()
  })

  it('🔴 con un SERVIDOR que todavía no dice a quiénes (sin `wouldRestore`): nombra sin inventar la razón (Codex c4 #2)', () => {
    pintar({ cap: null, current: 1, allowed: true, exempt: false, suspendedByCap: { total: 2, people: [ana, beto] } } as SeatStatus)
    expect(screen.getByText('Ana Ruiz, Beto Ruiz')).toBeInTheDocument()
    expect(screen.queryByText(/puesto mayor/)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('🔴 con el plan lleno, quien ve Facturación pero no Suscripciones no ve «Mejora tu plan» (Codex c4 #3)', () => {
    m.access = { role: 'ADMIN', permisos: ['teams:update', 'billing:read'] }
    pintar(estado(2, 2, [ana, beto], []))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/pídele a quien administra el plan que lo mejore/)).toBeInTheDocument()
  })

  it('🔴 con el plan lleno, quien ve Suscripciones pero no puede cambiar el plan no ve «Mejora tu plan» (Codex c5 #6)', () => {
    m.access = { role: 'ADMIN', permisos: ['teams:update', 'billing:read', 'billing:subscriptions:read'] }
    pintar(estado(2, 2, [ana, beto], []))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/pídele a quien administra el plan que lo mejore/)).toBeInTheDocument()
  })

  it('más de 5 sin lugar: enseña 5 nombres y «y N más» con el total real', () => {
    const seis = ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => persona(`sv-${i}`, n))
    pintar(estado(2, 2, seis, [], 30))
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

  it('🔴 doble clic con un lugar: el segundo toque no cae en «Mejora tu plan», que aparece en el mismo sitio (visto en el navegador)', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], cap: 2, remaining: 1 })
    const { onUpgrade, repintar } = pintar(estado(2, 1, [ana, beto], [ana]))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activar a 1' })))

    // El cupo se vuelve a leer: ya está lleno y en el mismo lugar sale «Mejora tu plan».
    repintar(estado(2, 2, [beto], []))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' })))
    expect(onUpgrade).not.toHaveBeenCalled()

    // Pasado el rato del doble clic, un toque a propósito sí lleva a mejorar el plan.
    await act(async () => new Promise(r => setTimeout(r, 600)))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' })))
    expect(onUpgrade).toHaveBeenCalledTimes(1)
  })

  it('si al escribir alguien ya no cabe, lo dice en vez de «Volvieron 2»', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], cap: null, remaining: 1 })
    pintar(estado(null, 1))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activarlas' })))
    expect(m.toast).toHaveBeenCalledWith({ title: expect.stringContaining('Volvieron 1 de 2') })
  })
})
