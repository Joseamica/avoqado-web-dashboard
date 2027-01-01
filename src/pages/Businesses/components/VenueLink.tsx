import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { PERMISO_DEL_DESTINO, rutaEnSucursal, type DestinoEnSucursal, type FiltrosDelDestino } from '@/hooks/useOpenVenue'
import { concede } from '@/lib/permissions/comodines'
import type { RenglonDeSucursal } from '@/services/businessPanel.service'
import type { Venue } from '@/types'

/** Lo que hace la pantalla al abrir una sucursal; sin ella, el enlace navega normal. */
export type AbrirSucursal = (slug: string, destino: DestinoEnSucursal, filtros?: FiltrosDelDestino) => void

/**
 * El único lugar desde donde el panel abre una sucursal. Es un enlace de verdad; no existe el de una cerrada (el SERVIDOR no deja entrar)
 * ni, en una que no es suya, el de una página que su puesto ahí no abre.
 */
export function VenueLink({
  venue,
  destino,
  filtros,
  ajena = false,
  sinLiga = null,
  onOpenVenue,
  className,
  children,
}: {
  venue: Pick<RenglonDeSucursal, 'slug' | 'state'> | undefined
  destino: DestinoEnSucursal
  filtros?: FiltrosDelDestino
  /** La ve sin ser su dueño (`esAjena`). */
  ajena?: boolean
  /** Lo que queda donde no hay enlace. */
  sinLiga?: ReactNode
  onOpenVenue?: AbrirSucursal
  className?: string
  children: ReactNode
}) {
  const { user, getVenueBySlug, getVenueBasePath } = useAuth()
  if (!venue || venue.state === 'closed') return sinLiga
  const { slug } = venue
  if (ajena) {
    const permiso = PERMISO_DEL_DESTINO[destino]
    const suyos = user?.venues.find(v => v.slug === slug)?.permissions ?? []
    if (!permiso || !concede(suyos, permiso)) return sinLiga
  }
  return (
    <Link
      to={rutaEnSucursal(getVenueBasePath(getVenueBySlug(slug) ?? ({ slug } as Venue)), destino, filtros)}
      className={className}
      onClick={evento => {
        // Con Ctrl, Cmd, Mayús o Alt lo abre el navegador (otra pestaña).
        if (!onOpenVenue || evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey) return
        evento.preventDefault()
        onOpenVenue(slug, destino, filtros)
      }}
    >
      {children}
    </Link>
  )
}
