/**
 * hz:cf6cbc51:D5 · «8 en total, en cualquiera de estas 6»: un renglón sirve para varias clases con UNA cantidad. Con los textos reales
 * y el selector de verdad. Cada renglón manda SIEMPRE `alsoProductIds` (`[]` si es una sola): sin esa llave el SERVIDOR cree que habla
 * con un panel viejo y puede rechazar el cambio.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import common from '@/locales/es/common.json'
import creditPacks from '@/locales/es/creditPacks.json'

const paquetes = vi.hoisted(() => ({ getCreditPack: vi.fn(), createCreditPack: vi.fn(), updateCreditPack: vi.fn() }))
const red = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/api', () => ({ default: red }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))

import CreditPackFormModal from '../CreditPackForm'

// Abren y cierran el selector varias veces: con la máquina cargada pasan de los tiempos de fábrica.
vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  defaultNS: 'common',
  resources: { es: { common, creditPacks } },
  interpolation: { escapeValue: false },
})

const clase = (name: string) => ({ id: name.toLowerCase(), name, type: 'CLASS' })
const HATHA = clase('Hatha')
const YIN = clase('Yin')
const VINYASA = clase('Vinyasa')
const ASHTANGA = clase('Ashtanga')
const RESTAURATIVO = clase('Restaurativo')
const PRENATAL = clase('Prenatal')
const SEIS = [HATHA, YIN, VINYASA, ASHTANGA, RESTAURATIVO, PRENATAL]
const MASAJE = { id: 'masaje', name: 'Masaje', type: 'APPOINTMENTS_SERVICE', price: 900 }

/** Como los manda el SERVIDOR: uno compartido trae el nombre junto en `product`, las demás en `alsoProductIds` y todas en `covers`. */
const renglon = (c: typeof HATHA, quantity = 8) => ({
  id: `r-${c.id}`,
  productId: c.id,
  product: { ...c, price: 0 },
  quantity,
  unlimited: false,
})
const compartido = (over: object = {}) => ({
  ...renglon(YIN),
  product: { ...YIN, name: 'Ashtanga, Hatha y 4 más', price: 0 },
  alsoProductIds: SEIS.filter(c => c !== YIN).map(c => c.id),
  covers: [...SEIS].sort((a, b) => a.name.localeCompare(b.name)),
  ...over,
})
const paquete = (items: object[], over: object = {}) => ({
  id: 'pk1',
  venueId: 'v1',
  name: '8 CLASES',
  price: 1000,
  currency: 'MXN',
  active: true,
  displayOrder: 0,
  items,
  createdAt: '',
  updatedAt: '',
  ...over,
})

function pintar(packId?: string) {
  render(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <CreditPackFormModal open onClose={() => {}} packId={packId} onSuccess={() => {}} />
          <Toaster />
        </QueryClientProvider>
      </I18nextProvider>
    </MemoryRouter>,
  )
}
const selectores = () => screen.findAllByRole('combobox', { name: /^Se puede usar en/ })
/** Abre el selector de un renglón, toca cada clase en ese orden y lo cierra. */
async function marcar(en: number, ...clases: { name: string }[]) {
  const selector = (await selectores())[en]
  fireEvent.click(selector)
  for (const { name } of clases) fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }))
  fireEvent.click(selector)
  return selector
}
const cantidad = (n: number) => fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: String(n) } })
const nombre = () => screen.getByLabelText('Nombre del Paquete')
const llenarLoDemas = () => {
  fireEvent.change(nombre(), { target: { value: '8 CLASES' } })
  fireEvent.change(screen.getByLabelText('Precio'), { target: { value: '1000' } })
}
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
async function renglonesQueManda(espia: typeof paquetes.createCreditPack, vez = 1) {
  await waitFor(() => expect(espia).toHaveBeenCalledTimes(vez))
  const argumentos = espia.mock.calls[vez - 1]
  return argumentos[argumentos.length - 1].items
}

beforeEach(() => {
  red.get.mockResolvedValue({ data: { data: [...SEIS.map(c => ({ ...c, price: 0 })), MASAJE] } })
  paquetes.createCreditPack.mockResolvedValue({ id: 'nuevo' })
  paquetes.updateCreditPack.mockResolvedValue({ id: 'pk1' })
})

