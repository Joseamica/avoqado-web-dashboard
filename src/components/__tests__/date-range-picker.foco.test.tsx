// hz:117e7d39:D6 (E2E de madrugada): al cerrarse, el selector de fechas le regresaba el foco a su botón SIEMPRE, aunque la persona ya
// estuviera en otro control. Si «Más filtros» se abría mientras el selector terminaba de cerrarse (≈170 ms de animación), el foco
// robado cerraba ese menú. La carrera en el navegador la prueba e2e/tests/orders/pestana-cancelados.spec.ts; aquí, la regla.
import { afterEach, describe, expect, it } from 'vitest'
import { focoSinDueno } from '../fechasDelSelector'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('focoSinDueno: ¿el selector puede regresar el foco a su botón?', () => {
  it('🔴 no, si el foco ya está en otro menú o control (el que la persona abrió mientras se cerraba)', () => {
    const contenido = document.createElement('div')
    const otroMenu = document.createElement('button')
    document.body.append(contenido, otroMenu)
    expect(focoSinDueno(otroMenu, contenido)).toBe(false)
  })

  it('sí, si el foco quedó en el cuerpo de la página (el atajo que se tocó ya se quitó) o no hay foco', () => {
    expect(focoSinDueno(document.body, null)).toBe(true)
    expect(focoSinDueno(null, null)).toBe(true)
  })

  it('sí, si el foco sigue dentro del selector', () => {
    const contenido = document.createElement('div')
    const atajo = document.createElement('button')
    contenido.append(atajo)
    document.body.append(contenido)
    expect(focoSinDueno(atajo, contenido)).toBe(true)
  })
})
