// Equipo, «ya no caben más»: con `limite` (planes nuevos) la ventana dice el plan que el negocio tiene; sin él, sale como siempre. El
// aviso rojo dice siempre el mensaje del SERVIDOR. Traductor i18next de verdad con es/*.json, para que el singular/plural sea el real.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeatStatus } from '@/services/features.service'
import { simularAnimacionDeSalida, terminarAnimacion } from '@/test/animacionDeSalida'
import Teams from '../Teams'

const m = vi.hoisted(() => ({
  rol: 'OWNER',
  venueId: 'v1',
  leerCupo: vi.fn(),
  toast: vi.fn(),
  mensajeDelServidor:
    'Llegaste al límite de 3 usuarios de tu plan Básico (incluye invitaciones pendientes). Mejora a Pro para agregar usuarios ilimitados.',
}))

vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const [rh, team, common] = (
    await Promise.all([import('@/locales/es/rh.json'), import('@/locales/es/team.json'), import('@/locales/es/common.json')])
  ).map(x => x.default)
  const i18n = createInstance()
  await i18n.init({ lng: 'es', resources: { es: { rh, team, common } }, defaultNS: 'common', interpolation: { escapeValue: false } })
  const traductores = new Map<string, unknown>()
  return {
    useTranslation: (ns = 'common') => {
      if (!traductores.has(ns)) traductores.set(ns, { t: i18n.getFixedT('es', ns), i18n })
      return traductores.get(ns)
    },
  }
})
vi.mock('@/api', () => ({ default: { get: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.venueId, fullBasePath: '/venues/demo' }) }))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({}) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ staffInfo: { role: m.rol }, activeVenue: { timezone: 'America/Mexico_City' } }),
}))
// Como de verdad: la gerente no trae los permisos de facturación.
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: m.rol, can: (p: string) => m.rol === 'OWNER' || !p.startsWith('billing:') }),
}))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/useTeamInvitationTour', () => ({ useTeamInvitationTour: () => {} }))
vi.mock('@/services/features.service', () => ({ getVenueSeatStatus: (...a: unknown[]) => m.leerCupo(...a) }))
vi.mock('@/hooks/useRh', () => ({ useInvalidarConteosDePuesto: () => () => {}, usePositions: () => ({ data: undefined }) }))
vi.mock('../AsistenciaSettings', () => ({ default: () => null }))
vi.mock('../components/EditTeamMemberForm', () => ({ default: () => null }))
// El formulario de verdad llama a esto, con el mensaje del 403, cuando el SERVIDOR contesta SEAT_CAP_REACHED.
vi.mock('../components/InviteTeamMemberDialog', () => ({
  default: ({ open, onSeatCapReached }: { open: boolean; onSeatCapReached?: (mensaje: string) => void }) => (
    <>
      {open && <p>formulario de invitar</p>}
      <button onClick={() => onSeatCapReached?.(m.mensajeDelServidor)}>rechazo del servidor</button>
    </>
  ),
}))
vi.mock('@/services/team.service', () => ({
  default: {
    getTeamMembers: async () => ({
      data: [],
      meta: { totalCount: 0, pageSize: 20, currentPage: 1, totalPages: 0, hasNextPage: false, hasPrevPage: false },
    }),
    getPendingInvitations: async () => ({ data: [] }),
  },
}))

beforeEach(() => {
  m.rol = 'OWNER'
  m.venueId = 'v1'
  m.leerCupo.mockReset()
  m.toast.mockReset()
})

const lleno = (cupo: Partial<SeatStatus>) => ({ allowed: false, exempt: false, current: cupo.cap, ...cupo })
const conLugar: SeatStatus = { allowed: true, exempt: false, cap: null, current: 4 }
const basicoLleno = lleno({ cap: 3, limite: { plan: 'Básico', sube: { plan: 'Pro', usuarios: null } } })
const plusLleno = lleno({ cap: 25, limite: { plan: 'Plus', sube: null } })

// `copia`: lo que quedó guardado de la última vez que se vio Equipo. Al volver se pinta eso, con la lectura nueva en camino.
const pintar = (copia?: Partial<SeatStatus>) => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (copia) cliente.setQueryData(['seatStatus', 'v1'], copia)
  const arbol = () => (
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <Teams />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(arbol())
  const irA = (venueId: string) => {
    m.venueId = venueId
    rerender(arbol())
  }
  return { irA, cliente }
}

const invitar = () => document.querySelector('[data-tour="team-invite-btn"]') as HTMLElement

