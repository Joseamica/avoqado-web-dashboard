/**
 * La marca de una tarjeta como la lee una persona («American Express», «Otra»); una que no conocemos sale sin guiones de código,
 * y sin marca no sale nada. Los nombres viven en `shifts.json`: el `ns` deja pedirlos desde cualquier pantalla (`src/i18n.ts`
 * carga todos al arrancar).
 */
export const nombreDeMarca = (
  marca: string | null | undefined,
  t: (key: string, o: { ns: string; defaultValue: string }) => string,
): string => {
  if (!marca) return ''
  const codigo = marca.toUpperCase()
  return t(`cardBrands.${codigo === 'AMERICAN_EXPRESS' ? 'AMEX' : codigo}`, { ns: 'shifts', defaultValue: marca.replace(/_/g, ' ') })
}
