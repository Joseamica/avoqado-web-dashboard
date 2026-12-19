import { beforeAll, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { PermissionDetailPanel } from '../PermissionDetailPanel'
import { DependenciasDelEditorContext, type EditorDeDependencias } from '../DependenciasDelEditor'

/**
 * hz:ca1aa9d3:D2: «Enviar comandos remotos» (`tpv:command`) era a la vez la cabecera del grupo y el permiso; tocarla prendía o
 * apagaba TODO el grupo. Desde hz:30cef9bc:D2 cada comando basta solo, así que el permiso tiene su propia casilla dentro del
 * grupo y la cabecera es sólo el título «Comandos remotos» (que sigue prendiendo o apagando todo, como antes).
 */
const editor = (): EditorDeDependencias => ({
  faltan: () => [],
  pedir: vi.fn(),
  pendiente: null,
  confirmar: () => {},
  cancelar: () => {},
})

const panel = (seleccion: string[], onChange = vi.fn()) => (
  <PermissionDetailPanel categoryKey="TPV" selectedPermissions={new Set(seleccion)} defaultPermissions={[]} onChange={onChange} />
)

beforeAll(async () => {
  await i18n.changeLanguage('es')
})

describe('Casilla «Enviar comandos remotos» propia (hz:ca1aa9d3:D2)', () => {
  it('la cabecera se llama «Comandos remotos» y el permiso tiene su propia casilla', () => {
    render(panel(['tpv:read', 'tpv:command:lock']))
    expect(screen.getByRole('checkbox', { name: 'Comandos remotos' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ })).not.toBeChecked()
  })

  it('en el editor de puestos, tocar «Enviar comandos remotos» pide SÓLO ese permiso', async () => {
    const dep = editor()
    render(
      <DependenciasDelEditorContext.Provider value={dep}>{panel(['tpv:read', 'tpv:command:lock'])}</DependenciasDelEditorContext.Provider>,
    )
    await userEvent.click(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ }))
    expect(dep.pedir).toHaveBeenCalledTimes(1)
    expect(dep.pedir).toHaveBeenCalledWith('tpv:command', ['tpv:command'], true)
  })

  it('apagar «Enviar comandos remotos» deja «Bloquear» prendido', async () => {
    const dep = editor()
    render(
      <DependenciasDelEditorContext.Provider value={dep}>
        {panel(['tpv:read', 'tpv:command', 'tpv:command:lock'])}
      </DependenciasDelEditorContext.Provider>,
    )
    await userEvent.click(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ }))
    expect(dep.pedir).toHaveBeenCalledWith('tpv:command', ['tpv:command'], false)
  })

  it('la cabecera «Comandos remotos» sigue prendiendo todo el grupo, con el permiso incluido', async () => {
    const dep = editor()
    render(
      <DependenciasDelEditorContext.Provider value={dep}>{panel(['tpv:read', 'tpv:command:lock'])}</DependenciasDelEditorContext.Provider>,
    )
    await userEvent.click(screen.getByRole('checkbox', { name: 'Comandos remotos' }))
    const [ancla, permisos, prender] = (dep.pedir as any).mock.calls[0]
    expect(ancla).toBe('grupo:tpv:command')
    expect(prender).toBe(true)
    expect(permisos).toContain('tpv:command')
    expect(permisos).toContain('tpv:command:restart')
    expect(permisos).not.toContain('tpv:command:lock')
  })

  it('sin dependencias a la vista (conjuntos), la casilla cambia sólo ese permiso', async () => {
    const onChange = vi.fn()
    render(panel(['tpv:read', 'tpv:command:lock'], onChange))
    await userEvent.click(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('tpv:command', true)
  })

  it('con una búsqueda que esconde el permiso madre, la cabecera sigue llamándose «Comandos remotos» (Codex r1 #1)', () => {
    render(
      <PermissionDetailPanel
        categoryKey="TPV"
        selectedPermissions={new Set(['tpv:read'])}
        defaultPermissions={[]}
        onChange={vi.fn()}
        searchTerm="remotamente"
      />,
    )
    expect(screen.getByRole('checkbox', { name: 'Comandos remotos' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /^Enviar comandos remotos/ })).not.toBeInTheDocument()
  })

  it('el grupo se abre con el teclado y deja ver la casilla «Enviar comandos remotos» (Codex r1 #2)', async () => {
    render(panel(['tpv:read']))
    expect(screen.queryByRole('checkbox', { name: /^Enviar comandos remotos/ })).not.toBeInTheDocument()
    const abrir = screen.getByRole('button', { name: /Comandos remotos/ })
    expect(abrir).toHaveAttribute('aria-expanded', 'false')
    abrir.focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Comandos remotos/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('apagar la última casilla prendida del grupo no lo cierra: el teclado no pierde su lugar (Codex r2 #2)', async () => {
    function ConEstado() {
      const [seleccion, setSeleccion] = useState(new Set(['tpv:read', 'tpv:command']))
      return (
        <PermissionDetailPanel
          categoryKey="TPV"
          selectedPermissions={seleccion}
          defaultPermissions={[]}
          onChange={(p, prender) =>
            setSeleccion(prev => {
              const s = new Set(prev)
              if (prender) s.add(p)
              else s.delete(p)
              return s
            })
          }
        />
      )
    }
    render(<ConEstado />)
    const casilla = screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ })
    casilla.focus()
    await userEvent.keyboard(' ')
    expect(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ })).toHaveFocus()
    expect(screen.getByRole('button', { name: /Comandos remotos/ })).toHaveAttribute('aria-expanded', 'true')
  })
})
