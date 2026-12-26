const formato = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false })

/** Una existencia como se guarda: dos decimales y, si pesa al gramo, tres. Con dos, 10.004 kg se leía 10.00 y se contaba contra eso (hz:5b427945:D4). */
export const existencia = (n: number) => formato.format(n)

/**
 * Y así se cuenta: a milésimas, con la regla del SERVIDOR (la mitad se aleja del cero). Por el formato y no con `Math.round(n * 1000)`, que
 * deja 4.0005 en 4 porque 4.0005 × 1000 da 4000.4999999999995.
 */
export const aMilesimas = (n: number) => Number(formato.format(n)) + 0 // + 0: sin «−0»
