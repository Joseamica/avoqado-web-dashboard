/**
 * «Agregar al equipo»: una sola forma (PIN o correo). Se prueba con el diálogo que pintan Teams y OrganizationTeam
 * (título + botón principal + formulario real), con los textos reales de es/team.json.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Element.prototype.scrollIntoView = () => {}

const m = vi.hoisted(() => ({ invitar: vi.fn(), pendientes: vi.fn(), reenviar: vi.fn(), toast: vi.fn(), sucursales: [] as { id: string }[] }))

vi.mock('react-i18next', async () => {
  const es = (await import('@/locales/es/team.json')).default as Record<string, unknown>
  const t = (key: string, opts?: Record<string, string>) => {
    const v = key.split('.').reduce<any>((o, k) => o?.[k], es)
    const s = typeof v === 'string' ? v : (opts?.defaultValue ?? key)
    return s.replace(/{{(\w+)}}/g, (_, k) => opts?.[k] ?? '')
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }), initReactI18next: { type: '3rdParty', init: () => {} } }
})
vi.mock('@/context/AuthContext', () => ({
  // La dueña de la ORGANIZACIÓN (hz:f65dda20:D3): sólo ella ve «Propietario» y «todos». La de una sucursal, en
  // InviteTeamMemberForm.propietario.test.tsx.
  useAuth: () => ({
    user: { role: 'OWNER', organizationMemberships: [{ organizationId: 'org1', role: 'OWNER' }] },
    staffInfo: { role: 'OWNER' },
    allVenues: m.sucursales.map(v => ({ organizationId: 'org1', ...v })),
    activeVenue: { organizationId: 'org1' },
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => ({ getDisplayName: (role: string) => role, isRoleActive: () => true }),
}))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: false, enabledFeatures: [] }) }))
vi.mock('@/services/team.service', () => ({ default: {
    inviteTeamMember: (...a: unknown[]) => m.invitar(...a),
    getPendingInvitations: (...a: unknown[]) => m.pendientes(...a),
    resendInvitation: (...a: unknown[]) => m.reenviar(...a),
  },
}))
vi.mock('@/services/storesAnalysis.service', () => ({ getTeam: vi.fn() }))
vi.mock('@/services/superadmin-staff.service', () => ({ resetPassword: vi.fn() }))
vi.mock('../RoleAccessPreview', () => ({ RoleAccessPreview: () => null }))

import InviteTeamMemberDialog from '../InviteTeamMemberDialog'

const AMBOS =
  'Escribe sólo uno. Con PIN entra hoy a la terminal y al POS, sin correo. Con correo le llega una invitación para entrar al panel.'

function montar(onSeatCapReached?: (mensaje: string) => void) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InviteTeamMemberDialog open onClose={() => undefined} venueId="v1" onSuccess={() => undefined} onSeatCapReached={onSeatCapReached} />
    </QueryClientProvider>,
  )
}
const campo = (id: string) => document.querySelector(`#${id}`) as HTMLInputElement
const escribir = (id: string, texto: string) => userEvent.type(campo(id), texto)
const rol = async (nombre = 'WAITER') => {
  await userEvent.click(document.querySelector('[data-tour="team-invite-role"]') as HTMLElement)
  await userEvent.click(await screen.findByRole('option', { name: nombre }))
}
const datos = async () => {
  await rol()
  await escribir('firstName', 'Ana')
  await escribir('lastName', 'López')
}
const boton = (nombre: string) => screen.getByRole('button', { name: nombre })

describe('Agregar al equipo: una sola forma', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.sucursales = []
    m.invitar.mockResolvedValue({ isTPVOnly: true, invitation: { email: '' } })
  })

  it('título «Agregar al equipo», sin tarjetas y, sin PIN ni correo, botón apagado con su aviso', async () => {
    montar()
    expect(screen.getByText('Datos de la persona')).toBeInTheDocument()
    expect(screen.getByText('Cómo va a entrar')).toBeInTheDocument()
    expect(screen.queryByText('Con correo')).not.toBeInTheDocument()
    expect(screen.queryByText('Solo TPV')).not.toBeInTheDocument()
    await datos()
    expect(screen.getByText('Escribe un PIN o un correo para poder agregarlo.')).toBeInTheDocument()
    expect(boton('Agregar al equipo')).toBeDisabled()
    expect(screen.getAllByText('Agregar al equipo').length).toBeGreaterThan(0)
  })

  it('PIN 4821 → manda tpv-only con pin y sin correo; el resumen dice cómo entra', async () => {
    montar()
    await datos()
    await escribir('pin', '4821')
    expect(await screen.findByText('Así va a entrar Ana')).toBeInTheDocument()
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    expect(m.invitar).toHaveBeenCalledWith('v1', { firstName: 'Ana', lastName: 'López', role: 'WAITER', type: 'tpv-only', pin: '4821' })
    expect(Object.keys(m.invitar.mock.calls[0][1])).not.toContain('email')
  })

  it('sólo correo → invitación, botón «Mandar invitación» y aparecen mensaje y «Pedirle PIN al aceptar»', async () => {
    montar()
    await datos()
    await escribir('email', 'Ana@Example.com')
    expect(await screen.findByLabelText('Mensaje en el correo (opcional)')).toBeInTheDocument()
    expect(screen.getByText('Pedirle PIN al aceptar')).toBeInTheDocument()
    await waitFor(() => expect(boton('Mandar invitación')).toBeEnabled())
    await userEvent.click(boton('Mandar invitación'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    expect(m.invitar).toHaveBeenCalledWith('v1', {
      firstName: 'Ana',
      lastName: 'López',
      role: 'WAITER',
      type: 'email',
      email: 'ana@example.com',
    })
  })

  it('el resumen con correo dice cuándo tiene PIN y que sirve sólo en esta sucursal', async () => {
    montar()
    await datos()
    await escribir('email', 'ana@example.com')
    expect(
      await screen.findByText(
        'Terminal y POS: el PIN no es obligatorio; si se queda sin PIN aquí, se lo pones en «Editar». Sirve sólo en esta sucursal.',
      ),
    ).toBeInTheDocument()
    // Decisión A: el PIN nuevo que elija al aceptar gana en esta sucursal; si no, los que ya tenía se quedan donde su acceso
    // sigue activo y no donde estaba inactivo (Codex r4 #6).
    const pinesPrevios =
      'Si ya estaba en el equipo: si elige un PIN nuevo al aceptar, ése es el que sirve en esta sucursal. En lo demás, donde su acceso sigue activo conserva su PIN; donde estaba inactivo (dado de baja o suspendido por el límite del plan), vuelve sin PIN.'
    expect(screen.getByText(pinesPrevios)).toBeInTheDocument()
    await userEvent.click(document.querySelector('#requirePin') as HTMLElement)
    expect(screen.getByText('Terminal y POS: crea su PIN al aceptar. Sirve sólo en esta sucursal.')).toBeInTheDocument()
    expect(screen.getByText(pinesPrevios)).toBeInTheDocument()
  })

  it('los dos → aviso, botón apagado; «Quitar el correo» deja sólo el PIN', async () => {
    montar()
    await datos()
    await escribir('pin', '4821')
    await escribir('email', 'ana@example.com')
    expect(await screen.findByText(AMBOS)).toBeInTheDocument()
    expect(boton('Agregar al equipo')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar el correo' }))
    expect(campo('email').value).toBe('')
    expect(campo('pin').value).toBe('4821')
    expect(screen.queryByText(AMBOS)).not.toBeInTheDocument()
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
  })

  it('«Quitar el PIN» → «Mandar invitación» y la petición NO lleva pin', async () => {
    montar()
    await datos()
    await escribir('pin', '4821')
    await escribir('email', 'ana@example.com')
    await userEvent.click(await screen.findByRole('button', { name: 'Quitar el PIN' }))
    await waitFor(() => expect(boton('Mandar invitación')).toBeEnabled())
    await userEvent.click(boton('Mandar invitación'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    const cuerpo = m.invitar.mock.calls[0][1]
    expect(cuerpo).toStrictEqual({ firstName: 'Ana', lastName: 'López', role: 'WAITER', type: 'email', email: 'ana@example.com' })
    expect('pin' in cuerpo).toBe(false)
  })

  it('un PIN de 8 números no deja agregar', async () => {
    montar()
    await datos()
    await escribir('pin', '12345678')
    await new Promise(r => setTimeout(r, 0))
    expect(boton('Agregar al equipo')).toBeDisabled()
  })

  it('pegar «12-34» deja «1234» en el valor del formulario: botón listo y la petición lleva pin 1234', async () => {
    montar()
    await datos()
    await userEvent.click(campo('pin'))
    await userEvent.paste('12-34')
    expect(campo('pin').value).toBe('1234')
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    expect(m.invitar.mock.calls[0][1]).toStrictEqual({ firstName: 'Ana', lastName: 'López', role: 'WAITER', type: 'tpv-only', pin: '1234' })
  })

  it('una letra suelta en el PIN y luego un correo NO dicen «Escribe sólo uno»', async () => {
    montar()
    await datos()
    await userEvent.click(campo('pin'))
    await userEvent.paste('a')
    await escribir('email', 'ana@example.com')
    expect(screen.queryByText(AMBOS)).not.toBeInTheDocument()
    await waitFor(() => expect(boton('Mandar invitación')).toBeEnabled())
  })

  it('mientras envía el botón está apagado y un doble clic manda UNA petición', async () => {
    let liberar: (v: unknown) => void = () => undefined
    m.invitar.mockReturnValue(new Promise(r => (liberar = r)))
    montar()
    await datos()
    await escribir('pin', '4821')
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.dblClick(boton('Agregar al equipo'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: /Enviando/ })).toBeDisabled()
    liberar({ isTPVOnly: true, invitation: { email: '' } })
    await new Promise(r => setTimeout(r, 0))
    expect(m.invitar).toHaveBeenCalledTimes(1)
  })

  // El texto completo del SERVIDOR: dice «invitaciones pendientes» y aun así no es el caso de reenviar una invitación.
  const PLAN_LLENO =
    'Llegaste al límite de 3 usuarios de tu plan Básico (incluye invitaciones pendientes). Mejora tu plan para agregar más usuarios.'
  const agregarConElPlanLleno = async (onSeatCapReached?: (mensaje: string) => void) => {
    m.invitar.mockRejectedValue({ response: { status: 403, data: { code: 'SEAT_CAP_REACHED', message: PLAN_LLENO } } })
    montar(onSeatCapReached)
    await datos()
    await escribir('pin', '4821')
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
  }

  it('plan lleno: el mensaje del SERVIDOR, que nombra el plan, llega a la pantalla que abrió la forma, sin aviso rojo', async () => {
    const onSeatCapReached = vi.fn()
    await agregarConElPlanLleno(onSeatCapReached)
    await waitFor(() => expect(onSeatCapReached.mock.calls).toEqual([[PLAN_LLENO]]))
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('plan lleno sin nadie que lo escuche (el «Equipo» de la organización): lo dice el aviso rojo de siempre', async () => {
    await agregarConElPlanLleno()
    // `error` es la clave de «Error» en common.json; aquí sólo se leen los textos de team.json.
    await waitFor(() => expect(m.toast.mock.calls).toEqual([[{ title: 'error', description: PLAN_LLENO, variant: 'destructive' }]]))
  })

  it('«Dar acceso a todas las sucursales» sólo para dueño o administrador (el SERVIDOR lo aplica desde ADMIN)', async () => {
    m.sucursales = [{ id: 'v1' }, { id: 'v2' }]
    montar()
    await rol('MANAGER')
    expect(screen.queryByText('Dar acceso a todas las sucursales')).not.toBeInTheDocument()
    await rol('ADMIN')
    expect(screen.getByText('Dar acceso a todas las sucursales')).toBeInTheDocument()
    await rol('OWNER')
    expect(screen.getByText('Dar acceso a todas las sucursales')).toBeInTheDocument()
  })

  it('con una sola sucursal en la sesión, la casilla no aparece (como antes: cuenta las sucursales que ves)', async () => {
    m.sucursales = [{ id: 'v1' }]
    montar()
    await rol('ADMIN')
    expect(screen.queryByText('Dar acceso a todas las sucursales')).not.toBeInTheDocument()
  })

  it('un mensaje de más de 500 escrito con correo no bloquea el alta por PIN después de «Quitar el correo»', async () => {
    montar()
    await datos()
    await escribir('email', 'ana@example.com')
    await userEvent.click(await screen.findByLabelText('Mensaje en el correo (opcional)'))
    await userEvent.paste('x'.repeat(501))
    await escribir('pin', '4821')
    await userEvent.click(await screen.findByRole('button', { name: 'Quitar el correo' }))
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    expect(m.invitar.mock.calls[0][1]).toStrictEqual({ firstName: 'Ana', lastName: 'López', role: 'WAITER', type: 'tpv-only', pin: '4821' })
  })

  it('«Nuevo PIN» de un conflicto: con 8 números dice por qué en cuanto se escribe', async () => {
    m.invitar.mockResolvedValue({
      isTPVOnly: true,
      invitation: { email: '' },
      venuesAssigned: 2,
      pinConflicts: [{ venueId: 'v2', venueName: 'Sucursal Norte', staffVenueId: 'sv2', conflictWith: 'Luis Pérez' }],
    })
    montar()
    await datos()
    await escribir('pin', '4821')
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
    const nuevo = await screen.findByPlaceholderText('Nuevo PIN')
    await userEvent.type(nuevo, '12345678')
    expect(
      screen.getByText('Un PIN de 8 números no sirve: la terminal lo usa para el acceso de soporte. Usa 4 a 7, 9 o 10.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeDisabled()
  })

  it('pegar «1234-567890» en el PIN manda los 10 dígitos (el guion no cuenta para el tope)', async () => {
    montar()
    await datos()
    await userEvent.click(campo('pin'))
    await userEvent.paste('1234-567890')
    expect(campo('pin').value).toBe('1234567890')
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
    await waitFor(() => expect(m.invitar).toHaveBeenCalledTimes(1))
    expect(m.invitar.mock.calls[0][1]).toMatchObject({ type: 'tpv-only', pin: '1234567890' })
  })

  it('pegar «12-34-56-78» en el PIN deja 12345678 y dice por qué no sirve', async () => {
    montar()
    await datos()
    await userEvent.click(campo('pin'))
    await userEvent.paste('12-34-56-78')
    expect(campo('pin').value).toBe('12345678')
    // El formulario valida al salir del campo (modo onTouched).
    await userEvent.tab()
    expect(
      await screen.findByText('Un PIN de 8 números no sirve: la terminal lo usa para el acceso de soporte. Usa 4 a 7, 9 o 10.'),
    ).toBeInTheDocument()
    expect(boton('Agregar al equipo')).toBeDisabled()
  })

  it('«Nuevo PIN» de un conflicto: pegar «1234-567890» deja los 10 dígitos; con 11 dice el formato', async () => {
    m.invitar.mockResolvedValue({
      isTPVOnly: true,
      invitation: { email: '' },
      venuesAssigned: 2,
      pinConflicts: [{ venueId: 'v2', venueName: 'Sucursal Norte', staffVenueId: 'sv2', conflictWith: 'Luis Pérez' }],
    })
    montar()
    await datos()
    await escribir('pin', '4821')
    await waitFor(() => expect(boton('Agregar al equipo')).toBeEnabled())
    await userEvent.click(boton('Agregar al equipo'))
    const nuevo = (await screen.findByPlaceholderText('Nuevo PIN')) as HTMLInputElement
    await userEvent.click(nuevo)
    await userEvent.paste('1234-567890')
    expect(nuevo.value).toBe('1234567890')
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeEnabled()
    await userEvent.type(nuevo, '1')
    expect(nuevo.value).toBe('12345678901')
    expect(screen.getByText('El PIN debe tener entre 4 y 10 dígitos')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeDisabled()
  })
})

it('mientras se reenvía la invitación pendiente no se cierra: su respuesta cerraba la siguiente (hz:fefe1a4f:D4)', async () => {
  m.invitar.mockRejectedValue({ response: { status: 409, data: { message: 'Ya hay una invitación pendiente', email: 'ana@ejemplo.com' } } })
  m.pendientes.mockResolvedValue({ data: [{ id: 'inv1', email: 'ana@ejemplo.com' }] })
  let contestar: (v: unknown) => void = () => {}
  m.reenviar.mockImplementation(() => new Promise(r => (contestar = r)))
  const cerro = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InviteTeamMemberDialog open onClose={cerro} venueId="v1" onSuccess={() => undefined} />
    </QueryClientProvider>,
  )
  await datos()
  await escribir('email', 'ana@ejemplo.com')
  await userEvent.click(boton('Mandar invitación'))
  await userEvent.click(await screen.findByRole('button', { name: 'Reenviar invitación' }))
  await waitFor(() => expect(m.reenviar).toHaveBeenCalledWith('v1', 'inv1'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await userEvent.keyboard('{Escape}')
  expect(cerro).not.toHaveBeenCalled()
  contestar({})
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
})
