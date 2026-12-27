// «Reseñas» (hz:6297cec3:D3): lo que se ve es del rango elegido, en días del negocio, con los números y las páginas del SERVIDOR.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/locales/en/reviews.json'
import es from '@/locales/es/reviews.json'
import Reviews from '../Reviews'

const m = vi.hoisted(() => ({
  get: vi.fn(),
  delete: vi.fn(),
  idioma: 'es' as 'es' | 'en',
  venue: { id: 'v1', timezone: 'America/Tijuana' },
}))
vi.mock('@/api', () => ({ default: { get: m.get, delete: m.delete } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'SUPERADMIN' }, activeVenue: m.venue }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.venue.id }) }))
vi.mock('@/components/Review/BadReviewSettingsCard', () => ({ BadReviewSettingsDialog: () => null }))
vi.mock('@/components/Review/ReviewResponseDialog', () => ({ ReviewResponseDialog: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({
  PageTitleWithInfo: ({ title, tooltip }: { title: string; tooltip: string }) => <h1 title={tooltip}>{title}</h1>,
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
const HOY = { from: new Date('2026-12-23T08:00:00.000Z'), to: new Date('2026-12-24T07:59:59.999Z') }
const SEMANA_PASADA = { from: new Date('2026-12-14T08:00:00.000Z'), to: new Date('2026-12-21T07:59:59.999Z') }
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ onUpdate }: { onUpdate: (v: unknown) => void }) => (
    <>
      <button type="button" onClick={() => onUpdate({ range: HOY })}>
        elegir hoy
      </button>
      <button type="button" onClick={() => onUpdate({ range: SEMANA_PASADA })}>
        elegir semana pasada
      </button>
    </>
  ),
}))
// Los textos de verdad: una llave que falta sale con ⛔ en vez de esconderse detrás de su `defaultValue`.
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: (ns: string) => ({
    i18n: { language: m.idioma },
    t: (key: string, o: Record<string, unknown> = {}) => {
      if (ns !== 'reviews') return key
      const busca = (k: string) => k.split('.').reduce<any>((obj, parte) => obj?.[parte], { es, en }[m.idioma])
      const texto = busca(key) ?? busca(`${key}_${o.count === 1 ? 'one' : 'other'}`)
      return typeof texto === 'string' ? texto.replace(/\{\{(\w+)\}\}/g, (_, p) => String(o[p])) : `⛔${key}`
    },
  }),
}))

const resena = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `r${i}`,
  source: 'AVOQADO',
  overallRating: 5,
  customerName: `Clienta ${i}`,
  comment: `Comentario ${i}`,
  createdAt: new Date(Date.parse('2026-12-20T18:00:00.000Z') - i * 3_600_000).toISOString(),
  responseText: null,
  ...extra,
})

/** El SERVIDOR nuevo: 115 reseñas en el rango; con «4» elegido, 30. */
const servidorNuevo = (_url: string, { params }: { params: Record<string, any> }) => {
  const total = params.ratings ? 30 : 115
  const desde = (params.page - 1) * params.pageSize
  return Promise.resolve({
    data: {
      reviews: Array.from({ length: Math.max(0, Math.min(params.pageSize, total - desde)) }, (_, i) => resena(desde + i)),
      pagination: { page: params.page, pageSize: params.pageSize, total, totalPages: Math.ceil(total / params.pageSize) },
      stats: {
        totalInRange: 115,
        averageRating: 4.26,
        ratingCounts: { 1: 7, 2: 4, 3: 9, 4: 27, 5: 68 },
        sentiment: { positive: 95, neutral: 9, negative: 11 },
        trend: 0,
      },
    },
  })
}

