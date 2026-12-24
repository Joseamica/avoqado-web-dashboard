// «Volver a activarlas» (hz:4f44541a:D13): volver a un plan de pago ya no prende a nadie solo. El aviso nombra a las apagadas, el
// botón manda a esas, y DESPUÉS dice quiénes volvieron y por qué las demás no (parada 2, founder «b» del 14-dic: el aviso ya no
// adivina antes del toque). Parada 3 (founder «a», 14-dic): ese resultado sale en una ventana y no se guarda en la pantalla.
// Parada 4 (founder «a», 14-dic): una sola fuente: la ventana sólo informa y la respuesta del SERVIDOR pinta el aviso de atrás.
// Un doble clic no manda dos veces. Textos reales de es/team.json.
import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import type { SeatStatus } from '@/services/features.service'
import { RELECTURA_TRAS_LA_DUDA_MS, SeatCapSuspendedNotice } from '../components/SeatCapSuspendedNotice'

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
    qc,
    onUpgrade,
    repintar: (estadoNuevo: SeatStatus) => rerender(arbol(estadoNuevo)),
    // Otra pestaña de Equipo («Invitaciones Pendientes»): el aviso se desmonta.
    quitar: () => rerender(<QueryClientProvider client={qc}>{null}</QueryClientProvider>),
  }
}

