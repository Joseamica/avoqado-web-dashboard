import { deriveBusinessCategory } from '@/config/sector-terminology'
import type { BusinessCategory } from '@/types'

const GIRO_DESTACADO: Partial<Record<BusinessCategory, string>> = { FOOD_SERVICE: 'restaurants', RETAIL: 'retail', SERVICES: 'services' }

/** Las funciones que se nombran primero en la tarjeta de un plan, según el giro (`destacadasPorGiro` de la oferta pública). */
export const destacadasDelGiro = (porGiro: Record<string, string[]> | undefined, tipo: string | null | undefined): string[] =>
  (tipo && porGiro?.[GIRO_DESTACADO[deriveBusinessCategory(tipo)] ?? '']) || []