const pintar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Cada vuelta con su propio elemento: con el mismo, React no volvería a pintar al cambiar de negocio.
  const pagina = () => (
    <QueryClientProvider client={qc}>
      <Reviews />
    </QueryClientProvider>
  )
  const { rerender } = render(pagina())
  return { repintar: () => rerender(pagina()) }
}
const nuncaContesta = () => new Promise<never>(() => {})
const VACIA = {
  reviews: [],
  pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
  stats: {
    totalInRange: 0,
    averageRating: 0,
    ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    sentiment: { positive: 0, neutral: 0, negative: 0 },
    trend: 0,
  },
}
const ultimaPeticion = () => m.get.mock.lastCall![1].params
const barras = () => Array.from(document.querySelectorAll<HTMLElement>('[style*="height"]')).map(b => b.style.height)

beforeEach(() => {
  // En Tijuana es 23-dic a las 22:30; en la Ciudad de México y en UTC ya es 24.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T06:30:00.000Z') })
  m.idioma = 'es'
  m.venue = { id: 'v1', timezone: 'America/Tijuana' }
  m.get.mockImplementation(servidorNuevo)
  m.delete.mockResolvedValue({})
})
afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('lo que pide', () => {
  it('el último año en días completos del negocio, por páginas de 20', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    expect(m.get).toHaveBeenCalledTimes(1)
    expect(m.get.mock.calls[0][0]).toBe('/api/v1/dashboard/venues/v1/reviews')
    expect(ultimaPeticion()).toMatchObject({
      fromDate: '2025-12-23T08:00:00.000Z',
      toDate: '2026-12-24T07:59:59.999Z',
      page: 1,
      pageSize: 20,
      sort: 'newest',
    })
  })

  it('al cambiar el rango pide ese rango desde la página 1', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('Clienta 20')
    fireEvent.click(screen.getByText('elegir hoy'))
    await waitFor(() => expect(ultimaPeticion()).toMatchObject({ fromDate: HOY.from.toISOString(), toDate: HOY.to.toISOString(), page: 1 }))
  })

  it('una zona mal escrita no tira la pantalla', async () => {
    m.venue = { id: 'v1', timezone: 'GMT-6' }
    pintar()
    await screen.findByText('Clienta 0')
    expect(ultimaPeticion().fromDate).toBe('2025-12-24T06:00:00.000Z')
  })

  it('calificación, sentimiento, orden y texto los resuelve el SERVIDOR; escribir no manda una petición por letra', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('Clienta 20')
    fireEvent.click(screen.getByTitle('4 estrellas'))
    await screen.findByText('30 / 115')
    expect(ultimaPeticion()).toMatchObject({ ratings: '4', page: 1 })
    fireEvent.click(screen.getByRole('radio', { name: 'Positivo' }))
    await waitFor(() => expect(ultimaPeticion()).toMatchObject({ ratings: '4', sentiment: 'positive' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'lowestRated' } })
    await waitFor(() => expect(ultimaPeticion()).toMatchObject({ sort: 'lowestRated' }))

    const antes = m.get.mock.calls.length
    for (const search of ['c', 'ca', 'caf', 'café ']) fireEvent.change(screen.getByRole('textbox'), { target: { value: search } })
    await waitFor(() => expect(ultimaPeticion()).toMatchObject({ search: 'café' }))
    expect(m.get.mock.calls.length).toBe(antes + 1)
  })
})

