const PUESTOS: Record<string, number> = {
  SUPERADMIN: 100,
  OWNER: 90,
  ADMIN: 80,
  MANAGER: 70,
  CASHIER: 60,
  WAITER: 50,
  KITCHEN: 40,
  HOST: 30,
  VIEWER: 10,
}

type Sucursal = { slug: string; role?: string | null; status?: string | null }

export const sucursalOpera = (v: Pick<Sucursal, 'status'>) => !['SUSPENDED', 'ADMIN_SUSPENDED', 'CLOSED'].includes(v.status ?? '')

/**
 * A qué sucursal se entra (login, `/` y las ligas `/go/…`): la última usada; si no, donde se tiene el puesto más alto.
 * A una suspendida sólo si no hay otra que opere: el login del dueño ya las trae (hz:627e2d60:D8).
 */
export function sucursalAlEntrar<T extends Sucursal>(venues: T[]): T | undefined {
  const operan = venues.filter(sucursalOpera)
  const candidatas = operan.length ? operan : venues
  const ultima = localStorage.getItem('avoqado_current_venue_slug')
  return (
    candidatas.find(v => v.slug === ultima) ??
    [...candidatas].sort((a, b) => (PUESTOS[b.role ?? ''] ?? 0) - (PUESTOS[a.role ?? ''] ?? 0))[0]
  )
}
