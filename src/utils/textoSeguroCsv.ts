/**
 * Celdas de TEXTO de un CSV que una hoja de cálculo no lea como fórmula (Codex D18 #8; OWASP «CSV injection»). Si el texto empieza con
 * `=`, `+`, `-`, `@`, tabulador o retorno de carro, va con un apóstrofo delante: la hoja lo enseña como texto y no lo ejecuta. Sólo
 * para texto que escribió alguien (nombres, marcas): los importes se exportan como números, sin tocar.
 */
const EMPIEZA_COMO_FORMULA = /^[=+\-@\t\r]/

export function textoSeguroCsv(texto: string): string {
  return EMPIEZA_COMO_FORMULA.test(texto) ? `'${texto}` : texto
}

/** Lo contrario, al volver a importar un archivo nuestro: quita el apóstrofo sólo si protegía una fórmula («'=X» → «=X»). */
export function quitarEscapeCsv(texto: string): string {
  return texto.startsWith("'") && EMPIEZA_COMO_FORMULA.test(texto.slice(1)) ? texto.slice(1) : texto
}