describe('lo que enseña', () => {
  it('los números del SERVIDOR, no los de las 20 que trae la página', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    expect(screen.getByText('115')).toBeInTheDocument()
    expect(screen.getByText('4.3')).toBeInTheDocument()
    for (const n of ['95', '9', '11']) expect(screen.getByText(n)).toBeInTheDocument()
    expect(barras().map(parseFloat).map(Math.round)).toEqual([6, 3, 8, 23, 59])
    expect(screen.getByText('Página 1 de 6')).toBeInTheDocument()
    expect(screen.getByText('Basado en 115 reseña(s)')).toBeInTheDocument()
  })

  it.each([
    ['es', ['En el período seleccionado', 'Distribución', 'Positivo', 'Neutral', 'Negativo'], 'Todo el tiempo'],
    ['en', ['In the selected period', 'Distribution', 'Positive', 'Neutral', 'Negative'], 'All time'],
  ] as const)('en «%s» todo sale en ese idioma, y ya no dice «todo el tiempo»', async (idioma, textos, mentira) => {
    m.idioma = idioma
    pintar()
    await screen.findByText('Clienta 0')
    fireEvent.click(screen.getAllByTitle(/⛔|\d/).find(b => b.textContent === '4')!)
    await screen.findByText('30 / 115')
    for (const texto of textos) expect(screen.getAllByText(texto).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toContain(mentira)
    expect(document.body.innerHTML).not.toContain('⛔')
    if (idioma === 'en')
      expect(document.body.innerHTML).not.toMatch(/Distribución|Sentimiento|Positivas|Neutras|Negativas|Filtrando|estrellas|Monitorea/)
  })

  it('un rango sin reseñas no dice que el negocio nunca ha tenido', async () => {
    m.get.mockResolvedValue({ data: VACIA })
    pintar()
    expect(await screen.findByText('No hay reseñas en este período')).toBeInTheDocument()
    expect(screen.queryByText('Aún no hay reseñas')).toBeNull()
  })

  it('al borrar la única de la última página, regresa a la última que existe', async () => {
    let total = 21
    m.get.mockImplementation(async (url, config) => {
      const { data } = await servidorNuevo(url, config)
      const { page } = config.params
      return {
        data: {
          ...data,
          reviews: page === 1 ? data.reviews : data.reviews.slice(0, total - 20),
          pagination: { ...data.pagination, total, totalPages: Math.ceil(total / 20) },
        },
      }
    })
    m.delete.mockImplementation(async () => {
      total = 20
      return {}
    })
    pintar()
    await screen.findByText('Clienta 0')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('Clienta 20')
    fireEvent.click(document.querySelector('.lucide-trash-2, .lucide-trash2')!.closest('button')!)
    fireEvent.click(await screen.findByRole('button', { name: 'delete' }))
    await screen.findByText('Clienta 0')
    expect(screen.queryByText('No hay reseñas que coincidan con tus filtros')).toBeNull()
  })

  it('si esa página vuelve a existir, «Siguiente» sí avanza a ella', async () => {
    let total = 41
    m.get.mockImplementation(async (_url, { params }) => {
      const desde = (params.page - 1) * 20
      const { data } = await servidorNuevo(_url, { params })
      return {
        data: {
          ...data,
          reviews: Array.from({ length: Math.max(0, Math.min(20, total - desde)) }, (_, i) => resena(desde + i)),
          pagination: { ...data.pagination, total, totalPages: Math.ceil(total / 20) },
        },
      }
    })
    m.delete.mockImplementation(async () => {
      total = 40
      return {}
    })
    const siguiente = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    pintar()
    await screen.findByText('Clienta 0')
    siguiente()
    await screen.findByText('Clienta 20')
    siguiente()
    await screen.findByText('Clienta 40')
    fireEvent.click(document.querySelector('.lucide-trash-2, .lucide-trash2')!.closest('button')!)
    fireEvent.click(await screen.findByRole('button', { name: 'delete' }))
    await screen.findByText('Página 2 de 2')
    total = 41
    vi.setSystemTime(Date.now() + 31_000)
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }))
    await screen.findByText('Página 1 de 3')
    siguiente()
    await screen.findByText('Página 2 de 3')
    siguiente()
    expect(await screen.findByText('Clienta 40')).toBeInTheDocument()
  })

  it('al cambiar de negocio no se ven las del anterior mientras llegan las suyas', async () => {
    const { repintar } = pintar()
    await screen.findByText('Clienta 0')
    m.get.mockImplementation(() => new Promise(() => {}))
    m.venue = { id: 'v2', timezone: 'America/Mexico_City' }
    repintar()
    await waitFor(() => expect(m.get.mock.lastCall![0]).toBe('/api/v1/dashboard/venues/v2/reviews'))
    expect(ultimaPeticion()).toMatchObject({ fromDate: '2025-12-24T06:00:00.000Z', toDate: '2026-12-25T05:59:59.999Z' })
    expect(screen.queryByText('Clienta 0')).toBeNull()
  })
})