// Como Equipo: el aviso recibe el cupo de la consulta ['seatStatus', venueId], que `leer` vuelve a pedir al invalidarse.
function pintarComoEquipo(inicial: SeatStatus, leer: () => Promise<SeatStatus>) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } })
  qc.setQueryData(['seatStatus', 'v1'], inicial)
  function Equipo() {
    const { data } = useQuery({ queryKey: ['seatStatus', 'v1'], queryFn: leer, staleTime: Infinity })
    return <SeatCapSuspendedNotice venueId="v1" seatStatus={data} onUpgrade={() => {}} onRestored={() => {}} />
  }
  render(
    <QueryClientProvider client={qc}>
      <Equipo />
    </QueryClientProvider>,
  )
  return { qc }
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
// El rato del candado (un setTimeout) lo mueve la prueba: con el reloj real, en una máquina lenta vencía antes del segundo clic y el
// CI salía rojo sin que nada estuviera roto (hz:76936011:D6).
const conRelojDeLaPrueba = () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => void vi.useRealTimers())
  return (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
}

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
    expect(screen.getByText('Beto Ruiz no volvió: ya no cabe en tu plan.')).toBeInTheDocument()
    expect(
      screen.getByText('Alma Ruiz no volvió: tiene un puesto mayor al tuyo. Pídeselo a quien administra el negocio.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Mía Ruiz ya no estaba en esta lista/)).toBeInTheDocument()
    expect(m.toast).not.toHaveBeenCalled() // lo dice la ventana, que no se cierra sola
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mejora tu plan' })).toBeNull() // un gerente sin Facturación
  })

  it('🔴 parada 4: con dos que no caben la ventana sólo informa; «Mejora tu plan» queda en el aviso de atrás (Codex c9 #4)', async () => {
    m.reactivar.mockResolvedValue({
      restored: [],
      notRestored: [
        { id: 'sv-ana', reason: 'NO_ROOM' },
        { id: 'sv-beto', reason: 'NO_ROOM' },
      ],
      cap: 2,
      remaining: 2,
    })
    const { onUpgrade, repintar } = pintar(estado(2, 1))
    await volver()

    expect(screen.getByText('No volvió nadie.')).toBeInTheDocument()
    expect(screen.getByText('Ana Ruiz, Beto Ruiz no volvieron: ya no caben en tu plan.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mejora tu plan' })).toBeNull()
    repintar(estado(2, 1)) // una lectura que dice otra cosa no cambia lo que la ventana contó
    expect(screen.queryByText(/Ahora ya hay lugar/)).toBeNull()
    await act(async () => new Promise(r => setTimeout(r, 600))) // pasado el rato del doble clic
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entendido' })))
    repintar(estado(2, 2)) // lo que contestó el SERVIDOR: lleno
    await act(async () => new Promise(r => setTimeout(r, 600))) // otra vez el rato del doble clic
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mejora tu plan' })))
    expect(onUpgrade).toHaveBeenCalled()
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

  it('🔴 parada 4: el cupo que contesta el SERVIDOR pinta el aviso de atrás y una lectura vieja en camino no lo pisa (Codex c9 #2)', async () => {
    const lleno = estado(2, 2, [beto])
    m.reactivar.mockResolvedValue({
      restored: ['sv-ana'],
      notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }],
      cap: 2,
      remaining: 1,
      seatStatus: lleno,
    })
    const { qc } = pintar(estado(2, 1))
    let soltarVieja: (v: SeatStatus) => void = () => {}
    void qc.prefetchQuery({ queryKey: ['seatStatus', 'v1'], queryFn: () => new Promise<SeatStatus>(r => (soltarVieja = r)) })
    await volver()
    await waitFor(() => expect(qc.getQueryData(['seatStatus', 'v1'])).toEqual(lleno))
    await act(async () => soltarVieja(estado(2, 1))) // la lectura de antes del toque llega tarde
    expect(qc.getQueryData(['seatStatus', 'v1'])).toEqual(lleno)
  })

  it('🔴 después de guardar el cupo de la respuesta lo vuelve a leer: una respuesta tardía no deja un cupo viejo (Codex c10 #1)', async () => {
    const lleno = estado(2, 2, [beto])
    m.reactivar.mockResolvedValue({
      restored: ['sv-ana'],
      notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }],
      cap: 2,
      remaining: 1,
      seatStatus: lleno,
    })
    const { qc } = pintar(estado(2, 1))
    await volver()
    await waitFor(() => expect(qc.getQueryData(['seatStatus', 'v1'])).toEqual(lleno))
    expect(qc.getQueryState(['seatStatus', 'v1'])?.isInvalidated).toBe(true)
  })

  it('🔴 una lectura colgada del cupo no apaga «Volver a activarlas»: el botón no espera a nadie más que al envío (Codex c11 #1)', async () => {
    const { qc } = pintar(estado(2, 1))
    void qc.prefetchQuery({ queryKey: ['seatStatus', 'v1'], queryFn: () => new Promise<SeatStatus>(() => {}) })
    await act(async () => new Promise(r => setTimeout(r, 50)))
    expect(screen.getByRole('button', { name: 'Volver a activarlas' })).not.toBeDisabled()
  })

  it('🔴 sin cupo en la respuesta el botón no espera la relectura: volver a tocar es seguro y la ventana dice quién ya había vuelto (parada 7)', async () => {
    m.access = { role: 'MANAGER', permisos: ['teams:update'] }
    m.reactivar
      .mockResolvedValueOnce({ restored: ['sv-ana'], notRestored: [{ id: 'sv-beto', reason: 'OUT_OF_REACH' }], cap: null, remaining: 0 })
      .mockResolvedValueOnce({
        restored: [],
        notRestored: [
          { id: 'sv-ana', reason: 'NOT_SUSPENDED' },
          { id: 'sv-beto', reason: 'OUT_OF_REACH' },
        ],
        cap: null,
        remaining: 0,
      })
    const leer = vi.fn().mockReturnValue(new Promise<SeatStatus>(() => {})) // la relectura no llega
    pintarComoEquipo(estado(null, 1), leer)
    await volver()
    await act(async () => new Promise(r => setTimeout(r, 600))) // pasa el candado del doble clic
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Entendido' })))
    expect(screen.getByRole('button', { name: 'Volver a activarlas' })).not.toBeDisabled()
    await act(async () => new Promise(r => setTimeout(r, 600))) // pasa el candado de «Entendido»
    await volver()
    expect(m.reactivar).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.getByText(/Ana Ruiz ya no estaba en esta lista: ya había vuelto/)).toBeInTheDocument())
  })

  it('🔴 tras un 504 se puede volver a tocar enseguida, sin esperar la relectura (parada 7)', async () => {
    m.reactivar.mockRejectedValue({ response: { status: 504 } })
    const leer = vi.fn().mockReturnValue(new Promise<SeatStatus>(() => {}))
    pintarComoEquipo(estado(null, 1), leer)
    await volver()
    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No supimos si volvieron. Revisa la lista en un momento.' })),
    )
    expect(screen.getByRole('button', { name: 'Volver a activarlas' })).not.toBeDisabled()
  })

  it('🔴 una respuesta tardía no pisa una lectura que el SERVIDOR empezó después: no sale «Mejora tu plan» con lugar (Codex c11 #3)', async () => {
    let contestar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (contestar = r)))
    const conLugar = { ...estado(2, 1, [beto]), readAt: '2026-12-14T18:00:05.000Z' } // después: otra persona canceló una invitación
    const leer = vi
      .fn()
      .mockResolvedValueOnce(conLugar)
      .mockReturnValue(new Promise<SeatStatus>(() => {}))
    const { qc } = pintarComoEquipo(estado(2, 1), leer)
    await volver()
    await act(async () => qc.refetchQueries({ queryKey: ['seatStatus', 'v1'] })) // Equipo la lee con el envío en camino
    const lleno = { ...estado(2, 2, [beto]), readAt: '2026-12-14T18:00:03.000Z' } // la respuesta leyó antes
    await act(async () =>
      contestar({ restored: ['sv-ana'], notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }], cap: 2, remaining: 0, seatStatus: lleno }),
    )
    await waitFor(() => expect(screen.getByRole('button', { name: 'Entendido' })).toBeInTheDocument())
    expect(qc.getQueryData(['seatStatus', 'v1'])).toEqual(conLugar)
    expect(screen.queryByText('Mejora tu plan')).toBeNull()
  })

  it('🔴 y al revés: una lectura de antes de guardar no gana a la respuesta: con el plan lleno sale «Mejora tu plan» (Codex c12 #2 y #3)', async () => {
    let contestar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (contestar = r)))
    const deAntes = { ...estado(3, 1), readAt: '2026-12-14T18:00:01.000Z' } // dos lugares, antes de guardar
    const leer = vi
      .fn()
      .mockResolvedValueOnce(deAntes)
      .mockReturnValue(new Promise<SeatStatus>(() => {}))
    const { qc } = pintarComoEquipo(estado(3, 1), leer)
    await volver()
    await act(async () => qc.refetchQueries({ queryKey: ['seatStatus', 'v1'] }))
    const lleno = { ...estado(3, 3, [beto]), readAt: '2026-12-14T18:00:04.000Z' } // Ana volvió y alguien ocupó el otro lugar
    await act(async () =>
      contestar({ restored: ['sv-ana'], notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }], cap: 3, remaining: 0, seatStatus: lleno }),
    )
    await act(async () => new Promise(r => setTimeout(r, 600)))
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Entendido' })))
    await waitFor(() => expect(screen.getByText('Mejora tu plan')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Volver a activarlas' })).toBeNull()
    expect(qc.getQueryData<SeatStatus>(['seatStatus', 'v1'])?.allowed).toBe(false) // Equipo cierra «Agregar al equipo»
  })

  it('🔴 con más de 20 apagadas, una lectura de antes de guardar no esconde a la 21: el siguiente toque la manda (Codex c12 #1)', async () => {
    const veinte = Array.from({ length: 20 }, (_, n) => persona(`sv-${n + 1}`, `P${n + 1}`))
    const la21 = persona('sv-21', 'P21')
    let contestar: (v: unknown) => void = () => {}
    m.reactivar.mockReturnValue(new Promise(r => (contestar = r)))
    const deAntes = { ...estado(null, 1, veinte, 21), readAt: '2026-12-14T18:00:01.000Z' }
    const leer = vi
      .fn()
      .mockResolvedValueOnce(deAntes)
      .mockReturnValue(new Promise<SeatStatus>(() => {}))
    const { qc } = pintarComoEquipo(estado(null, 1, veinte, 21), leer)
    await volver()
    await act(async () => qc.refetchQueries({ queryKey: ['seatStatus', 'v1'] }))
    const despues = { ...estado(null, 21, [la21], 1), readAt: '2026-12-14T18:00:04.000Z' }
    await act(async () => contestar({ restored: veinte.map(p => p.id), notRestored: [], cap: null, remaining: 0, seatStatus: despues }))
    await waitFor(() => expect(screen.getByText('P21 Ruiz')).toBeInTheDocument())
    await act(async () => new Promise(r => setTimeout(r, 600)))
    await volver()
    expect(m.reactivar).toHaveBeenCalledTimes(2)
    expect(m.reactivar).toHaveBeenLastCalledWith('v1', ['sv-21'])
  })

  it('con un SERVIDOR que todavía no manda el cupo, vuelve a leerlo', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    const { qc } = pintar(estado(2, 1))
    qc.setQueryData(['seatStatus', 'v1'], estado(2, 1))
    await volver()
    expect(qc.getQueryState(['seatStatus', 'v1'])?.isInvalidated).toBe(true)
  })

  it('🔴 con muchos nombres la ventana se desplaza: «Entendido» nunca queda fuera de la pantalla (Codex c9 #5)', async () => {
    m.reactivar.mockResolvedValue({ restored: [], notRestored: [{ id: 'sv-ana', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    pintar(estado(2, 1, [ana]))
    await volver()
    expect(screen.getByRole('alertdialog').className).toMatch(/max-h-\[85vh\]/)
    expect(screen.getByRole('alertdialog').className).toMatch(/overflow-y-auto/)
  })

  it('🔴 sin red no se queda en «Volviendo a activar…»: falla al momento, se cierra y dice que no se sabe (Codex c8 #1)', async () => {
    onlineManager.setOnline(false)
    m.reactivar.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
    pintar(estado(null, 1))
    await volver()
    expect(m.reactivar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(m.toast).toHaveBeenCalledWith({
      title: 'No supimos si volvieron. Revisa la lista en un momento.',
      variant: 'destructive',
    })
  })

  it('🔴 un 504 del intermediario tampoco dice «no se pudieron»: no se sabe si el SERVIDOR alcanzó a guardar (Codex c9 #3)', async () => {
    m.reactivar.mockRejectedValue(Object.assign(new Error('504'), { response: { status: 504, data: {} } }))
    pintar(estado(null, 1))
    await volver()
    expect(m.toast).toHaveBeenCalledWith({ title: 'No supimos si volvieron. Revisa la lista en un momento.', variant: 'destructive' })
  })

  it('🔴 tras un resultado que no se supo, vuelve a leer la lista una vez más a los 10 s (Codex c16 #1)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      m.reactivar.mockRejectedValue({ response: { status: 504 } })
      const leer = vi.fn().mockResolvedValue(estado(null, 1))
      pintarComoEquipo(estado(null, 1), leer)
      await volver()
      await waitFor(() => expect(leer).toHaveBeenCalledTimes(1)) // la relectura de enseguida
      await act(async () => vi.advanceTimersByTime(RELECTURA_TRAS_LA_DUDA_MS))
      await waitFor(() => expect(leer).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 la relectura de los 10 s no corta la de enseguida si sigue en camino: ésa también trae lo nuevo (Codex c17 #1)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      m.reactivar.mockRejectedValue({ response: { status: 504 } })
      const yaVolvio = estado(null, 2, [beto])
      const leer = vi.fn().mockReturnValueOnce(new Promise<SeatStatus>(r => setTimeout(() => r(yaVolvio), 12_000)))
      const { qc } = pintarComoEquipo(estado(null, 1), leer)
      await volver()
      await waitFor(() => expect(leer).toHaveBeenCalledTimes(1))
      await act(async () => vi.advanceTimersByTime(RELECTURA_TRAS_LA_DUDA_MS + 500))
      expect(leer).toHaveBeenCalledTimes(1) // no la cortó para pedir otra
      await act(async () => vi.advanceTimersByTime(2_000))
      await waitFor(() => expect(qc.getQueryData(['seatStatus', 'v1'])).toEqual(yaVolvio))
    } finally {
      vi.useRealTimers()
    }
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

  it('🔴 «Entendido» vuelve a leer el cupo: mientras la ventana estuvo abierta pudo vencer una invitación (Codex c15 #2)', async () => {
    m.reactivar.mockResolvedValue({ restored: ['sv-ana'], notRestored: [{ id: 'sv-beto', reason: 'NO_ROOM' }], cap: 2, remaining: 0 })
    const leer = vi.fn().mockResolvedValue(estado(2, 2, [beto]))
    pintarComoEquipo(estado(2, 1), leer)
    await volver()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Entendido' })).toBeInTheDocument())
    const antes = leer.mock.calls.length
    await act(async () => new Promise(r => setTimeout(r, 600)))
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Entendido' })))
    await waitFor(() => expect(leer.mock.calls.length).toBe(antes + 1))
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
    const pasan = conRelojDeLaPrueba()
    m.reactivar.mockResolvedValue({ restored: [], notRestored: [{ id: 'sv-ana', reason: 'NO_ROOM' }], cap: 2, remaining: 1 })
    pintar(estado(2, 1, [ana]))
    await volver()
    await pasan(RATO_DEL_DOBLE_CLIC_MS - 1)
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
    expect(screen.getByText('No volvió nadie.')).toBeInTheDocument()

    await pasan(1) // se cumple el rato
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
    expect(screen.queryByText('No volvió nadie.')).toBeNull()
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

  it('🔴 doble clic con un 503 rápido: el segundo clic no manda otra vez (Codex c14 #2)', async () => {
    const pasan = conRelojDeLaPrueba()
    m.reactivar.mockRejectedValue({ response: { status: 503 } })
    pintar(estado(null, 1))
    await volver() // el primero ya recibió el 503
    await pasan(RATO_DEL_DOBLE_CLIC_MS - 1)
    await volver() // el segundo clic del doble clic
    expect(m.reactivar).toHaveBeenCalledTimes(1)
    await pasan(1) // pasado el doble clic, sí se puede volver a tocar
    await volver()
    expect(m.reactivar).toHaveBeenCalledTimes(2)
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
