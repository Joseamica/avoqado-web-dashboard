import { hashKey } from '@tanstack/react-query'

type Cuerpo = Record<string, unknown>

/**
 * Lo que esta persona cambió frente a lo que la pantalla le enseñó (`base`), más lo que un «Guardar» sin respuesta dejó en duda: regresarlo a
 * como estaba también es un cambio, porque quizá sí entró. Lo demás no viaja: pisaba lo que otra persona acababa de guardar (hz:e8fc64b1:D1,
 * hz:8095744c:D15). `juntos`: datos que sólo valen en grupo (las dos horas de un horario); si cambió uno, van todos.
 */
export function loSuyo(base: Cuerpo, enPantalla: Cuerpo, enDuda: Set<string>, juntos: string[][] = []): Cuerpo {
  // `hashKey` no distingue el orden de las llaves: la base regresa los lugares de una clase en otro orden que el editor.
  const cambio = (campo: string) => enDuda.has(campo) || hashKey([base[campo]]) !== hashKey([enPantalla[campo]])
  return Object.fromEntries(Object.entries(enPantalla).filter(([campo]) => (juntos.find(g => g.includes(campo)) ?? [campo]).some(cambio)))
}
