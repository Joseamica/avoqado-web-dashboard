import { deriveBusinessCategory } from '@/config/sector-terminology'
import type { BusinessCategory } from '@/types'

/** Los giros que se apartan de su categoría. Las llaves son de `reviews:settings.question.suggestions`. */
const POR_GIRO: Record<string, string[]> = {
  RESTAURANT: ['food', 'service'],
  HOTEL_RESTAURANT: ['food', 'service'],
  BAR: ['drinks', 'ambience'],
  FITNESS: ['class', 'coach'],
  FITNESS_STUDIO: ['class', 'coach'],
  CLINIC: ['attention', 'punctuality'],
  VETERINARY: ['attention', 'punctuality'],
  AUTO_SERVICE: ['result', 'punctuality'],
  LAUNDRY: ['result', 'punctuality'],
  REPAIR_SHOP: ['result', 'punctuality'],
}
const POR_CATEGORIA: Partial<Record<BusinessCategory, string[]>> = {
  FOOD_SERVICE: ['food', 'speed'],
  RETAIL: ['found', 'attention'],
  SERVICES: ['result', 'attention'],
  HOSPITALITY: ['cleanliness', 'attention'],
  ENTERTAINMENT: ['place', 'attention'],
}

/** Lo que se le sugiere preguntar a cada giro (founder, 27-dic-2026: «inteligente y por venue.type»). Nunca se agregan solas. */
export const preguntasDelGiro = (giro: string | undefined): string[] =>
  POR_GIRO[giro ?? ''] ?? POR_CATEGORIA[deriveBusinessCategory(giro)] ?? ['attention', 'result']
