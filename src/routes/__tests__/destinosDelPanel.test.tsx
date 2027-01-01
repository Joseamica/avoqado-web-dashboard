import { isValidElement, type ReactElement } from 'react'
import { matchRoutes } from 'react-router-dom'
import { expect, it } from 'vitest'
import { PERMISO_DEL_DESTINO, rutaEnSucursal, type DestinoEnSucursal } from '@/hooks/useOpenVenue'
import { PermissionProtectedRoute } from '../PermissionProtectedRoute'
import { createVenueRoutes } from '../venueRoutes'

/** El último candado de permiso antes de la pantalla. Si una ruta cambia el suyo, la liga del panel tiene que cambiar con ella. */
const candadoDe = (destino: DestinoEnSucursal) =>
  matchRoutes(createVenueRoutes(), rutaEnSucursal('', destino))!
    .map(({ route }) => route.element)
    .filter((e): e is ReactElement<{ permission?: string }> => isValidElement(e) && e.type === PermissionProtectedRoute)
    .pop()?.props.permission

it.each(Object.entries(PERMISO_DEL_DESTINO) as [DestinoEnSucursal, string | null][])(
  'la liga a «%s» pide el permiso de su ruta',
  (destino, permiso) => {
    // Descuentos no lleva candado en la ruta: su permiso es el del menú y el de su lectura en el SERVIDOR.
    const sinCandado = { descuentos: 'reports:read' }[destino as string]
    // El plan de una que no es suya no se ofrece con ningún permiso.
    if (destino === 'planes') expect(permiso).toBeNull()
    else expect(permiso).toBe(candadoDe(destino) ?? sinCandado)
  },
)
