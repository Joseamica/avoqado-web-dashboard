import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { rutaEnSucursal, type DestinoEnSucursal, type FiltrosDelDestino } from '@/hooks/useOpenVenue'
import type { RenglonDeSucursal } from '@/services/businessPanel.service'
import type { Venue } from '@/types'

/** Lo que hace la pantalla al abrir una sucursal; sin ella, el enlace navega normal. */
export type AbrirSucursal = (slug: string, destino: DestinoEnSucursal, filtros?: FiltrosDelDestino) => void

/** El único lugar desde donde el panel abre una sucursal. Es un enlace de verdad; el de una cerrada no existe (el SERVIDOR no deja entrar). */
export function VenueLink({
  venue,
  destino,
  filtros,
  onOpenVenue,
  className,
  children,
}: {
  venue: Pick<RenglonDeSucursal, 'slug' | 'state'> | undefined
  destino: DestinoEnSucursal
  filtros?: FiltrosDelDestino
  onOpenVenue?: AbrirSucursal
  className?: string
  children: ReactNode
}) {
  const { getVenueBySlug, getVenueBasePath } = useAuth()
  if (!venue || venue.state === 'closed') return null
  const { slug } = venue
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