describe('mientras llega lo que se acaba de elegir', () => {
  const nadaDeAntes = () => {
    expect(screen.getByText('Cargando reseñas...')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Clienta|Basado en|No hay reseñas|Página|115/)
  }

  it.each([
    ['otro rango', () => fireEvent.click(screen.getByText('elegir hoy'))],
    ['otra calificación', () => fireEvent.click(screen.getByTitle('4 estrellas'))],
    // Lo escrito tarda 300 ms en salir, y ya es otra pregunta.
    ['otra búsqueda', () => fireEvent.change(screen.getByRole('textbox'), { target: { value: 'café' } })],
  ])('%s: no enseña lo anterior como si fuera la respuesta', async (_caso, elegir) => {
    pintar()
    await screen.findByText('Clienta 0')
    m.get.mockImplementation(nuncaContesta)
    elegir()
    nadaDeAntes()
  })

  it('de un rango sin reseñas a otro: no sigue diciendo que no hay', async () => {
    m.get.mockResolvedValue({ data: VACIA })
    pintar()
    await screen.findByText('No hay reseñas en este período')
    m.get.mockImplementation(nuncaContesta)
    fireEvent.click(screen.getByText('elegir hoy'))
    nadaDeAntes()
  })

  it('un cero guardado no se da por bueno mientras se vuelve a pedir', async () => {
    m.get.mockResolvedValue({ data: VACIA })
    pintar()
    await screen.findByText('No hay reseñas en este período')
    m.get.mockImplementation(servidorNuevo)
    fireEvent.click(screen.getByText('elegir hoy'))
    await screen.findByText('Clienta 0')
    // Lo guardado ya tiene más de 30 s: al volver al primer rango se pide otra vez.
    vi.setSystemTime(Date.now() + 31_000)
    m.get.mockResolvedValueOnce({ data: VACIA })
    fireEvent.click(screen.getByText('elegir semana pasada'))
    await screen.findByText('No hay reseñas en este período')
    fireEvent.click(screen.getByText('elegir hoy'))
    await screen.findByText('Clienta 0')
    vi.setSystemTime(Date.now() + 31_000)
    m.get.mockImplementation(nuncaContesta)
    fireEvent.click(screen.getByText('elegir semana pasada'))
    nadaDeAntes()
  })

  it.each([
    ['otra página', () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))],
    ['otro orden', () => fireEvent.change(screen.getByRole('combobox'), { target: { value: 'oldest' } })],
  ])('%s: los números son los mismos y se quedan; sólo la lista se atenúa', async (_caso, elegir) => {
    pintar()
    await screen.findByText('Clienta 0')
    m.get.mockImplementation(nuncaContesta)
    elegir()
    expect(screen.getByText('Basado en 115 reseña(s)')).toBeInTheDocument()
    expect(screen.getByText('Clienta 0').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Cargando reseñas...')).toBeNull()
  })

  it('sin red tampoco deja la página anterior como si fuera la que se pidió', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    act(() => onlineManager.setOnline(false))
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(screen.queryByText('Clienta 0')).toBeNull())
  })

  it('si falla una página que no es la primera, hay cómo volver', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    m.get.mockRejectedValue(new Error('sin respuesta'))
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    const volver = await screen.findByRole('button', { name: 'loadFailure.backToFirstPage' }, { timeout: 4000 })
    m.get.mockImplementation(servidorNuevo)
    fireEvent.click(volver)
    expect(await screen.findByText('Clienta 0')).toBeInTheDocument()
  })
})

