import { afterEach, describe, expect, it, vi } from 'vitest'
import { redibujarFoto } from './redibujarFoto'

/** jsdom no trae `createImageBitmap` ni canvas: se doblan, y la prueba ve qué recibió cada uno. */
function doblar(ancho: number, alto: number, salida: Blob | null = new Blob(['redibujada'], { type: 'image/jpeg' })) {
  const mapa = { width: ancho, height: alto, close: vi.fn() }
  const crear = vi.fn().mockResolvedValue(mapa)
  vi.stubGlobal('createImageBitmap', crear)
  const pasos: unknown[][] = []
  const contexto = {
    set fillStyle(color: string) {
      pasos.push(['color', color])
    },
    fillRect: (...a: unknown[]) => pasos.push(['fondo', ...a]),
    drawImage: (...a: unknown[]) => pasos.push(['foto', ...a]),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(contexto as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb, tipo, calidad) {
    pasos.push(['sale', this.width, this.height, tipo, calidad])
    cb(salida)
  })
  return { crear, mapa, pasos }
}
const original = (type = 'image/jpeg') => new File(['original con el lugar donde se tomó'], 'IMG_0001.HEIC.png', { type })
afterEach(() => vi.unstubAllGlobals())

describe('redibujarFoto', () => {
  it.each(['image/jpeg', 'image/png'])('%s: siempre se redibuja, derecha y sobre blanco, y sale como JPG', async tipo => {
    const { crear, mapa, pasos } = doblar(1200, 900)
    const archivo = original(tipo)
    const foto = await redibujarFoto(archivo)
    expect(crear).toHaveBeenCalledWith(archivo, { imageOrientation: 'from-image' })
    expect(pasos).toEqual([
      ['color', '#fff'],
      ['fondo', 0, 0, 1200, 900],
      ['foto', mapa, 0, 0, 1200, 900],
      ['sale', 1200, 900, 'image/jpeg', 0.85],
    ])
    expect(foto).not.toBe(archivo)
    expect([foto.name, foto.type, foto.size]).toEqual(['foto.jpg', 'image/jpeg', 'redibujada'.length])
    expect(mapa.close).toHaveBeenCalled()
  })

  it.each([
    ['acostada', 4000, 3000, 2000, 1500],
    ['parada', 3000, 4000, 1500, 2000],
    ['muy larga', 8000, 3, 2000, 1],
    ['chica: no se agranda', 300, 200, 300, 200],
  ])('%s: el lado mayor queda en 2,000 px', async (_caso, ancho, alto, w, h) => {
    const { pasos } = doblar(ancho, alto)
    await redibujarFoto(original())
    expect(pasos[pasos.length - 1]).toEqual(['sale', w, h, 'image/jpeg', 0.85])
  })

  it('si no se puede leer o redibujar, falla: nunca regresa la original', async () => {
    const { crear, mapa } = doblar(100, 100, null)
    await expect(redibujarFoto(original())).rejects.toThrow()
    expect(mapa.close).toHaveBeenCalled()
    crear.mockRejectedValue(new Error('decode'))
    await expect(redibujarFoto(original())).rejects.toThrow('decode')
  })
})
