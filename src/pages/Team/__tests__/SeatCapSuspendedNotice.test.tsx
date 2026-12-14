// «Volver a activarlas» (hz:4f44541a:D13): volver a un plan de pago ya no prende a nadie solo. El aviso nombra a las apagadas, el
// botón manda a esas, y DESPUÉS dice quiénes volvieron y por qué las demás no (parada 2, founder «b» del 14-dic: el aviso ya no
// adivina antes del toque). Parada 3 (founder «a», 14-dic): ese resultado sale en una ventana y no se guarda en la pantalla. Un
// doble clic no manda dos veces. Textos reales de es/team.json.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
const estado = (cap: number | null, current: number, people = [ana, beto], total = people.length) =>
  ({ cap, current, allowed: cap === null || current < cap, exempt: false, suspendedByCap: { total, people } }) as SeatStatus

function pintar(seatStatus: SeatStatus | undefined, onUpgrade = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const arbol = (estadoNuevo: SeatStatus | undefined) => (
    <QueryClientProvider client={qc}>
      <SeatCapSuspendedNotice venueId="v1" seatStatus={estadoNuevo} onUpgrade={onUpgrade} onRestored={() => {}} />
    </QueryClientProvider>
  )
  const { rerender } = render(arbol(seatStatus))
  return {
    onUpgrade,
    repintar: (estadoNuevo: SeatStatus) => rerender(arbol(estadoNuevo)),
    // Otra pestaña de Equipo («Invitaciones Pendientes»): el aviso se desmonta.
    quitar: () => rerender(<QueryClientProvider client={qc}>{null}</QueryClientProvider>),
  }
}

beforeEach(() => {
  onlineManager.setOnline(true)
  m.reactivar.mockReset()
  m.toast.mockReset()
  m.access = { role: 'OWNER', permisos: ['teams:update', 'billing:read', 'billing:subscriptions:read', 'billing:subscriptions:manage'] }
})

const alma = persona('sv-alma', 'Alma', 'ADMIN')
const mia = persona('sv-mia', 'Mía')
const volver = async () => act(async () => fireEvent.click(screen.getByRole('button', { name: 'Volver a activarlas' })))