describe('con el SERVIDOR anterior, que manda todo el rango junto y sin contar', () => {
  // 45: las pares de 5 estrellas y las nones de 2; las primeras 14 son de la última semana.
  const TODAS = Array.from({ length: 45 }, (_, i) =>
    resena(i, {
      overallRating: i % 2 ? 2 : 5,
      comment: i === 44 ? 'Riquísimo CAFÉ' : null,
      responseText: i === 0 ? 'Gracias' : null,
    }),
  )

  // Con llaves: lo que devuelve un `beforeEach`, vitest lo llama al terminar la prueba.
  beforeEach(() => {
    m.get.mockResolvedValue({ data: { reviews: TODAS } })
  })

  it('mismos números y mismas páginas', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    expect(screen.getAllByText('45').length).toBe(1)
    expect(screen.getByText('3.5')).toBeInTheDocument()
    expect(barras().map(parseFloat).map(Math.round)).toEqual([0, 49, 0, 0, 51])
    expect(screen.getByText('Página 1 de 3')).toBeInTheDocument()
    expect(screen.queryByText('Clienta 20')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('Clienta 20')
  })

  it('«vs semana pasada» sólo sale si el rango trae completas las dos semanas', async () => {
    const dosSemanas = ['2026-12-23', '2026-12-19', '2026-12-16', '2026-12-14'].map((dia, i) =>
      resena(i, { overallRating: i < 2 ? 5 : 4, createdAt: `${dia}T20:00:00.000Z` }),
    )
    m.get.mockImplementation(async (_url, { params }) => ({
      data: { reviews: dosSemanas.filter(r => r.createdAt >= params.fromDate && r.createdAt <= params.toDate) },
    }))
    pintar()
    await screen.findByText('Clienta 0')
    expect(screen.getByText(/25\.0% vs semana pasada/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('elegir semana pasada'))
    await screen.findByText('Basado en 3 reseña(s)')
    expect(screen.queryByText(/vs semana pasada/)).toBeNull()
  })

  it('mismos filtros, búsqueda sin acentos y orden', async () => {
    pintar()
    await screen.findByText('Clienta 0')
    fireEvent.click(screen.getByTitle('2 estrellas'))
    await screen.findByText('22 / 45')
    expect(screen.queryByText('Clienta 0')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Positivo' }))
    await screen.findByText('0 / 45')
    expect(screen.getByText('No hay reseñas que coincidan con tus filtros')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resetear' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'cafe' } })
    await screen.findByText('1 / 45')
    expect(screen.getByText('Riquísimo CAFÉ')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resetear' }))
    for (const [orden, primera] of [
      ['oldest', 'Clienta 44'],
      ['lowestRated', 'Clienta 1'],
      ['highestRated', 'Clienta 0'],
      ['unresponded', 'Clienta 1'],
    ]) {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: orden } })
      await waitFor(() => expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(primera))
    }
  })
})

it('las preguntas del dueño: el promedio de cada una y lo que contestó cada cliente', async () => {
  const { data } = await servidorNuevo('', { params: { page: 1, pageSize: 1 } })
  m.get.mockResolvedValue({
    data: {
      ...data,
      reviews: [resena(0, { question: '¿Qué tal tu corte?', answers: [{ question: '¿La puntualidad?', rating: 2 }] })],
      stats: { ...data.stats, questions: [{ question: '¿La puntualidad?', average: 3.456, count: 12 }] },
    },
  })
  pintar()
  expect(await screen.findByText('Promedio por pregunta')).toBeInTheDocument()
  expect(screen.getByText('3.5 ★')).toBeInTheDocument()
  expect(screen.getByText(/12 respuestas/)).toBeInTheDocument()
  expect(screen.getByLabelText('¿Qué tal tu corte? 5')).toBeInTheDocument()
  expect(screen.getByLabelText('¿La puntualidad? 2')).toBeInTheDocument()
})
