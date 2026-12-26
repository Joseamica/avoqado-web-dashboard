const formato = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false })

/** Una existencia como se guarda: dos decimales y, si pesa al gramo, tres. Con dos, 10.004 kg se leía 10.00 y se contaba contra eso (hz:5b427945:D4). */
export const existencia = (n: number) => formato.format(n)
