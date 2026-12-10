/**
 * D43 (hz:77bc0e80:D43): las cuentas de una orden de compra tal como las hace el SERVIDOR (`calcularTotalesDeOrden`), para que el
 * resumen, el aviso del impuesto y lo que se manda digan lo mismo que lo que se guarda:
 * - la tasa vive con 4 decimales (16.5 % = 0.165); un importe fijo se manda ya convertido a esa tasa (Codex r1 #6);
 * - cada parte va al centavo y el total es su SUMA, como el CFDI (D51, Codex r3): subtotal al centavo, impuesto y comisión al
 *   centavo sobre ese subtotal, total = subtotal + impuesto + comisión. Lo que se ve en el resumen suma lo que se guarda.
 */
export const tasaDeCuatroDecimales = (fraccion: number) => Number(fraccion.toFixed(4))

export const tasaDeImporteFijo = (importe: number, subtotal: number) => (subtotal > 0 ? tasaDeCuatroDecimales(importe / subtotal) : 0)

/** A centavos como la base (la mitad sube), sin el ruido del punto flotante: 1.005 × 100 = 100.49999999999999 → 101. */
// Al centavo como Postgres guarda lo que calcula el SERVIDOR: mitad hacia arriba sobre el número DECIMAL (la forma más corta que
// lo escribe), no sobre su aproximación binaria: 1.005 → 1.01 y 1600.0049999984 → 1600.00 (Codex D43 r3 #2: `toPrecision(12)`
// subía ése a 1600.01). La notación científica sólo sale abajo de 0.000001 (→ 0) o arriba de 1e21 (no es una compra).
export const aCentavos = (n: number) => {
  const texto = String(Math.abs(n))
  if (texto.includes('e')) return Math.abs(n) < 1 ? 0 : n
  const [entero, decimales = ''] = texto.split('.')
  const centavos = Number(entero + (decimales + '00').slice(0, 2)) + (Number(decimales[2] ?? 0) >= 5 ? 1 : 0)
  return (Math.sign(n) * centavos) / 100
}

/**
 * Un número a entero escalado por 10^d, con la mitad hacia arriba sobre su forma DECIMAL (como Postgres guarda la columna), sin el
 * ruido del punto flotante.
 */
export function aEscala(n: number, d: number): bigint {
  if (!Number.isFinite(n) || n === 0) return BigInt(0)
  const texto = String(Math.abs(n))
  const signo = BigInt(Math.sign(n))
  if (texto.includes('e')) return signo * BigInt(Math.round(Math.abs(n) * 10 ** d))
  const [entero, decimales = ''] = texto.split('.')
  const truncado = BigInt(entero + (decimales + '0'.repeat(d)).slice(0, d))
  return signo * (truncado + BigInt(Number(decimales[d] ?? 0) >= 5 ? 1 : 0))
}

/**
 * El importe de UN renglón en centavos, como lo guarda el SERVIDOR (`importeDelRenglon`): cantidad a 3 decimales × precio a 8, al
 * centavo con la mitad hacia arriba, en enteros exactos. El subtotal es la SUMA de estos importes, como el CFDI (D51 r4 #3 y #4:
 * con flotantes 1.001 × $5 decía $5.80 contra $5.81 guardados, y dos renglones de $1.01 sumaban $2.01).
 */
export function centavosDelRenglon(cantidad: number, precio: number): number {
  const producto = aEscala(cantidad, 3) * aEscala(precio, 8) // escala 10^11
  const unCentavo = BigInt(1_000_000_000)
  const mitad = BigInt(500_000_000)
  const absoluto = producto < BigInt(0) ? -producto : producto
  const centavos = Number((absoluto + mitad) / unCentavo)
  return producto < BigInt(0) ? -centavos : centavos
}

/** El subtotal que guardará el SERVIDOR: la suma de los importes de los renglones (cada uno al centavo). */
export const subtotalDeRenglones = (renglones: Array<{ cantidad: number; precio: number }>) =>
  renglones.reduce((suma, r) => suma + centavosDelRenglon(r.cantidad, r.precio), 0) / 100

type Impuesto = { enabled?: boolean; type?: 'percentage' | 'fixed'; rate?: number; amount?: number } | undefined

/** La tasa que se manda al SERVIDOR (0 si el impuesto está apagado). */
export function tasaDelImpuesto(impuesto: Impuesto, subtotal: number): number {
  if (!impuesto?.enabled) return 0
  return impuesto.type === 'fixed'
    ? tasaDeImporteFijo(Number(impuesto.amount) || 0, subtotal)
    : tasaDeCuatroDecimales(Number(impuesto.rate) || 0)
}

/** Lo que guardará el SERVIDOR en subtotal, impuesto, comisión y total. En centavos enteros: sin el ruido del punto flotante. */
export function totalesDeLaOrden(subtotal: number, tasa: number | string, comision: number | string = 0) {
  const base = Math.round(aCentavos(subtotal) * 100)
  const impuesto = deLaTasa(base, tasa)
  const deComision = deLaTasa(base, comision)
  return { subtotal: base / 100, impuesto: impuesto / 100, comision: deComision / 100, total: (base + impuesto + deComision) / 100 }
}

