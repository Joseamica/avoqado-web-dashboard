import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

type Textos = { [llave: string]: unknown }
const CARPETA = path.resolve(__dirname, '../src/locales')
const esGrupo = (valor: unknown): valor is Textos => !!valor && typeof valor === 'object' && !Array.isArray(valor)

/**
 * Lo del inglés que hace falta con `propio`: lo que ahí no está, y todos los plurales, porque cada idioma escoge el suyo (un millón exacto es `_many`
 * en español, que nadie escribió, y sale del inglés).
 */
function respaldoDe(propio: Textos, ingles: Textos): Textos {
  const falta: Textos = {}
  for (const [llave, valor] of Object.entries(ingles)) {
    const mio = propio[llave]
    if (esGrupo(valor) && esGrupo(mio)) {
      const adentro = respaldoDe(mio, valor)
      if (Object.keys(adentro).length) falta[llave] = adentro
    } else if (mio == null || esGrupo(valor) || /_(zero|one|two|few|many|other)$/.test(llave)) falta[llave] = valor
  }
  return falta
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
 * `virtual:textos/es` es UN archivo con todos los `src/locales/es/*.json` (uno nuevo entra solo) y, aparte, el inglés que les falta: i18next lo guarda
 * como inglés, igual que cuando bajaban los tres idiomas (hz:18da2479:D1). El francés lleva el inglés completo: `usePlanOffer` se lo pide.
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
    const textos = leer(idioma)
    const respaldo = idioma === 'en' ? {} : idioma === 'fr' ? leer('en') : respaldoDe(textos, leer('en'))
    return `export default JSON.parse(${JSON.stringify(JSON.stringify({ textos, respaldo }))})`
  },
})
