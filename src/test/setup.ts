/// <reference types="vitest/jsdom" />
import '@testing-library/jest-dom'
import { configure } from '@testing-library/dom'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { setupServer } from 'msw/node'
import { handlers } from './mocks/handlers'

// Node 25+ trae su propio Web Storage y le gana al de jsdom: `sessionStorage` deja de ser un `Storage` y un
// `vi.spyOn(Storage.prototype, …)` ya no lo alcanza, así que «el navegador no deja guardar» pasa sin simularse
// (hz:b269897f:D7). Se usa el de jsdom, como en el navegador y en Node 24.
if (!(sessionStorage instanceof Storage)) {
  Object.defineProperty(globalThis, 'sessionStorage', { value: jsdom.window.sessionStorage, configurable: true })
}

// `waitFor` y `findBy…` esperan 1 s de fábrica: con la máquina cargada no alcanza y cada corrida fallaba una prueba distinta (26-dic). Si
// pasa, no tarda más; sólo se nota cuando de verdad falla.
configure({ asyncUtilTimeout: 5_000 })

// Setup MSW server for API mocking
export const server = setupServer(...handlers)

// Start server before all tests
beforeAll(() => server.listen({ onUnhandledRequest: 'warn' }))

// Reset handlers after each test
afterEach(() => server.resetHandlers())

// Clean up after all tests
afterAll(() => server.close())

// Al desmontar una ventana, Radix agenda su aviso con setTimeout(0). Si el archivo termina antes de que dispare, jsdom ya se
// quitó y `new CustomEvent` es el de Node: «dispatchEvent… not of type 'Event'», con todas las pruebas en verde y la suite en
// rojo (hz:3ff29a6b:D2). Un turno más: los temporizadores de 0 ms salen en el orden en que se pidieron.
afterAll(async () => {
  vi.useRealTimers() // con reloj falso este turno nunca llegaría
  await new Promise(resolve => setTimeout(resolve, 0))
  apagarRelojes()
})

// Y los que suenan más tarde se apagan: un aviso de Radix no quita el suyo (5 s) al desmontarse, y al sonar ya sin jsdom daba «document is
// not defined» con todas las pruebas en verde (CI de develop, 26-dic).
const relojes = new Set<ReturnType<typeof setTimeout>>()
const ponerReloj = globalThis.setTimeout
globalThis.setTimeout = Object.assign((...args: Parameters<typeof setTimeout>) => {
  const reloj = ponerReloj(...args)
  relojes.add(reloj)
  return reloj
}, ponerReloj) as typeof setTimeout
export const apagarRelojes = () => {
  relojes.forEach(reloj => clearTimeout(reloj))
  relojes.clear()
}

// Mock window.matchMedia
//
// Función real, NO `vi.fn().mockImplementation(...)`, por el MISMO motivo que el
// ResizeObserver de abajo: la config tiene `mockReset: true`, que borra la implementación
// de cualquier vi.fn() antes de cada test. Con el mock reseteado, `window.matchMedia(...)`
// devolvía `undefined` y todo componente que use `useIsMobile` (o el Sidebar) tronaba con
// "Cannot read properties of undefined (reading 'addEventListener')".
//
// El defecto ya se había sufrido: `SalesDetail.sinEvidencia.test.tsx` lo parchea a mano en
// su propio `beforeEach`, con un comentario explicando la causa. Ese parche sigue siendo
// inocuo (redefine lo mismo), pero ya no es necesario.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

// Mock ResizeObserver
//
// Clase real, NO `vi.fn().mockImplementation(...)`: la config tiene `mockReset: true`,
// que borra la implementación de cualquier vi.fn() antes de cada test. Con un mock
// reseteado, `new ResizeObserver()` devolvía un objeto vacío y todo componente que
// use Radix Popper (Select, Popover, Tooltip…) tronaba con
// "resizeObserver.observe is not a function".
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver

// Mock scrollIntoView
Element.prototype.scrollIntoView = vi.fn()

// Mock localStorage
const localStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
}
Object.defineProperty(window, 'localStorage', { value: localStorageMock })
