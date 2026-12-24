import { convertirUnidad } from '@/pages/Inventory/recipeUnits'
import { Unit } from '@/types'

/** Un envase es la pieza entera: «Unidad» de algo guardado por frasco bajaría el frasco. Ahí sólo va el suyo, como en la tablet (D6). */
const ENVASES = new Set(['BOX', 'BAG', 'BOTTLE', 'CAN', 'JAR'])

/**
 * hz:e8c8a280:D4: las unidades que se le pueden poner a un extra según la de su ingrediente. Con una que no se convierte (ml de algo en
 * kg), al vender no baja del inventario. La del ingrediente va siempre, aunque no esté en `Unit` (pieza, metro…), y la ya guardada se
 * queda aunque no sirva: que se vea cuál es y la cambie la persona.
 */
export const unidadesDelExtra = (delIngrediente: string, guardada: string | null = null): string[] =>
  [...new Set<string>([...Object.values(Unit), delIngrediente, guardada || delIngrediente])].filter(
    unit =>
      unit === delIngrediente || unit === guardada || (!ENVASES.has(delIngrediente) && convertirUnidad(1, unit, delIngrediente) !== null),
  )
