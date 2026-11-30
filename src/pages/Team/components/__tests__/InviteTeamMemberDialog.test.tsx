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

const m = vi.hoisted(() => ({ invitar: vi.fn() }))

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
  useAuth: () => ({ user: { role: 'OWNER' }, staffInfo: { role: 'OWNER' }, allVenues: [] }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => ({ getDisplayName: (role: string) => role, isRoleActive: () => true }),
}))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: false, enabledFeatures: [] }) }))
vi.mock('@/services/team.service', () => ({ default: { inviteTeamMember: (...a: unknown[]) => m.invitar(...a) } }))
vi.mock('@/services/storesAnalysis.service', () => ({ getTeam: vi.fn() }))
vi.mock('@/services/superadmin-staff.service', () => ({ resetPassword: vi.fn() }))
vi.mock('../RoleAccessPreview', () => ({ RoleAccessPreview: () => null }))

import InviteTeamMemberDialog from '../InviteTeamMemberDialog'

const AMBOS =
  'Escribe sólo uno. Con PIN entra hoy a la terminal y al POS, sin correo. Con correo le llega una invitación para entrar al panel.'

function montar() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InviteTeamMemberDialog open onClose={() => undefined} venueId="v1" onSuccess={() => undefined} />
    </QueryClientProvider>,
  )
}
const campo = (id: string) => document.querySelector(`#${id}`) as HTMLInputElement
const escribir = (id: string, texto: string) => userEvent.type(campo(id), texto)
const rol = async () => {
  await userEvent.click(document.querySelector('[data-tour="team-invite-role"]') as HTMLElement)
  await userEvent.click(await screen.findByRole('option', { name: /WAITER/ }))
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
})
