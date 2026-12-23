/**
 * Celdas de TEXTO de un CSV que una hoja de cálculo no lea como fórmula (Codex D18 #8; OWASP «CSV injection»). Si el texto empieza con
 * `=`, `+`, `-`, `@`, tabulador o retorno de carro, va con un apóstrofo delante: la hoja lo enseña como texto y no lo ejecuta. Sólo
 * para texto que escribió alguien (nombres, marcas): los importes se exportan como números, sin tocar.
 * También lleva apóstrofo un texto que YA empieza con apóstrofo (Codex D18 r2): sin esto, la marca «'-Norte» salía igual y al
 * reimportarla se le quitaba («-Norte»); con él sale «''-Norte» y regresa exacta.
 */
const LLEVA_APOSTROFO = /^[=+\-@\t\r']/

export function textoSeguroCsv(texto: string): string {
  return LLEVA_APOSTROFO.test(texto) ? `'${texto}` : texto
}

/** Lo contrario, al volver a importar un archivo nuestro: quita el apóstrofo sólo si protegía algo («'=X» → «=X», «''X» → «'X»). */
export function quitarEscapeCsv(texto: string): string {
  return texto.startsWith("'") && LLEVA_APOSTROFO.test(texto.slice(1)) ? texto.slice(1) : texto
}
