/**
 * Los centavos de un importe, con la MISMA regla que enseña la pantalla (`Currency`, en `currency.tsx`): Intl redondea igual con
 * o sin el estilo de moneda. No `toFixed` ni `Math.round(x * 100)`: ésos redondean el número en binario y dan $1.00 donde la
 * pantalla dice $1.01 (1.005 queda un pelo abajo). `src/utils/__tests__/currency.importeVisible.test.ts` las mantiene iguales.
 *
 * Va en su propio archivo porque `currency.tsx` exporta `Currency`, y el recargado en caliente pide que ese archivo no exporte más.
 */
const DOS_DECIMALES = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })

/** El importe como lo enseña `Currency`, sin símbolo ni separadores: «1234.50». Para exportar lo que se ve en pantalla. */
export function importeVisible(amount: number): string {
  return DOS_DECIMALES.format(amount)
}

/** Los centavos (enteros) del importe que enseña `Currency`. Para sumar lo que se ve: el subtotal cuadra con sus renglones. */
export function centavosVisibles(amount: number): number {
  return Math.round(Number(importeVisible(amount)) * 100)
}
