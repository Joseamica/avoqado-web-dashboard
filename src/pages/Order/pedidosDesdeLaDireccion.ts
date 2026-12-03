/**
 * La dirección de Ventas › Pedidos (hz:e9a77248:A, 2-dic-2026): `?tab=cancelled&from=<ISO>&to=<ISO>&withVoids=1`.
 * El renglón de cancelaciones del Resumen de ventas lleva al dueño a las MISMAS cuentas que cuenta, y Pedidos las conserva al
 * abrir y cerrar una cuenta. Módulo PURO (sin React): lo que no se entiende se ignora, nunca truena.
 */

export interface PedidosDesdeLaDireccion {
  tab?: 'cancelled'
  from?: Date
  to?: Date
  withVoids: boolean
}

/** Lo que Pedidos escribe y lee en su dirección. `from` y `to` van juntos o no van. */
export interface ParametrosDePedidos {
  tab?: 'cancelled'
  from?: Date
  to?: Date
  withVoids?: boolean
}

const LLAVES = ['tab', 'from', 'to', 'withVoids']

/** Sólo el texto EXACTO de `toISOString()` (lo que escribe `direccionDePedidos`): JS convierte `2026-02-30` en el 2 de marzo, `'1'` o
 *  `'2026-12-01'` en otra fecha; leída y vuelta a escribir, una fecha así ya no da el mismo texto y se ignora (Codex A r1 #6). Y el
 *  año va de 2000 a 2100: `-010000-…` da la ida y vuelta, pero PostgreSQL no lo representa (Codex A r2). */
function fecha(valor: string | null): Date | undefined {
  if (!valor) return undefined
  const f = new Date(valor)
  if (Number.isNaN(f.getTime()) || f.toISOString() !== valor) return undefined
  const anio = f.getUTCFullYear()
  return anio >= 2000 && anio <= 2100 ? f : undefined
}

export function pedidosDesdeLaDireccion(params: URLSearchParams): PedidosDesdeLaDireccion {
  const from = fecha(params.get('from'))
  const to = fecha(params.get('to'))
  const rango = from && to && to.getTime() >= from.getTime() ? { from, to } : {}
  return {
    ...(params.get('tab') === 'cancelled' ? { tab: 'cancelled' as const } : {}),
    ...rango,
    withVoids: params.get('withVoids') === '1',
  }
}

/** Los parámetros de `p` sobre una copia de `base` (que conserva lo ajeno y pierde lo suyo). Sólo escribe lo que viene. */
export function parametrosDePedidos(p: ParametrosDePedidos, base?: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(base)
  for (const llave of LLAVES) out.delete(llave)
  if (p.tab) out.set('tab', p.tab)
  if (p.from && p.to) {
    out.set('from', p.from.toISOString())
    out.set('to', p.to.toISOString())
  }
  if (p.withVoids) out.set('withVoids', '1')
  return out
}

/** El vínculo que usa el Resumen de ventas: `base` + sus parámetros (las fechas siempre van). */
export function direccionDePedidos(base: string, p: { tab?: 'cancelled'; from: Date; to: Date; withVoids?: boolean }): string {
  const q = parametrosDePedidos(p).toString()
  return q ? `${base}?${q}` : base
}

/** `withVoids` en «Cancelados» se rige como «Estado»: manda la pestaña, así que ahí no se manda (listado y exporte). Al volver a
 *  otra pestaña regresa como estaba. El resumen que da el número de «Cancelados» no lo lleva en NINGUNA pestaña: la pestaña suspende
 *  el filtro, y su número es el que enseña al tocarla. */
export function conAnuladosEnLaConsulta(tab: string, withVoids: boolean): boolean {
  return withVoids && tab !== 'cancelled'
}

/** Qué queda de «Con productos anulados» al tocar «Borrar filtros»: se apaga, salvo en «Cancelados», donde está oculto y quien
 *  borra no lo vio (igual que `filtroDeEstadoAlBorrar`). */
export function conAnuladosAlBorrar(tab: string, withVoids: boolean): boolean {
  return tab === 'cancelled' ? withVoids : false
}
