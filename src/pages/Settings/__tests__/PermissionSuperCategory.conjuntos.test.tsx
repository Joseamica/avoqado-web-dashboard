import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { DASHBOARD_SUPER_CATEGORIES, TPV_SUPER_CATEGORIES } from '@/lib/permissions/permissionGroups'
import PermissionSuperCategory from '../components/PermissionSuperCategory'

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
})
