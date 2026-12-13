import { describe, expect, it } from 'vitest'
import { enseñaLaOrgEnElSelector, orgsDeDuenaSinSucursales } from '../organizationOwner'

// hz:f65dda20:D4 (dirección C): el selector de sucursales ofrece «Ir a org» a la dueña por membresía con fichas ADMIN,
// sin cambiar nada para quien ya lo veía o no lo veía.
const duenaPorMembresia = { role: 'ADMIN', organizationMemberships: [{ organizationId: 'org-b', role: 'OWNER' }] } as any
const admin = { role: 'ADMIN', organizationMemberships: [{ organizationId: 'org-b', role: 'MEMBER' }] } as any
const fichaAdminEnB = [{ organizationId: 'org-b', role: 'ADMIN' }] as any
const fichaOwnerEnB = [{ organizationId: 'org-b', role: 'OWNER' }] as any

describe('enseñaLaOrgEnElSelector', () => {
  it('la dueña por membresía con UNA sola tienda en esa org: sí, aunque su sucursal activa sea de otra org', () => {
    expect(enseñaLaOrgEnElSelector(duenaPorMembresia, fichaAdminEnB, 'org-b', 1)).toBe(true)
  })
  it('un ADMIN que no es dueño: no', () => {
    expect(enseñaLaOrgEnElSelector(admin, fichaAdminEnB, 'org-b', 1)).toBe(false)
  })
  it('dueña con ficha OWNER y una sola tienda: como hoy, sin encabezado', () => {
    expect(enseñaLaOrgEnElSelector({ role: 'OWNER', organizationMemberships: [] } as any, fichaOwnerEnB, 'org-b', 1)).toBe(false)
  })
  it('dos o más tiendas: como hoy, con encabezado', () => {
    expect(enseñaLaOrgEnElSelector(admin, fichaAdminEnB, 'org-b', 2)).toBe(true)
  })
})

describe('orgsDeDuenaSinSucursales', () => {
  const user = {
    organizationMemberships: [
      { organizationId: 'org-a', organizationName: 'A', role: 'MEMBER' },
      { organizationId: 'org-b', organizationName: 'B', role: 'OWNER' },
      { organizationId: 'org-c', organizationName: 'C', role: 'OWNER' },
    ],
  } as any
  it('sólo las de dueña sin ninguna sucursal en el perfil', () => {
    expect(orgsDeDuenaSinSucursales(user, [{ organizationId: 'org-c', role: 'ADMIN' }] as any)).toEqual([{ orgId: 'org-b', orgName: 'B' }])
  })
})