describe('Crear', () => {
  it('una clase: manda { productId, alsoProductIds: [], quantity, unlimited: false } y no enseña nada nuevo', async () => {
    pintar()
    const selector = await marcar(0, HATHA)
    llenarLoDemas()
    cantidad(8)
    expect(selector).toHaveTextContent('Hatha')
    expect(screen.queryByText(/en total|El cliente recibe/)).not.toBeInTheDocument()
    guardar()
    expect(await renglonesQueManda(paquetes.createCreditPack)).toStrictEqual([
      { productId: 'hatha', alsoProductIds: [], quantity: 8, unlimited: false },
    ])
  })

  it('seis clases y 8: un renglón, la primera elegida y las otras cinco', async () => {
    pintar()
    const selector = await marcar(0, VINYASA, HATHA, YIN, ASHTANGA, RESTAURATIVO, PRENATAL)
    // En pantalla van por nombre: nadie nota cuál es «la primera» por dentro.
    expect(selector).toHaveTextContent(/^AshtangaHathaPrenatalRestaurativoVinyasaYin$/)
    llenarLoDemas()
    cantidad(8)
    guardar()
    expect(await renglonesQueManda(paquetes.createCreditPack)).toStrictEqual([
      {
        productId: 'vinyasa',
        alsoProductIds: ['hatha', 'yin', 'ashtanga', 'restaurativo', 'prenatal'],
        quantity: 8,
        unlimited: false,
      },
    ])
  })

  it('dice «8 en total, en cualquiera de estas 6.» y «El cliente recibe: 8 en Ashtanga, Hatha y 4 más.»; en Ilimitado, «Sin límite…»', async () => {
    pintar()
    await marcar(0, ...SEIS)
    cantidad(8)
    expect(screen.getByText('8 en total, en cualquiera de estas 6.')).toBeInTheDocument()
    expect(screen.getByText('El cliente recibe: 8 en Ashtanga, Hatha y 4 más.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('switch', { name: 'Ilimitado' }))
    expect(screen.getByText('Sin límite, en cualquiera de estas 6.')).toBeInTheDocument()
    expect(screen.getByText('El cliente recibe: sin límite en Ashtanga, Hatha y 4 más.')).toBeInTheDocument()
    expect(screen.queryByText(/8 en total/)).not.toBeInTheDocument()

    llenarLoDemas()
    fireEvent.change(screen.getByLabelText('Días de Validez'), { target: { value: '30' } })
    guardar()
    expect(await renglonesQueManda(paquetes.createCreditPack)).toStrictEqual([
      { productId: 'hatha', alsoProductIds: ['yin', 'vinyasa', 'ashtanga', 'restaurativo', 'prenatal'], unlimited: true },
    ])
  })

  it('sin elegir nada no guarda, y lo dice en el renglón', async () => {
    pintar()
    await selectores()
    llenarLoDemas()
    guardar()
    expect(await screen.findByText('El producto es requerido')).toBeInTheDocument()
    expect(paquetes.createCreditPack).not.toHaveBeenCalled()
  })

  it('sin cantidad no inventa un total', async () => {
    pintar()
    await marcar(0, HATHA, YIN)
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '' } })
    expect(screen.queryByText(/en total|El cliente recibe/)).not.toBeInTheDocument()
  })

  it('con algo que no es clase dice «estos», y avisa que ese crédito también empieza la vigencia', async () => {
    pintar()
    await marcar(0, HATHA, MASAJE)
    cantidad(8)
    expect(screen.getByText('8 en total, en cualquiera de estos 2.')).toBeInTheDocument()
    expect(screen.getByText('Usar otro crédito del paquete también los empieza')).toBeInTheDocument()
  })

  it('una clase de otro renglón sale apagada: «Ya está en otro renglón»; al quitar ese renglón, se libera', async () => {
    pintar()
    await marcar(0, HATHA)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar otro renglón' }))
    const segundo = await marcar(1, HATHA, YIN)
    expect(segundo).toHaveTextContent(/^Yin$/)

    fireEvent.click(segundo)
    const hatha = await screen.findByRole('option', { name: /^Hatha/ })
    expect(hatha).toHaveTextContent('Ya está en otro renglón')
    expect(hatha).toHaveAttribute('aria-disabled', 'true')
    // La suya no: la puede quitar.
    expect(screen.getByRole('option', { name: 'Yin' })).toHaveAttribute('aria-disabled', 'false')
    fireEvent.click(segundo)

    // El bote de basura del primer renglón es un ícono sin nombre.
    fireEvent.click(screen.getAllByRole('button', { name: '' })[0])
    const queda = await marcar(0, HATHA)
    expect(await selectores()).toHaveLength(1)
    expect(queda).toHaveTextContent(/^HathaYin$/)
  })
})

