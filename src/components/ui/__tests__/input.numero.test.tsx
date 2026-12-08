import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Input } from '../input'

// hz:77bc0e80:D47. En un `<input type="number">` Chrome (en inglés y en español de México) se come la coma en silencio: teclear o
// pegar «1,5» deja 15 y «12,50» deja 1250. El campo sigue siendo el del navegador (valida, pega y guarda como siempre). Lo único
// nuevo: avisa cuando la coma tecleada no entró, y a un decimal con coma que no admite otra lectura («12,50») le cambia la coma por
// punto ANTES de que el navegador lo inserte. Todo lo demás que se pegue entra como hoy.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
const insertar = vi.fn((..._a: unknown[]) => true)
beforeEach(() => {
  vi.useFakeTimers()
  insertar.mockClear().mockReturnValue(true)
  document.execCommand = insertar as unknown as typeof document.execCommand // jsdom no lo trae; en Chrome inserta donde está el cursor
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const montar = (props: React.ComponentProps<'input'> = {}) => {
  render(<Input type="number" aria-label="campo" {...props} />)
  const campo = screen.getByLabelText('campo') as HTMLInputElement
  const lugar = { arriba: 100 } // jsdom no dibuja: sin caja, el campo cuenta como escondido y su letrero también
  campo.getBoundingClientRect = () =>
    ({ top: lugar.arriba, bottom: lugar.arriba + 40, left: 20, right: 220, width: 200, height: 40 }) as DOMRect
  campo.focus()
  // Lo que hace Chrome (medido el 8-dic): `beforeinput` con el texto; `input` sólo si algo entró. Devuelve si el navegador siguió.
  const insertarTexto = (dato: string, entro: boolean, tipo = 'insertText', cancelable = true) => {
    let siguio = true
    act(() => {
      siguio = campo.dispatchEvent(new InputEvent('beforeinput', { data: dato, inputType: tipo, bubbles: true, cancelable }))
      if (siguio && entro) campo.dispatchEvent(new InputEvent('input', { data: dato, inputType: tipo, bubbles: true }))
      vi.advanceTimersByTime(1)
    })
    return siguio
  }
  return { campo, lugar, teclear: insertarTexto, pegar: (texto: string) => insertarTexto(texto, true, 'insertFromPaste') }
}

it('🔴 la coma que Chrome no dejó entrar se avisa junto al campo, y el aviso se quita solo', () => {
  const { teclear } = montar()
  teclear('1', true)
  expect(screen.queryByRole('alert')).toBeNull()
  teclear(',', false)
  expect(screen.getByRole('alert')).toHaveTextContent('numberInput.commaNotTyped')
  teclear('5', true) // sigue a la vista: quien teclea mirando el teclado lo ve al levantar la vista
  expect(screen.getByRole('alert')).toBeInTheDocument()
  act(() => void vi.advanceTimersByTime(8000))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('otra coma perdida mientras el aviso sigue a la vista le da sus 6 segundos completos (Codex N r3 #3)', () => {
  const { teclear } = montar()
  teclear(',', false)
  act(() => void vi.advanceTimersByTime(5500))
  teclear(',', false)
  act(() => void vi.advanceTimersByTime(3000))
  expect(screen.getByRole('alert')).toBeInTheDocument()
  act(() => void vi.advanceTimersByTime(4000))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('si el navegador sí acepta la coma (Chrome en español de España), no hay aviso', () => {
  const { teclear } = montar()
  teclear(',', true)
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each([
  ['12,50', '12.50'],
  ['1,5', '1.5'],
  ['-2,5', '-2.5'],
  ['0,5', '0.5'],
  [' 12,50\n', '12.50'],
])('🔴 pegar «%s» inserta %s (antes Chrome le quitaba la coma: 1250)', (pegado, esperado) => {
  const { pegar } = montar()
  expect(pegar(pegado)).toBe(false) // el navegador no pega el texto con coma…
  expect(insertar).toHaveBeenCalledWith('insertText', false, esperado) // …se inserta con punto donde está el cursor, como una tecla
  expect(screen.queryByRole('alert')).toBeNull()
})

// Codex N r2 #1, #2 y #3 y r1 #3: fuera del decimal inequívoco no se interviene. «1,500» son miles en México (Chrome deja 1500),
// «$ 1,000.00 MXN» ya entraba bien, y una cantidad con ceros («001,250», o «0,125» de un reporte que rellena a cuatro cifras:
// Codex N r3 #1) no cambia de valor. Con una o dos cifras tras la coma no pueden ser miles: sólo eso se convierte.
it.each(['0,125', '1,500', '1,250.50', '$ 1,000.00 MXN', '001,250', '1,5%', '1.250,50', '12,505', '12.5', '15%', '+5', 'abc'])(
  'pegar «%s» lo deja al navegador, idéntico a como estaba',
  pegado => {
    const { pegar } = montar()
    expect(pegar(pegado)).toBe(true)
    expect(insertar).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  },
)

it('no interviene donde no puede hacerlo bien: texto del teclado en composición, algo soltado con el ratón u otro campo con el foco', () => {
  const { campo, teclear } = montar()
  expect(teclear('12,50', true, 'insertCompositionText', false)).toBe(true)
  expect(teclear('12,50', true, 'insertFromDrop')).toBe(true)
  campo.blur()
  expect(teclear('12,50', true, 'insertFromPaste')).toBe(true)
  expect(insertar).not.toHaveBeenCalled()
})

it('si el navegador no pudo insertarlo, no se queda callado: avisa', () => {
  insertar.mockReturnValue(false)
  const { pegar } = montar()
  pegar('12,50')
  expect(screen.getByRole('alert')).toHaveTextContent('numberInput.commaNotTyped')
})

it('el aviso es un letrero, no una ventana: no roba el foco ni los toques, y sigue al campo si la pantalla se mueve (Codex N r1 #2 y #6, r2 #5)', () => {
  const { campo, lugar, teclear } = montar()
  teclear(',', false)
  const aviso = screen.getByRole('alert')
  expect(aviso.className).toContain('pointer-events-none')
  expect(document.activeElement).toBe(campo)
  expect(document.querySelector('[data-radix-popper-content-wrapper], [data-radix-focus-guard]')).toBeNull()
  expect(aviso.style.top).toBe('144px')
  lugar.arriba = 300 // la ventana creció y el campo bajó
  act(() => void vi.advanceTimersByTime(50))
  expect(aviso.style.top).toBe('344px')
})

// Codex N r3 #4 y n4 #1 y #2 (hz:e0204fcf:D2): quien dice si el campo se ve es el navegador, que lo recorta contra TODAS las zonas
// que lo contienen (el borde de la tabla Y el cuerpo desplazable de la ventana) y también de lado. Antes se miraba sólo la primera
// zona y sólo arriba y abajo: en «Imprimir etiquetas» el letrero se quedaba sobre la cabecera, y en «Tabla de pagos» fuera de la
// celda que ya había salido por un lado. jsdom no dibuja: el vigía del navegador se simula.
it('si el campo deja de verse (detrás de la cabecera o fuera por un lado), el letrero se esconde y vuelve con él', () => {
  const vigias: { avisar: IntersectionObserverCallback; campo?: Element; apagado: boolean }[] = []
  const original = globalThis.IntersectionObserver
  globalThis.IntersectionObserver = class {
    v: (typeof vigias)[number]
    constructor(avisar: IntersectionObserverCallback) {
      this.v = { avisar, apagado: false }
      vigias.push(this.v)
    }
    observe(el: Element) {
      this.v.campo = el
    }
    disconnect() {
      this.v.apagado = true
    }
  } as unknown as typeof IntersectionObserver
  try {
    const { campo, teclear } = montar()
    teclear(',', false)
    const aviso = screen.getByRole('alert')
    expect(vigias).toHaveLength(1)
    expect(vigias[0].campo).toBe(campo)
    expect(aviso.style.visibility).toBe('')
    const seVe = (si: boolean, area = si ? 1 : 0) =>
      act(() => {
        vigias[0].avisar([{ isIntersecting: si, intersectionRatio: area } as IntersectionObserverEntry], {} as IntersectionObserver)
        vi.advanceTimersByTime(50)
      })
    seVe(false) // la fila quedó detrás de la cabecera, o la celda salió por un lado
    expect(aviso.style.visibility).toBe('hidden')
    seVe(true) // regresó
    expect(aviso.style.visibility).toBe('')
    seVe(true, 0) // al ras de la cabecera: el navegador dice que se tocan, pero no se ve ni un píxel (Codex D2 r1 #1)
    expect(aviso.style.visibility).toBe('hidden')
    seVe(true)
    act(() => void vi.advanceTimersByTime(8000))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(vigias[0].apagado).toBe(true) // se fue el letrero: el vigía también
  } finally {
    globalThis.IntersectionObserver = original
  }
})

it('los campos que no son de número no cambian', () => {
  render(<Input aria-label="texto" />)
  const campo = screen.getByLabelText('texto')
  campo.focus()
  expect(
    campo.dispatchEvent(new InputEvent('beforeinput', { data: '12,50', inputType: 'insertFromPaste', bubbles: true, cancelable: true })),
  ).toBe(true)
  expect(insertar).not.toHaveBeenCalled()
})
