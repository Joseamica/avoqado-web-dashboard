/**
 * El código que el dueño pega en su sitio, sin letras especiales («é» → «&#233;»): si su página no dice `charset=utf-8`, el navegador
 * lee cada acento como dos letras. Sólo para HTML (hz:daf375be:D1).
 */
export const htmlParaPegar = (html: string) => html.replace(/[\u0080-\u{10ffff}]/gu, c => `&#${c.codePointAt(0)};`)
