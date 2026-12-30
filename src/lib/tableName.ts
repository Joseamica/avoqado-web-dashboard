type Translate = (key: string, options?: Record<string, unknown>) => string

/** «Mesa» en los idiomas del panel: el número se guardó en el de quien lo escribió, y sólo están cargados los textos del que se ve. */
const PALABRAS = ['mesa', 'table']

/**
 * El número de una mesa SIN la palabra: «Mesa 1» → «1», «5» → «5». Es lo que va en `{{number}}` de toda frase o etiqueta
 * que ya dice «mesa» («La mesa {{numbers}} tiene una cuenta abierta», «Mesa {{number}}»).
 *
 * 🔴 D20 (5-nov, video del plano): el panel decía «Mesa Mesa 1». La demo sembraba las mesas como «Mesa 1…10» (hay negocios
 * reales que las guardan igual) y los textos le anteponían otra «Mesa». La palabra se busca en todos los idiomas: «Mesa 1»
 * con el panel en inglés no es «Table Mesa 1» (Codex r1). Las frases conservan su artículo: «La mesa 1 tiene…» (CI #295).
 */
export function tableNumber(number: string | number): string {
  const n = String(number).trim()
  const bajo = n.toLocaleLowerCase()
  for (const palabra of PALABRAS) {
    if (!bajo.startsWith(palabra) || /\p{L}/u.test(n.charAt(palabra.length))) continue
    const resto = n.slice(palabra.length).replace(/^[\s#:.\-–]+/, '')
    if (resto) return resto
  }
  return n
}

/**
 * La etiqueta suelta de una mesa: «Mesa 1», sea que se guardó «1» o «Mesa 1».
 * 🔴 D2 (27-nov): el número es texto libre y un plano puede tener «Mesa 1» y «Bar 1». Si lo guardado ya trae una palabra
 * (dos letras seguidas: «Bar 1», «Terraza 3»), se muestra tal cual; sólo un número o un código («5», «A1», «12B») lleva «Mesa».
 */
export function tableName(t: Translate, number: string | number): string {
  const n = tableNumber(number)
  return /\p{L}{2}/u.test(n) ? n : t('common:tableName', { number: n })
}
