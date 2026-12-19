import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { DASHBOARD_SUPER_CATEGORIES, TPV_SUPER_CATEGORIES } from '@/lib/permissions/permissionGroups'
import PermissionSuperCategory from '../components/PermissionSuperCategory'
import PermissionDetailPanel from '../components/PermissionDetailPanel'
import { DependenciasDelEditorContext, type EditorDeDependencias } from '../components/DependenciasDelEditor'

/**
 * El editor de CONJUNTOS de permisos usa este mismo componente sin las dependencias a la vista: su «Seleccionar Todo» de
 * una categoría a medias sigue COMPLETANDO la categoría, exactamente como en develop (D12: el cambio de «a medias apaga»
 * es sólo del editor de puestos).
 */
const superCategoria = [...DASHBOARD_SUPER_CATEGORIES, ...TPV_SUPER_CATEGORIES].find(c => c.categoryKeys.includes('PAYMENTS'))!

beforeAll(async () => {
  await i18n.changeLanguage('es')
})

describe('PermissionSuperCategory sin dependencias a la vista (conjuntos)', () => {
  it('«Seleccionar Todo» de una categoría a medias sigue completándola', async () => {
    const onChange = vi.fn()
    render(
      <PermissionSuperCategory
        superCategory={superCategoria}
        selectedPermissions={new Set(['payments:read'])}
        defaultPermissions={[]}
        onChange={onChange}
        searchTerm="pagos y transacciones"
        isExpanded
        onToggleExpand={() => {}}
      />,
    )
    const boton = (await screen.findAllByRole('button', { name: 'Seleccionar Todo' }))[0]
    await userEvent.click(boton)
    expect(onChange).toHaveBeenCalledWith('payments:refund', true)
    expect(onChange).not.toHaveBeenCalledWith('payments:read', false)
  })

  it('el interruptor de la categoría en computadora, a medias y sin dependencias a la vista, completa (r3 #5)', async () => {
    const onChange = vi.fn()
    render(
      <PermissionDetailPanel
        categoryKey="PAYMENTS"
        selectedPermissions={new Set(['payments:read'])}
        defaultPermissions={[]}
        impliedMap={new Map()}
        onChange={onChange}
      />,
    )
    await userEvent.click((await screen.findAllByRole('switch'))[0])
    expect(onChange).toHaveBeenCalledWith('payments:refund', true)
    expect(onChange).not.toHaveBeenCalledWith('payments:read', false)
  })
})

// hz:1c2e2347:D3 (Codex r1 #4): el editor de conjuntos ya trae las dependencias a la vista, pero su interruptor «a medias» sigue
// COMPLETANDO la categoría (como antes); lo que arrastra lo pregunta `pedir`.
describe('PermissionSuperCategory y PermissionDetailPanel con dependencias de un conjunto (aMediasCompleta)', () => {
  const editor = (): EditorDeDependencias => ({
    faltan: () => [],
    pedir: vi.fn(),
    pendiente: null,
    confirmar: () => {},
    cancelar: () => {},
    aMediasCompleta: true,
  })

  it('«Seleccionar Todo» a medias pide PRENDER lo que falta de la categoría', async () => {
    const dep = editor()
    render(
      <DependenciasDelEditorContext.Provider value={dep}>
        <PermissionSuperCategory
          superCategory={superCategoria}
          selectedPermissions={new Set(['payments:read'])}
          defaultPermissions={[]}
          onChange={vi.fn()}
          searchTerm="pagos y transacciones"
          isExpanded
          onToggleExpand={() => {}}
        />
      </DependenciasDelEditorContext.Provider>,
    )
    await userEvent.click((await screen.findAllByRole('button', { name: 'Seleccionar Todo' }))[0])
    const [, permisos, prender] = (dep.pedir as any).mock.calls[0]
    expect(prender).toBe(true)
    expect(permisos).toContain('payments:refund')
    expect(permisos).not.toContain('payments:read')
  })

  it('el interruptor de la categoría en computadora, a medias, pide PRENDER lo que falta', async () => {
    const dep = editor()
    render(
      <DependenciasDelEditorContext.Provider value={dep}>
        <PermissionDetailPanel
          categoryKey="PAYMENTS"
          selectedPermissions={new Set(['payments:read'])}
          defaultPermissions={[]}
          impliedMap={new Map()}
          onChange={vi.fn()}
        />
      </DependenciasDelEditorContext.Provider>,
    )
    await userEvent.click((await screen.findAllByRole('switch'))[0])
    const [, permisos, prender] = (dep.pedir as any).mock.calls[0]
    expect(prender).toBe(true)
    expect(permisos).toContain('payments:refund')
    expect(permisos).not.toContain('payments:read')
  })
})

describe('lista «A la persona le queda: X y Z» (hz:58b9ff48:D3)', () => {
  it('arma la lista en el idioma de la app, no en el del navegador', async () => {
    const Original = Intl.ListFormat
    const idiomas: unknown[] = []
    const intl = Intl as any
    intl.ListFormat = function (locale?: unknown, opts?: Intl.ListFormatOptions) {
      idiomas.push(locale)
      return new Original(locale as string, opts)
    }
    render(
      <PermissionDetailPanel
        categoryKey="PAYMENTS"
        selectedPermissions={new Set(['payments:read'])}
        defaultPermissions={[]}
        impliedMap={new Map()}
        onChange={vi.fn()}
      />,
    )
    await screen.findAllByRole('switch')
    intl.ListFormat = Original
    expect(idiomas.length).toBeGreaterThan(0)
    expect(idiomas.every(l => l === 'es')).toBe(true)
  })
})
