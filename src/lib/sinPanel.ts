import { matchPath } from 'react-router-dom'
import type { SessionVenue, User } from '@/types'

/**
 * «Entrar al panel (computadora)» (hz:e255fb63:D1). El SERVIDOR manda `panel: false` en la sucursal donde la persona cobra pero no entra al
 * panel. Se aparta al LEER la sesión: el selector, las redirecciones y las pantallas ven sólo las que sí abre, sin acordarse de esto.
 * Sin el campo (o con un SERVIDOR anterior) entra, como siempre.
 */
export function separarSinPanel<T extends { user: User | null }>(estado: T): T {
  const venues = estado?.user?.venues
  if (!venues?.some(v => v.panel === false)) return estado
  return {
    ...estado,
    user: { ...estado.user!, venues: venues.filter(v => v.panel !== false), sinPanel: venues.filter(v => v.panel === false) },
  }
}

/** La sucursal cerrada para esta persona en esta dirección: la de la liga o, si no abre ninguna, la primera. `null` = puede seguir. */
export function sucursalSinPanel(user: Pick<User, 'venues' | 'sinPanel'> | null | undefined, pathname: string): SessionVenue | null {
  if (!user?.sinPanel?.length) return null
  const slug = (matchPath('/venues/:slug/*', pathname) ?? matchPath('/wl/venues/:slug/*', pathname))?.params.slug
  return user.sinPanel.find(v => v.slug === slug) ?? (sinNingunPanel(user) ? user.sinPanel[0] : null)
}

/** Ninguna de sus sucursales le abre el panel. */
export const sinNingunPanel = (user: Pick<User, 'venues' | 'sinPanel'> | null | undefined) =>
  !!user?.sinPanel?.length && user.venues.length === 0

// El 403 `PANEL_SIN_ACCESO` llega en cualquier petición: `api.ts` avisa y `AuthContext` vuelve a leer la sesión, que es la que decide.
const oyentes = new Set<() => void>()
export const PANEL_SIN_ACCESO = 'PANEL_SIN_ACCESO'
export const avisarSinPanel = () => oyentes.forEach(f => f())
export const alPerderElPanel = (f: () => void) => {
  oyentes.add(f)
  return () => void oyentes.delete(f)
}