describe('Editar', () => {
  it('seis renglones de 8: «El cliente recibe: 8 de Hatha, 8 de Yin, 8 de Vinyasa… (48)»', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete(SEIS.map(c => renglon(c))))
    pintar('pk1')
    expect(await screen.findByText('El cliente recibe: 8 de Hatha, 8 de Yin, 8 de Vinyasa… (48)')).toBeInTheDocument()
  })

  it('más de tres renglones y uno Ilimitado: no suma un total, y la frase no acaba en «….»', async () => {
    const ilimitado = { ...renglon(ASHTANGA, 99_999), unlimited: true }
    paquetes.getCreditPack.mockResolvedValue(paquete([...[HATHA, YIN, VINYASA].map(c => renglon(c)), ilimitado], { validityDays: 30 }))
    pintar('pk1')
    expect(await screen.findByText(/El cliente recibe/)).toHaveTextContent(/^El cliente recibe: 8 de Hatha, 8 de Yin, 8 de Vinyasa…$/)
  })

  it('pinta las seis, también la que no viene entre los primeros 200 productos, y se pueden quitar', async () => {
    red.get.mockResolvedValue({ data: { data: SEIS.filter(c => c !== PRENATAL) } })
    paquetes.getCreditPack.mockResolvedValue(paquete([compartido()]))
    pintar('pk1')
    const [selector] = await selectores()
    expect(selector).toHaveTextContent(/^AshtangaHathaPrenatalRestaurativoVinyasaYin$/)
    expect(screen.getByText('8 en total, en cualquiera de estas 6.')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Prenatal'))
    guardar()
    expect(await renglonesQueManda(paquetes.updateCreditPack)).toStrictEqual([
      { productId: 'yin', alsoProductIds: ['hatha', 'vinyasa', 'ashtanga', 'restaurativo'], quantity: 8, unlimited: false },
    ])
  })

  it('si los productos no cargan lo dice: la lista sólo trae las del paquete y parecería completa', async () => {
    red.get.mockRejectedValueOnce(new Error('500'))
    paquetes.getCreditPack.mockResolvedValue(paquete([compartido()]))
    pintar('pk1')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos actualizar esta información: puede estar incompleta o desactualizada.',
    )
    expect((await selectores())[0]).toHaveTextContent(/^AshtangaHathaPrenatalRestaurativoVinyasaYin$/)

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(await marcar(0, MASAJE)).toHaveTextContent('Masaje')
  })

  it('cambiar sólo el nombre no manda los renglones', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete([compartido()]))
    pintar('pk1')
    await selectores()
    fireEvent.change(nombre(), { target: { value: '8 clases de enero' } })
    guardar()
    expect(await renglonesQueManda(paquetes.updateCreditPack)).toBeUndefined()
  })

  it('con un SERVIDOR anterior (sin `covers`) se ve como hoy y al guardar sí manda la llave', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete([renglon(HATHA)]))
    pintar('pk1')
    const [selector] = await selectores()
    expect(selector).toHaveTextContent(/^Hatha$/)
    expect(screen.queryByText(/en total|El cliente recibe/)).not.toBeInTheDocument()
    cantidad(10)
    guardar()
    expect(await renglonesQueManda(paquetes.updateCreditPack)).toStrictEqual([
      { productId: 'hatha', alsoProductIds: [], quantity: 10, unlimited: false },
    ])
  })

  it('el error del SERVIDOR sobre Yin inactiva se ve en la pantalla y no borra lo tecleado', async () => {
    const error = 'Para guardar, quita “Yin” del paquete: ya no está disponible.'
    paquetes.getCreditPack.mockResolvedValue(paquete([compartido()]))
    paquetes.updateCreditPack.mockRejectedValueOnce({ response: { data: { message: error } } })
    pintar('pk1')
    const [selector] = await selectores()
    fireEvent.change(nombre(), { target: { value: '9 CLASES' } })
    cantidad(9)
    guardar()

    expect(await screen.findByText(error)).toBeInTheDocument()
    expect(nombre()).toHaveValue('9 CLASES')
    expect(screen.getByLabelText('Cantidad')).toHaveValue(9)
    expect(selector).toHaveTextContent(/^AshtangaHathaPrenatalRestaurativoVinyasaYin$/)

    // Hace lo que le pide el aviso y guarda.
    fireEvent.click(screen.getByText('Yin'))
    guardar()
    expect(await renglonesQueManda(paquetes.updateCreditPack, 2)).toStrictEqual([
      { productId: 'hatha', alsoProductIds: ['vinyasa', 'ashtanga', 'restaurativo', 'prenatal'], quantity: 9, unlimited: false },
    ])
  })
})