describe('SeatCapSuspendedNotice', () => {
  it('sin nadie apagado (o con un SERVIDOR que no manda la lista) no enseña nada', () => {
    pintar({ cap: null, current: 1, allowed: true, exempt: false })
    pintar(estado(null, 1, [], 0))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('con lugar nombra a las apagadas, manda a esas, y si vuelven todas lo dice con un aviso', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana', 'sv-beto'], notRestored: [], cap: null, remaining: 0 })
    pintar(estado(null, 1))

    expect(screen.getByText('2 personas están apagadas por el límite de tu plan')).toBeInTheDocument()
    expect(screen.getByText('Ana Ruiz, Beto Ruiz')).toBeInTheDocument()
    await volver()

    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-ana', 'sv-beto'])
    expect(m.toast).toHaveBeenCalledWith({ title: 'Volvieron 2 personas' })
    expect(screen.queryByRole('alertdialog')).toBeNull() // si vuelven todas, basta el aviso flotante
  })

  it('🔴 rumbo B: no adivina antes del toque; un gerente ve a la administradora y el botón, y DESPUÉS sabe por qué no volvió', async () => {
    m.access = { role: 'MANAGER', permisos: ['teams:update'] }
    m.reactivar.mockResolvedValue({
      restored: ['sv-ana'],
      notRestored: [
        { id: 'sv-beto', reason: 'NO_ROOM' },
        { id: 'sv-alma', reason: 'OUT_OF_REACH' },
        { id: 'sv-mia', reason: 'NOT_SUSPENDED' },
      ],
      cap: 3,
      remaining: 2,
    })
    pintar(estado(3, 1, [ana, beto, alma, mia]))
    expect(screen.queryByText(/puesto mayor|Volverán/)).toBeNull()
    await volver()

    expect(m.reactivar).toHaveBeenCalledWith('v1', ['sv-ana', 'sv-beto', 'sv-alma', 'sv-mia'])
    expect(screen.getByText('Volvió Ana Ruiz.')).toBeInTheDocument()
    expect(
      screen.getByText(/Beto Ruiz no volvió: ya no cabe en tu plan\. .*pídele a quien administra el plan que lo mejore/),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Alma Ruiz no volvió: tiene un puesto mayor al tuyo. Pídeselo a quien administra el negocio.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Mía Ruiz ya no estaba en esta lista/)).toBeInTheDocument()
    expect(m.toast).not.toHaveBeenCalled() // lo dice la ventana, que no se cierra sola
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mejora tu plan' })).toBeNull() // un gerente sin Facturación
  })

  it('con dos que no caben y quien puede mejorar el plan: lo dice en plural y ofrece «Mejora tu plan»', async () => {
    m.reactivar.mockResolvedValue({
      restored: [],
      notRestored: [
        { id: 'sv-ana', reason: 'NO_ROOM' },
        { id: 'sv-beto', reason: 'NO_ROOM' },
      ],
      cap: 2,
      remaining: 2,
    })
    const { onUpgrade } = pintar(estado(2, 1))
    await volver()

    expect(screen.getByText('No volvió nadie.')).toBeInTheDocument()
    expect(
      screen.getByText('Ana Ruiz, Beto Ruiz no volvieron: ya no caben en tu plan. Para que vuelvan, mejora tu plan.'),
    ).toBeInTheDocument()
    await act(async () => new Promise(r => setTimeout(r, 600))) // pasado el rato del doble clic
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' })))
    expect(onUpgrade).toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('🔴 parada 3: al tocar se abre una ventana «Volviendo a activar…» que no se cierra con Escape ni deja tocar otra vez', async () => {
    let soltar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (soltar = r)))
    pintar(estado(2, 1, [ana]))
    await volver()

    const ventana = screen.getByRole('alertdialog')
    expect(ventana).toHaveTextContent('Volviendo a activar…')
    expect(ventana.contains(document.activeElement)).toBe(true) // el foco entra: el teclado no llega a lo de atrás (Codex c8 #2)
    fireEvent.keyDown(ventana, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver a activarlas', hidden: true })).toBeDisabled()

    await act(async () => soltar({ restored: [], notRestored: [{ id: 'sv-ana', reason: 'NO_ROOM' }], cap: 2, remaining: 1 }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('No volvió nadie.')
  })

  it('🔴 el resultado vive sólo en la ventana: al salir de Equipo y volver no queda guardado para nadie (Codex c7 #1 y #2)', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    const { repintar, quitar } = pintar(estado(2, 1))
    await volver()
    expect(screen.getByText('Volvió Ana Ruiz.')).toBeInTheDocument()
    quitar()
    repintar(estado(2, 2, [beto]))
    expect(screen.queryByText('Volvió Ana Ruiz.')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('🔴 la ventana dice lo que contestó el SERVIDOR, no el cupo que la pantalla tenía antes del toque (Codex c7 #3)', async () => {
    m.reactivar.mockResolvedValue({ restored: [], notRestored: [{ id: 'sv-ana', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    const antes = estado(2, 1, [ana])
    const { repintar } = pintar(antes)
    await volver()
    repintar(antes) // la lectura de ANTES del toque todavía dice que hay lugar: no cuenta
    expect(screen.getByText('Ana Ruiz no volvió: ya no cabe en tu plan. Para que vuelvan, mejora tu plan.')).toBeInTheDocument()
    expect(screen.queryByText(/Ahora ya hay lugar/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Mejora tu plan' })).toBeInTheDocument()
  })

  it('🔴 si DESPUÉS de la respuesta llega un cupo con lugar, la ventana ya no manda a mejorar el plan (Codex c8 #5)', async () => {
    m.reactivar.mockResolvedValue({ restored: [], notRestored: [{ id: 'sv-ana', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    const { repintar } = pintar(estado(2, 1, [ana]))
    await volver()
    repintar(estado(2, 2, [ana])) // la lectura nueva: lleno
    expect(screen.getByRole('button', { name: 'Mejora tu plan' })).toBeInTheDocument()
    repintar(estado(2, 1, [ana])) // la dueña canceló una invitación en otra pestaña: hay un lugar
    expect(
      screen.getByText('Ana Ruiz no volvió: ya no cabe en tu plan. Ahora ya hay lugar: toca «Entendido» y vuelve a activarlas.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mejora tu plan' })).toBeNull()
  })

  it('🔴 sin red no se queda en «Volviendo a activar…»: falla al momento, se cierra y dice que no se sabe (Codex c8 #1)', async () => {
    onlineManager.setOnline(false)
    m.reactivar.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
    pintar(estado(null, 1))
    await volver()
    expect(m.reactivar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(m.toast).toHaveBeenCalledWith({
      title: 'No supimos si volvieron. La lista ya se volvió a leer: revisa quiénes siguen apagadas.',
      variant: 'destructive',
    })
  })

  it('🔴 al volver a «Miembros» con la petición en camino, el botón sigue apagado (Codex c8 #2)', async () => {
    let soltar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (soltar = r)))
    const { repintar, quitar } = pintar(estado(null, 1))
    await volver()
    quitar()
    repintar(estado(null, 1))
    expect(screen.getByRole('button', { name: 'Volver a activarlas' })).toBeDisabled()
    await act(async () => soltar({ restored: ['sv-ana', 'sv-beto'], notRestored: [], cap: null, remaining: 0 }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Volver a activarlas' })).not.toBeDisabled())
    expect(m.reactivar).toHaveBeenCalledTimes(1)
  })

  it('la ventana se queda hasta «Entendido», aunque ya no quede nadie apagado', async () => {
    m.reactivar.mockResolvedValue({
      restored: ['sv-ana'],
      notRestored: [{ id: 'sv-beto', reason: 'NOT_SUSPENDED' }],
      cap: null,
      remaining: 0,
    })
    const { repintar } = pintar(estado(null, 1))
    await volver()
    repintar(estado(null, 2, [], 0))

    expect(screen.getByText('Volvió Ana Ruiz.')).toBeInTheDocument()
    await act(async () => new Promise(r => setTimeout(r, 600)))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entendido' })))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('🔴 doble clic: el segundo toque no cierra la ventana que acaba de salir', async () => {
    m.reactivar.mockResolvedValue({ restored: [], notRestored: [{ id: 'sv-ana', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    pintar(estado(2, 1, [ana]))
    await volver()
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
    expect(screen.getByText('No volvió nadie.')).toBeInTheDocument()
  })

  it('más de 20 apagadas: nombra las 20 que manda el SERVIDOR, «y N más», y el botón manda esas 20', async () => {
    const veinte = Array.from({ length: 20 }, (_, i) => persona(`sv-${i}`, `P${i}`))
    m.reactivar.mockResolvedValue({ restored: veinte.map(p => p.id), notRestored: [], cap: null, remaining: 5 })
    pintar(estado(null, 1, veinte, 25))

    expect(screen.getByText('25 personas están apagadas por el límite de tu plan')).toBeInTheDocument()
    expect(screen.getByText(/P19 Ruiz y 5 más$/)).toBeInTheDocument()
    await volver()
    expect(m.reactivar).toHaveBeenCalledWith(
      'v1',
      veinte.map(p => p.id),
    )
  })

  it('con el plan lleno, quien puede cambiar el plan va a mejorarlo y no hay botón de volver', () => {
    const { onUpgrade } = pintar(estado(2, 2))
    expect(screen.queryByRole('button', { name: /Volver a activar/ })).toBeNull()
    expect(screen.getByText('Ana Ruiz, Beto Ruiz')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' }))
    expect(onUpgrade).toHaveBeenCalled()
  })

  it.each([
    ['un gerente sin Facturación (Codex c3 #8)', 'MANAGER', ['teams:update']],
    ['quien ve Facturación pero no Suscripciones (Codex c4 #3)', 'ADMIN', ['teams:update', 'billing:read']],
    [
      'quien ve Suscripciones pero no puede cambiar el plan (Codex c5 #6)',
      'ADMIN',
      ['teams:update', 'billing:read', 'billing:subscriptions:read'],
    ],
  ])('🔴 con el plan lleno, %s no ve un botón que lo rebotaría: le dice a quién pedirlo', (_, role, permisos) => {
    m.access = { role, permisos }
    pintar(estado(2, 2))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/pídele a quien administra el plan que lo mejore/)).toBeInTheDocument()
  })

  it('🔴 doble clic: un solo envío', async () => {
    let soltar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (soltar = r)))
    pintar(estado(null, 1))
    const boton = screen.getByRole('button', { name: 'Volver a activarlas' })

    fireEvent.click(boton)
    fireEvent.click(boton)
    await act(async () => soltar({ restored: ['sv-ana', 'sv-beto'], notRestored: [], cap: null, remaining: 0 }))

    expect(m.reactivar).toHaveBeenCalledTimes(1)
  })

  it('si el SERVIDOR lo rechaza, lo dice y se puede volver a tocar', async () => {
    m.reactivar.mockRejectedValue(Object.assign(new Error('500'), { response: { status: 500, data: {} } }))
    pintar(estado(null, 1))
    await volver()
    expect(m.toast).toHaveBeenCalledWith({ title: 'No se pudieron volver a activar. Intenta de nuevo.', variant: 'destructive' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Volver a activarlas' })).not.toBeDisabled()
  })
})
