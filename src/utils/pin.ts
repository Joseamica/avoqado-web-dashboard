// PIN de la TPV: sólo números, de 4 a 10 y nunca exactamente 8 (la terminal usa los de 8 para el acceso de soporte).
// El copy del 8 es el mismo que devuelve el SERVIDOR.
export const PIN_DE_8_MOTIVO = 'Un PIN de 8 números no sirve: la terminal lo usa para el acceso de soporte. Usa 4 a 7, 9 o 10.'
export const PIN_FORMATO_MOTIVO = 'El PIN debe tener entre 4 y 10 dígitos'

/** Quita lo que no es dígito y corta a 10. */
export const soloDigitosDePin = (valor: string): string => valor.replace(/\D/g, '').slice(0, 10)

/** `null` si el PIN sirve; si no, el motivo. `textos` deja pasar el copy ya traducido. */
export function motivoPinInvalido(pin: string, textos?: { formato?: string; ocho?: string }): string | null {
  if (!/^\d{4,10}$/.test(pin)) return textos?.formato ?? PIN_FORMATO_MOTIVO
  if (pin.length === 8) return textos?.ocho ?? PIN_DE_8_MOTIVO
  return null
}
