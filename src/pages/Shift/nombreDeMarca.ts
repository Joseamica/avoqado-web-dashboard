/** La marca de una tarjeta como la lee una persona («American Express», «Otra»); una que no conocemos sale sin guiones de código. */
export const nombreDeMarca = (marca: string, t: (key: string, o: { defaultValue: string }) => string): string => {
  const codigo = marca.toUpperCase()
  return t(`cardBrands.${codigo === 'AMERICAN_EXPRESS' ? 'AMEX' : codigo}`, { defaultValue: marca.replace(/_/g, ' ') })
}
