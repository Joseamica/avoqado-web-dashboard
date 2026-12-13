import { describe, expect, it } from 'vitest'
import { orgTieneModulo } from '../modulosDeLaOrg'

const tiendaSinModulo = { organizationId: 'org-b', modules: [{ module: { code: 'TEAM' }, enabled: true }] }
const tiendaConWL = { organizationId: 'org-b', modules: [{ module: { code: 'WHITE_LABEL_DASHBOARD' }, enabled: true }] }

describe('orgTieneModulo', () => {
  it('por las cifras de la org aunque su tienda del perfil no lo tenga', () => {
    expect(orgTieneModulo([tiendaSinModulo], 'org-b', ['SERIALIZED_INVENTORY'], 'SERIALIZED_INVENTORY')).toBe(true)
  })
  it('sin cifras (SERVIDOR viejo): por las tiendas del perfil, como antes', () => {
    expect(orgTieneModulo([tiendaConWL], 'org-b', undefined, 'WHITE_LABEL_DASHBOARD')).toBe(true)
    expect(orgTieneModulo([tiendaSinModulo], 'org-b', undefined, 'WHITE_LABEL_DASHBOARD')).toBe(false)
  })
  it('las tiendas de OTRA org no cuentan', () => {
    expect(orgTieneModulo([tiendaConWL], 'org-a', [], 'WHITE_LABEL_DASHBOARD')).toBe(false)
  })
})