/**
 * Centavos × tasa de 4 decimales, al centavo con la mitad hacia arriba, como el SERVIDOR (enteros exactos). La tasa de una orden
 * guardada llega como texto («0.1600»): se lee como número; lo que no se puede leer cuenta como 0.
 */
function deLaTasa(centavos: number, tasa: number | string) {
  const leida = Number(tasa)
  const producto = centavos * Math.round(tasaDeCuatroDecimales(Number.isFinite(leida) ? leida : 0) * 10000)
  return Math.sign(producto) * Math.floor((Math.abs(producto) + 5000) / 10000)
}

// D8 (hz:b269897f:D8): IVA de compra por renglón. Los tres tratamientos que ofrece compras (el CHECK de la base).
export type IvaCompra = 'IVA_16' | 'IVA_0' | 'EXENTO'

/** Lo que dice el documento de cada tratamiento (spec). El texto en pantalla pasa por `t()` donde se muestre. */
export const ETIQUETA_IVA_COMPRA: Record<IvaCompra, string> = { IVA_16: '16 %', IVA_0: 'Tasa 0 %', EXENTO: 'Exento' }

/**
 * El IVA de compra de un PRODUCTO de reventa sale de su IVA de venta, con la MISMA tabla que el SERVIDOR (`COMPRA_DEL_PRODUCTO`):
 * 8 % de frontera y los bloqueados se compran al 16 %; «no objeto» se compra exento. Sin dato o desconocido NO supone 16 %: el
 * renglón se queda sin IVA hasta tener uno.
 */
const COMPRA_DEL_PRODUCTO = new Map<string, IvaCompra>([
  ['IVA_16', 'IVA_16'],
  ['IVA_0', 'IVA_0'],
  ['EXENTO', 'EXENTO'],
  ['NO_OBJETO', 'EXENTO'],
  ['IVA_8', 'IVA_16'],
  ['BLOQUEADO_03', 'IVA_16'],
  ['BLOQUEADO_04', 'IVA_16'],
])
export const ivaDeCompraDelProducto = (ivaTratamiento?: string | null): IvaCompra | undefined =>
  ivaTratamiento ? COMPRA_DEL_PRODUCTO.get(ivaTratamiento) : undefined

// IVA_0 y EXENTO valen lo mismo: sólo cambia lo que dice el documento. Tasa en diezmilésimos (16 % = 1600).
const DIEZMILESIMAS_DE_IVA: Record<IvaCompra, number> = { IVA_16: 1600, IVA_0: 0, EXENTO: 0 }

/**
 * La cuenta de una orden por renglón, gemela de `calcularTotalesPorRenglon` del SERVIDOR (a ese centavo). IVA = Σ por tasa DISTINTA
 * de (Σ importes de esa tasa × tasa, al centavo): se agrupa por el VALOR de la tasa, no por el tratamiento (0 % y exento comparten
 * fila) y se redondea una vez por tasa, nunca renglón por renglón. Con una sola tasa da lo mismo que `totalesDeLaOrden`.
 * `tasa` es la que se guarda en la cabecera para los lectores viejos: la común; si hay varias, la efectiva a 4 decimales; con
 * subtotal 0, la mayor presente. Todo en centavos enteros; sale en pesos.
 */
export function totalesPorRenglon(renglones: Array<{ cantidad: number; precio: number; iva: IvaCompra }>, comision: number | string = 0) {
  const bases = new Map<number, number>() // diezmilésimas de la tasa → centavos de base
  for (const r of renglones) {
    const tasa = DIEZMILESIMAS_DE_IVA[r.iva]
    bases.set(tasa, (bases.get(tasa) ?? 0) + centavosDelRenglon(r.cantidad, r.precio))
  }
  const porTasa = [...bases]
    .sort(([a], [b]) => b - a) // la de 16 % primero: orden estable para el detalle
    .map(([tasa, base]) => ({ tasa, base, impuesto: deLaTasa(base, tasa / 10000) }))

  const subtotal = porTasa.reduce((suma, f) => suma + f.base, 0)
  const impuesto = porTasa.reduce((suma, f) => suma + f.impuesto, 0)
  const deComision = deLaTasa(subtotal, comision)

  let tasa = 0
  if (porTasa.length === 1 || (porTasa.length > 1 && subtotal === 0)) tasa = porTasa[0].tasa / 10000
  else if (porTasa.length > 1) {
    // impuesto / subtotal a 4 decimales, la mitad hacia arriba; en BigInt porque centavos × 10,000 pasa de 2^53 en órdenes enormes
    const diezmilesimas = (BigInt(impuesto) * BigInt(20000) + BigInt(subtotal)) / (BigInt(2) * BigInt(subtotal))
    tasa = Number(diezmilesimas) / 10000
  }

  return {
    subtotal: subtotal / 100,
    impuesto: impuesto / 100,
    comision: deComision / 100,
    total: (subtotal + impuesto + deComision) / 100,
    tasa,
    porTasa: porTasa.map(f => ({ tasa: f.tasa / 10000, base: f.base / 100, impuesto: f.impuesto / 100 })),
  }
}

/** Los estados en que el SERVIDOR acepta «Editar tarifas» (`updatePurchaseOrderFees`): borrador y enviada. */
export const tarifasEditables = (status: string | undefined) => status === 'DRAFT' || status === 'SENT'
