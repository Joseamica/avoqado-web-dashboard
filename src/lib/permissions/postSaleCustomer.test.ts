import { describe, expect, it } from 'vitest'
import { StaffRole } from '@/types'
import { hasDefaultPermission, PERMISSION_CATEGORIES } from './defaultPermissions'

describe('asignar el cliente olvidado de una venta cobrada', () => {
  it('lo ofrece de fábrica a gerencia y permite encontrarlo en el editor de roles', () => {
    for (const role of [StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]) {
      expect(hasDefaultPermission(role, 'orders:attach-customer'), role).toBe(true)
    }
    expect(PERMISSION_CATEGORIES.ORDERS.permissions).toContain('orders:attach-customer')
  })

  it('no concede atribución histórica a caja ni a los roles operativos', () => {
    for (const role of [StaffRole.CASHIER, StaffRole.WAITER, StaffRole.HOST, StaffRole.KITCHEN, StaffRole.VIEWER]) {
      expect(hasDefaultPermission(role, 'orders:attach-customer'), role).toBe(false)
    }
  })
})
