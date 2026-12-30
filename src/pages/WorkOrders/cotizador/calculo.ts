/**
 * Las cuentas del Cotizador. Todo en enteros (`bigint`) y con un solo redondeo al final: 1.005 en decimales sueltos se vuelve 1.00.
 * Redondea como el SERVIDOR (`ROUND_HALF_UP`, por renglón y luego suma): el total de la pantalla es el que queda guardado.
 */
import { DateTime } from 'luxon'
import type { CostosInput, RenglonInput, TasaDeEncargo } from '@/types/workOrder'

const IVA: Record<TasaDeEncargo, number> = { IVA_16: 16, IVA_8: 8, IVA_0: 0, EXENTO: 0 }

/** 12.34 con 2 decimales → 1234n. */
const entero = (n: number, decimales: number) => BigInt(Math.round(n * 10 ** decimales))
/** `a / b` al entero más cercano; el medio se aleja del cero. `b` es positivo. */
const dividir = (a: bigint, b: bigint) => {
  const n = ((a < 0n ? -a : a) * 2n + b) / (b * 2n)
  return a < 0n ? -n : n
}
/** De centavos a pesos (o de centésimas de por ciento a por ciento). */
const entreCien = (n: bigint) => Number(n) / 100

/** Diezmilésimas de la cantidad × centavos del costo × diezmilésimas del extra: pesos con 10 decimales, sin redondear nada. */
const DIEZ_DECIMALES = 10n ** 10n
const costoDe = ({ lines }: CostosInput) =>
  lines.reduce((suma, c) => suma + entero(c.quantity, 4) * entero(c.unitCost, 2) * (10_000n + entero(c.extraPercent, 2)), 0n)

/** Σ (cantidad × costo × (1 + extra %)) × (1 + ganancia %), más IVA: lo que paga el cliente. */
export const precioCalculado = (costs: CostosInput, tasa: TasaDeEncargo): number =>
  entreCien(
    dividir(
      costoDe(costs) * (10_000n + entero(costs.markupPercent, 2)) * BigInt(100 + IVA[tasa]),
      (DIEZ_DECIMALES / 100n) * 10_000n * 100n,
    ),
  )

/** Lo que queda de `total` sin su IVA y sin los costos. `porcentaje`: sobre el costo, o `null` si no costó nada. */
export function gananciaDe(total: number, costs: CostosInput, tasa: TasaDeEncargo): { pesos: number; porcentaje: number | null } {
  const conIva = BigInt(100 + IVA[tasa])
  const costo = costoDe(costs) * conIva
  const queda = entero(total, 2) * 100n * (DIEZ_DECIMALES / 100n) - costo
  return {
    pesos: entreCien(dividir(queda, conIva * (DIEZ_DECIMALES / 100n))),
    porcentaje: costo === 0n ? null : entreCien(dividir(queda * 10_000n, costo)),
  }
}

export const totalDe = (lines: Pick<RenglonInput, 'quantity' | 'unitPrice'>[]): number =>
  entreCien(lines.reduce((suma, l) => suma + dividir(entero(l.quantity, 4) * entero(l.unitPrice, 2), 10_000n), 0n))

/** El % del total, a peso cerrado, y nunca más que el total. El 100 % es el total, con sus centavos. */
export const anticipoDe = (total: number, porcentaje: number): number =>
  porcentaje === 100 ? total : Math.min(total, Number(dividir(entero(total, 2) * entero(porcentaje, 2), 1_000_000n)))

/** Hoy más los días de los ajustes, sin pasar del día de entrega ni ser antes de hoy. Días 'YYYY-MM-DD'; `entrega` vacía = sin fecha. */
export function vigenciaDe(hoy: string, dias: number, entrega: string): string {
  const hasta = DateTime.fromISO(hoy).plus({ days: dias }).toISODate()!
  const tope = entrega && entrega < hasta ? entrega : hasta
  return tope < hoy ? hoy : tope
}