// El candado en el botón dice que el cupo ya se leyó.
const cupoLeido = () => waitFor(() => expect(invitar().querySelector('.lucide-lock')).not.toBeNull())

const montar = async (cupo: Partial<SeatStatus>) => {
  m.leerCupo.mockResolvedValue(lleno(cupo))
  const pintado = pintar()
  await cupoLeido()
  return pintado
}

const abrirVentana = () => {
  fireEvent.click(invitar())
  return within(screen.getByRole('dialog'))
}

const ventanaDeBasico = async () => {
  const ventana = within(await screen.findByRole('dialog'))
  expect(ventana.getByRole('heading', { name: 'Llegaste al límite de tu plan Básico' })).toBeInTheDocument()
  expect(ventana.getByText('Tu plan Básico permite 3 usuarios. Mejora a Pro para agregar usuarios ilimitados.')).toBeInTheDocument()
}

// Lo que ya contestó llega a la pantalla.
const asentar = () => act(() => new Promise<void>(r => setTimeout(r, 0)))

// La lectura número `n` del cupo ya contestó (o falló) y la pantalla ya la tiene.
const leido = async (n: number) => {
  await waitFor(() => expect(m.leerCupo).toHaveBeenCalledTimes(n))
  await asentar()
}

// El SERVIDOR rechaza a alguien del formulario: el aviso rojo sale en ese momento, sin esperar nada, y dice su mensaje.
const rechazar = () => {
  fireEvent.click(screen.getByRole('button', { name: 'rechazo del servidor', hidden: true }))
  expect(m.toast.mock.calls).toEqual([[{ title: 'Error', description: m.mensajeDelServidor, variant: 'destructive' }]])
}

const casos: [string, Partial<SeatStatus>, string, string, string][] = [
  [
    'sin `limite` sale como hoy',
    { cap: 2 },
    'Llegaste al límite de tu plan Gratis',
    'El plan Gratis permite 2 usuarios. Mejora a Pro para agregar usuarios ilimitados.',
    'Mejora a Pro',
  ],
  [
    'el que sube no tiene límite',
    { cap: 3, limite: { plan: 'Básico', sube: { plan: 'Pro', usuarios: null } } },
    'Llegaste al límite de tu plan Básico',
    'Tu plan Básico permite 3 usuarios. Mejora a Pro para agregar usuarios ilimitados.',
    'Mejora a Pro',
  ],
  [
    'el que sube tiene número',
    { cap: 3, limite: { plan: 'Básico', sube: { plan: 'Plus', usuarios: 10 } } },
    'Llegaste al límite de tu plan Básico',
    'Tu plan Básico permite 3 usuarios. Mejora a Plus para tener hasta 10 usuarios.',
    'Mejora a Plus',
  ],
  [
    'no hay a cuál subir',
    { cap: 25, limite: { plan: 'Plus', sube: null } },
    'Llegaste al límite de tu plan Plus',
    'Tu plan Plus permite 25 usuarios. Escríbenos para agregar más.',
    'Ver mi plan',
  ],
  [
    'tope de 1: singular',
    { cap: 1, limite: { plan: 'Solo', sube: { plan: 'Pro', usuarios: null } } },
    'Llegaste al límite de tu plan Solo',
    'Tu plan Solo permite 1 usuario. Mejora a Pro para agregar usuarios ilimitados.',
    'Mejora a Pro',
  ],
]

describe('Equipo: «Llegaste al límite» dice el plan que tiene', () => {
  it.each(casos)('%s', async (_caso, cupo, titulo, texto, boton) => {
    await montar(cupo)
    const ventana = abrirVentana()
    expect(ventana.getByRole('heading', { name: titulo })).toBeInTheDocument()
    expect(ventana.getByText(texto)).toBeInTheDocument()
    expect(ventana.getByRole('button', { name: boton })).toBeInTheDocument()

    rechazar()
  })
})

const casosSinPermiso: [string, Partial<SeatStatus>, string, string][] = [
  [
    'con `limite`',
    { cap: 3, limite: { plan: 'Básico', sube: { plan: 'Pro', usuarios: null } } },
    'Llegaste al límite de tu plan Básico',
    'Tu plan Básico permite 3 usuarios. Para agregar más, pídele a quien administra el plan que lo mejore.',
  ],
  [
    'sin `limite`',
    { cap: 2 },
    'Llegaste al límite de tu plan Gratis',
    'El plan Gratis permite 2 usuarios. Para agregar más, pídele a quien administra el plan que lo mejore.',
  ],
  [
    'tope de 1: singular',
    { cap: 1, limite: { plan: 'Solo', sube: null } },
    'Llegaste al límite de tu plan Solo',
    'Tu plan Solo permite 1 usuario. Para agregar más, pídele a quien administra el plan que lo mejore.',
  ],
]

