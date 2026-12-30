import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

type Textos = { [llave: string]: unknown }
const CARPETA = path.resolve(__dirname, '../src/locales')
const esGrupo = (valor: unknown): valor is Textos => !!valor && typeof valor === 'object' && !Array.isArray(valor)

/** Los textos de `propio`, y los de `respaldo` donde falten. */
function conRespaldo(propio: Textos, respaldo: Textos): Textos {
  const todo = { ...propio }
  for (const [llave, valor] of Object.entries(respaldo)) {
    if (todo[llave] == null) todo[llave] = valor
    else if (esGrupo(todo[llave]) && esGrupo(valor)) todo[llave] = conRespaldo(todo[llave], valor)
  }
  return todo
}

const leer = (idioma: string): Textos =>
  Object.fromEntries(
    fs
      .readdirSync(path.join(CARPETA, idioma))
      .filter(archivo => archivo.endsWith('.json'))
      .map(archivo => [
        archivo.slice(0, -5),
        JSON.parse(fs.readFileSync(path.join(CARPETA, idioma, archivo), 'utf8').replace(/^\uFEFF/, '')),
      ]),
  )

/**
 * `virtual:textos/es` es UN archivo con todos los `src/locales/es/*.json` (uno nuevo entra solo). Lo que falta en ese idioma ya viene en inglés,
 * que es lo que pintaba `fallbackLng`: así la persona baja su idioma y no los tres (hz:18da2479:D1).
 */
export const textosPorIdioma = (): Plugin => ({
  name: 'textos-por-idioma',
  resolveId: id => (id.startsWith('virtual:textos/') ? `\0${id}` : undefined),
  load(id) {
    const idioma = id.match(/^\0virtual:textos\/(es|en|fr)$/)?.[1]
    if (!idioma) return
    for (const carpeta of new Set([idioma, 'en']))
      for (const archivo of fs.readdirSync(path.join(CARPETA, carpeta))) this.addWatchFile(path.join(CARPETA, carpeta, archivo))
    // `JSON.parse` de una cadena se lee más rápido que el mismo objeto escrito en JavaScript.
    return `export default JSON.parse(${JSON.stringify(JSON.stringify(conRespaldo(leer(idioma), leer('en'))))})`
  },
})
