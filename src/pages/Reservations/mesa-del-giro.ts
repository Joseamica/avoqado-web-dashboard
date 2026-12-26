import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { deriveBusinessCategory, getSectorTerms } from '@/config/sector-terminology'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { tableName } from '@/lib/tableName'
import { VenueType } from '@/types'
import type { Reservation } from '@/types/reservation'

/**
 * La mesa de una reserva según el giro (hz:0ce0cab8:D7). En comida siempre sale y dice «Mesa»; en los demás giros sale sólo si
 * hay un dato que enseñar, con la palabra de `sector-terminology` («Estación», «Habitación»…).
 */
export function useMesaDelGiro() {
  const { t, i18n } = useTranslation('reservations')
  const { venue } = useCurrentVenue()
  const giro = deriveBusinessCategory(venue?.type)
  const esComida = giro === 'FOOD_SERVICE'
  // La palabra del giro no nombra lo que se reserva: en una tienda sería «Caja» y en un antro «Sala». Se quedan con «Mesa».
  const diceMesa = esComida || giro === 'RETAIL' || venue?.type === VenueType.NIGHTCLUB
  const palabra = diceMesa ? t('form.fields.table') : getSectorTerms(giro, i18n.language).table

  /** «Mesa 3», «Estación 3»; un nombre que escribió el negocio («Cabina azul») se respeta. */
  const nombre = useCallback(
    (numero: string | number): string => {
      if (diceMesa) return tableName(t, numero)
      return /\p{L}{2}/u.test(String(numero)) ? String(numero) : `${palabra} ${numero}`
    },
    [diceMesa, palabra, t],
  )

  return {
    esComida,
    // En comida y en un antro se aparta una mesa: «Reserva», no «Cita» (glosario; hz:dfe25992:D35). Es el `context` de i18next.
    contexto: esComida || venue?.type === VenueType.NIGHTCLUB ? 'mesa' : undefined,
    palabra,
    nombre,
    seEnsena: (reservas: Reservation[]): boolean => esComida || reservas.some(r => r.table),
  }
}