describe('Equipo: quien no puede mejorar el plan no ve el botón que la rebotaría', () => {
  it.each(casosSinPermiso)('gerente, %s', async (_caso, cupo, titulo, texto) => {
    m.rol = 'MANAGER'
    await montar(cupo)
    const ventana = abrirVentana()
    expect(ventana.getByRole('heading', { name: titulo })).toBeInTheDocument()
    expect(ventana.getByText(texto)).toBeInTheDocument()
    expect(ventana.queryByRole('button', { name: /Mejora|Ver mi plan|Cancelar/ })).not.toBeInTheDocument()

    fireEvent.click(ventana.getByRole('button', { name: 'Entendido' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    rechazar()
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})

// El rechazo puede ser de otra sucursal («Dar acceso a todas las sucursales») y la ventana habla del plan de ésta: sólo se abre si su
// cupo, vuelto a leer, dice que está llena. Sin él, «tu plan Gratis» era inventado (Codex r1 #4 y r2 #4).
describe('Equipo: el SERVIDOR rechaza a alguien del formulario', () => {
  const soloElAviso = () => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Gratis')
  }

  it('la llena es otra sucursal y aquí cabe: sólo el aviso', async () => {
    m.leerCupo.mockResolvedValue(conLugar)
    pintar()
    await leido(1)
    rechazar()
    await leido(2)
    soloElAviso()
  })

  it('alguien ocupó aquí el último lugar con el formulario abierto: el aviso y la ventana, con el plan recién leído', async () => {
    m.leerCupo.mockResolvedValueOnce(conLugar).mockResolvedValue(basicoLleno)
    pintar()
    await leido(1)
    rechazar()
    await ventanaDeBasico()
  })

  it('no se pudo volver a leer: sólo el aviso, aunque la lectura de antes dijera que está llena', async () => {
    await montar({ cap: 2 })
    m.leerCupo.mockRejectedValue(new Error('sin cupo'))
    rechazar()
    await leido(2)
    soloElAviso()
  })

  // Sin datos todavía, `refetch` regresa la petición que ya iba en camino: la que salió antes de que alguien ampliara el plan (r3 #6).
  it('la primera lectura sigue en camino y la nueva dice que aquí cabe: sólo el aviso, aunque la vieja conteste «llena» al final', async () => {
    let contestarLaVieja!: (cupo: typeof basicoLleno) => void
    m.leerCupo.mockReturnValueOnce(new Promise(r => (contestarLaVieja = r))).mockResolvedValue(conLugar)
    pintar()
    rechazar()
    await asentar()
    contestarLaVieja(basicoLleno)
    await asentar()
    soloElAviso()
    expect(m.leerCupo).toHaveBeenCalledTimes(2)
  })

  it('la primera lectura sigue en camino y la nueva dice que está llena: el aviso y la ventana, con el plan de la nueva', async () => {
    let contestarLaVieja!: (cupo: typeof basicoLleno) => void
    m.leerCupo.mockReturnValueOnce(new Promise(r => (contestarLaVieja = r))).mockResolvedValue(basicoLleno)
    pintar()
    rechazar()
    await ventanaDeBasico()
    contestarLaVieja(lleno({ cap: 2 }))
    await asentar()
    await ventanaDeBasico()
  })

  it('el cupo no llega nunca: sólo el aviso', async () => {
    m.leerCupo.mockReturnValue(new Promise(() => {}))
    pintar()
    rechazar()
    await leido(2)
    soloElAviso()
  })

  it('la primera lectura falló y la siguiente dice que está llena: el aviso, y la ventana sale sola', async () => {
    m.leerCupo.mockRejectedValueOnce(new Error('sin cupo')).mockResolvedValue(basicoLleno)
    pintar()
    await leido(1)
    rechazar()
    await ventanaDeBasico()
  })

  it('cambia de sucursal mientras se vuelve a leer: la ventana no se abre en la otra, aunque también esté llena', async () => {
    let contestar!: (cupo: typeof basicoLleno) => void
    m.leerCupo
      .mockResolvedValueOnce(conLugar)
      .mockReturnValueOnce(new Promise(r => (contestar = r)))
      .mockResolvedValue(basicoLleno)
    const { irA } = pintar()
    await leido(1)
    rechazar()

    irA('v2')
    await cupoLeido()
    contestar(basicoLleno)
    await leido(3)
    expect(m.leerCupo.mock.calls).toEqual([['v1'], ['v1'], ['v2']])
    soloElAviso()
  })
})

// Tenía Básico lleno, pagó Pro y regresa a Equipo: la copia todavía dice «llena» y la lectura nueva no ha contestado. Decidir con la
// copia le decía «Llegaste al límite» a quien ya pagó.
describe('Equipo: regresa con la copia «llena» y la lectura nueva en camino', () => {
  const regresar = () => {
    let contestar!: (cupo: Partial<SeatStatus>) => void
    let fallar!: (error: Error) => void
    m.leerCupo.mockReturnValue(
      new Promise((resolve, reject) => {
        contestar = resolve
        fallar = reject
      }),
    )
    pintar(basicoLleno)
    expect(invitar()).toBeDisabled()
    expect(invitar()).toHaveTextContent('Agregar al equipo')
    expect(invitar().querySelector('.animate-spin')).not.toBeNull()
    expect(invitar().querySelector('.lucide-lock')).toBeNull()
    fireEvent.click(invitar())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    return { contestar, fallar }
  }
  const sePrende = async () => {
    await waitFor(() => expect(invitar()).toBeEnabled())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  }

  it('contesta «Pro, sin límite»: «Invitar» se prende y abre el formulario; nunca dice «Llegaste al límite»', async () => {
    const { contestar } = regresar()
    contestar(conLugar)
    await sePrende()
    fireEvent.click(invitar())
    expect(screen.getByText('formulario de invitar')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Llegaste al límite')
  })

  it('contesta que sigue llena: «Invitar» se prende y abre la ventana, con el plan recién leído', async () => {
    const { contestar } = regresar()
    contestar(plusLleno)
    await sePrende()
    const ventana = abrirVentana()
    expect(ventana.getByRole('heading', { name: 'Llegaste al límite de tu plan Plus' })).toBeInTheDocument()
    expect(ventana.getByText('Tu plan Plus permite 25 usuarios. Escríbenos para agregar más.')).toBeInTheDocument()
  })

  it('la lectura falla: «Invitar» se prende y la ventana sale con lo último que se supo', async () => {
    const { fallar } = regresar()
    fallar(new Error('sin cupo'))
    await sePrende()
    abrirVentana()
    await ventanaDeBasico()
  })
})

describe('Equipo: sin una copia que diga «llena», «Invitar» no espera a la lectura', () => {
  it.each<[string, SeatStatus | undefined]>([
    ['la primera lectura, sin copia', undefined],
    ['la copia dice que hay lugar', conLugar],
  ])('%s: no se apaga y abre el formulario', (_caso, copia) => {
    m.leerCupo.mockReturnValue(new Promise(() => {}))
    pintar(copia)
    expect(invitar()).toBeEnabled()
    fireEvent.click(invitar())
    expect(screen.getByText('formulario de invitar')).toBeInTheDocument()
  })
})

describe('Equipo: «Llegaste al límite» ya está abierta y llega otro cupo', () => {
  beforeEach(() => {
    simularAnimacionDeSalida('dialog')
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const abierta = async () => {
    const { cliente } = await montar(basicoLleno)
    abrirVentana()
    await ventanaDeBasico()
    const ventana = screen.getByRole('dialog')
    const llega = async (cupo: Partial<SeatStatus>) => {
      m.leerCupo.mockResolvedValue(cupo)
      await act(() => cliente.refetchQueries({ queryKey: ['seatStatus', 'v1'] }))
      await asentar()
    }
    return { ventana, decia: ventana.textContent, llega }
  }

  it('con lugar: se cierra sin cambiar de texto (nunca «Gratis») y, si se vuelve a llenar, no sale sola', async () => {
    const { ventana, decia, llega } = await abierta()
    await llega(conLugar)
    expect(ventana).toHaveAttribute('data-state', 'closed')
    expect(ventana.textContent).toBe(decia)
    terminarAnimacion(ventana)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await llega(basicoLleno)
    await cupoLeido()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('también lleno, con otro plan: sigue abierta y dice lo que decía al abrirse', async () => {
    const { ventana, decia, llega } = await abierta()
    await llega(plusLleno)
    expect(ventana).toHaveAttribute('data-state', 'open')
    expect(ventana.textContent).toBe(decia)
  })
})
