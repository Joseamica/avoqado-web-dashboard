/**
 * hz:de3ca3e4:D1 (plan v12 §4, §5): lo que se pinta debajo de un corte firmado («Llegó después») y en «Efectivo sin corte».
 * Las cifras las calcula el SERVIDOR (`totalLlegoDespues`, `diferenciaConLoQueLlego`, `totalCents`); aquí sólo se eligen textos.
 */

/** Un movimiento que entró a la caja después de firmarla, tal como lo manda el servidor (pesos, con signo). */
export interface MovimientoQueLlegoDespues {
  tipo: string
  monto: number
  /** La hora del cobro (la del aparato si la mandó). */
  hora: string
  horaDeRegistro: string
  llave: string | null
  aparato: string | null
  /** Id del evento en el servidor; cuando viene, es la identidad del renglón. */
  eventoId?: string | null
}

/** Identidad de un renglón de «Llegó después»: `eventoId` si viene; sin él (servidor anterior), llave + hora de registro + importe. */
export const identidadDelMovimiento = (m: MovimientoQueLlegoDespues) => m.eventoId || `${m.llave ?? ''}|${m.horaDeRegistro}|${m.monto}`

export type TipoDeMovimiento = 'sale' | 'refund' | 'payIn' | 'payOut' | 'other'

/** La devolución viaja como salida con la llave `srv-refund:<pago>`; el resto se lee por su tipo. */
export function tipoDelMovimiento(m: Pick<MovimientoQueLlegoDespues, 'tipo' | 'llave'>): TipoDeMovimiento {
  if (m.llave?.startsWith('srv-refund:')) return 'refund'
  if (m.tipo === 'CASH_SALE') return 'sale'
  if (m.tipo === 'PAY_IN') return 'payIn'
  if (m.tipo === 'PAY_OUT') return 'payOut'
  return 'other'
}

/**
 * «Con lo que llegó después: …». `null` (sin conteo) = no se dice nada. El signo es el del corte: positivo = sobrante.
 * Ejemplo: firmó con sobrante de $80 y llegó una venta de +$80 → `diferenciaConLoQueLlego = 0` → «cuadra».
 */
export function conLoQueLlego(diferencia: number | null | undefined): { clave: 'balanced' | 'over' | 'short'; monto: number } | null {
  if (diferencia == null || !Number.isFinite(diferencia)) return null
  const centavos = Math.round(diferencia * 100)
  if (centavos === 0) return { clave: 'balanced', monto: 0 }
  return { clave: centavos > 0 ? 'over' : 'short', monto: Math.abs(centavos) / 100 }
}

/** Junta las páginas de una lista con cursor sin repetir renglones (por si dos páginas se empalman). */
export function juntarPaginas<T>(paginas: ReadonlyArray<ReadonlyArray<T>>, llaveDe: (x: T) => string): T[] {
  const vistos = new Set<string>()
  const out: T[] = []
  for (const p of paginas)
    for (const x of p) {
      const k = llaveDe(x)
      if (vistos.has(k)) continue
      vistos.add(k)
      out.push(x)
    }
  return out
}

/** `?fecha=AAAA-MM-DD` de la URL, o `undefined` (el servidor toma «hoy» en la zona de la sucursal). */
export function fechaDeLaUrl(valor: string | null | undefined): string | undefined {
  return valor && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : undefined
}

/**
 * `?sesion=<id>` de la URL (el aviso «llegó después» abre ese corte), o `undefined`. Sólo se acepta algo con forma de id; lo demás se
 * ignora y la pantalla carga normal. Si el id no existe o es de otra sucursal, el servidor contesta la lista vacía (filtra por venue).
 */
export function sesionDeLaUrl(valor: string | null | undefined): string | undefined {
  return valor && /^[A-Za-z0-9_-]{1,64}$/.test(valor) ? valor : undefined
}
