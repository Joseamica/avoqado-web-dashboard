import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import axios from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ReceiptReviewWidget } from '@/components/receipts/ReceiptReviewWidget'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('axios')

const GOOGLE = 'https://search.google.com/local/writereview?placeid=ChIJ12345abc'
const base = { canSubmit: true, reviewsEnabled: true, googleReviewUrl: GOOGLE, question: null, reasons: [], submittedRating: null }
const abrir = async (status: object) => {
  vi.mocked(axios.get).mockResolvedValue({ data: { success: true, data: { ...base, ...status } } })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReceiptReviewWidget accessKey="abc" />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(axios.get).toHaveBeenCalled())
}
const estrella = (n: number) => screen.findByRole('button', { name: String(n) })

const ubicacion = window.location
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(axios.post).mockResolvedValue({ data: { success: true } })
  Object.defineProperty(window, 'location', { configurable: true, value: { href: 'https://ticket' } })
})
afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: ubicacion }))

describe('ReceiptReviewWidget', () => {
  it('pregunta con el texto del negocio; sin él, con el de fábrica', async () => {
    await abrir({ question: '¿Qué tal tu corte?' })
    expect(await screen.findByText('¿Qué tal tu corte?')).toBeInTheDocument()
    expect(screen.queryByText('receipt.review.title')).not.toBeInTheDocument()
  })

  it('primero sólo las estrellas; con 1 a 4 pide qué mejorar y se envía en privado', async () => {
    await abrir({})
    const tres = await estrella(3)
    expect(screen.queryByPlaceholderText('receipt.review.commentPlaceholder')).not.toBeInTheDocument()
    fireEvent.click(tres)
    expect(screen.getByText('receipt.review.improve')).toBeInTheDocument()
    expect(axios.post).not.toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('receipt.review.commentPlaceholder'), { target: { value: 'Tardaron' } })
    fireEvent.click(screen.getByText('receipt.review.submit'))
    expect(await screen.findByText('receipt.review.thanksTitle')).toBeInTheDocument()
    expect(vi.mocked(axios.post).mock.calls[0][1]).toMatchObject({ overallRating: 3, comment: 'Tardaron' })
    expect(window.location.href).toBe('https://ticket')
  })

  it('con 5 guarda y abre el Google del negocio', async () => {
    await abrir({})
    fireEvent.click(await estrella(5))
    await waitFor(() => expect(window.location.href).toBe(GOOGLE))
    expect(axios.post).toHaveBeenCalledTimes(1)
  })

  it('con 5 y sin liga del negocio, sólo da las gracias', async () => {
    await abrir({ googleReviewUrl: null })
    fireEvent.click(await estrella(5))
    expect(await screen.findByText('receipt.review.thanksTitle')).toBeInTheDocument()
    expect(window.location.href).toBe('https://ticket')
  })

  it('quien ya dio 5 en la terminal ve el botón de Google; con menos, «Ya calificaste»', async () => {
    await abrir({ canSubmit: false, reason: 'Review already submitted', submittedRating: 5 })
    expect(await screen.findByText('receipt.review.googleCta')).toBeInTheDocument()
  })

  it('quien ya dio 2 en la terminal ve «Ya calificaste»', async () => {
    await abrir({ canSubmit: false, reason: 'Review already submitted', submittedRating: 2 })
    expect(await screen.findByText(/receipt.review.alreadyRated/)).toBeInTheDocument()
    expect(screen.queryByText('receipt.review.googleCta')).not.toBeInTheDocument()
  })

  it('si calificó en la terminal con su ticket abierto, no es un error', async () => {
    vi.mocked(axios.isAxiosError).mockReturnValue(true)
    vi.mocked(axios.post).mockRejectedValue({ response: { status: 400, data: { code: 'REVIEW_ALREADY_SUBMITTED' } } })
    await abrir({})
    fireEvent.click(await estrella(5))
    expect(await screen.findByText(/receipt.review.alreadyRated/)).toBeInTheDocument()
    expect(screen.queryByText('receipt.review.error')).not.toBeInTheDocument()
    expect(window.location.href).toBe('https://ticket')
  })

  it('dio 5, se perdió la respuesta y reintenta: también ve su botón de Google', async () => {
    vi.mocked(axios.isAxiosError).mockReturnValue(true)
    vi.mocked(axios.post).mockRejectedValue({ response: { status: 400, data: { code: 'REVIEW_ALREADY_SUBMITTED' } } })
    await abrir({})
    const cinco = await estrella(5)
    vi.mocked(axios.get).mockResolvedValue({
      data: { success: true, data: { ...base, canSubmit: false, reason: 'Review already submitted', submittedRating: 5 } },
    })
    fireEvent.click(cinco)
    expect(await screen.findByText('receipt.review.googleCta')).toBeInTheDocument()
  })

  it('sin red avisa y deja intentar otra vez', async () => {
    vi.mocked(axios.post).mockRejectedValueOnce(new Error('Network Error'))
    await abrir({})
    fireEvent.click(await estrella(5))
    expect(await screen.findByText('receipt.review.error')).toBeInTheDocument()
    fireEvent.click(await estrella(5))
    await waitFor(() => expect(window.location.href).toBe(GOOGLE))
  })

  it('regresa el comprobante de la pregunta que leyó', async () => {
    await abrir({ asked: 'firma.1' })
    fireEvent.click(await estrella(5))
    await waitFor(() => expect(axios.post).toHaveBeenCalled())
    expect(vi.mocked(axios.post).mock.calls[0][1]).toMatchObject({ overallRating: 5, asked: 'firma.1' })
  })

  describe('con las otras preguntas del negocio', () => {
    const extra = { extraQuestions: ['¿La comida?', '¿El servicio?'], asked: 'firma.2' }

    it('salen todas juntas y 5 estrellas no se va a Google hasta tocar «Enviar»', async () => {
      await abrir(extra)
      fireEvent.click(await estrella(5))
      expect(axios.post).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: '¿El servicio?: 2' }))
      fireEvent.click(screen.getByText('receipt.review.submit'))
      await waitFor(() => expect(window.location.href).toBe(GOOGLE))
      expect(axios.post).toHaveBeenCalledTimes(1)
      expect(vi.mocked(axios.post).mock.calls[0][1]).toMatchObject({ overallRating: 5, asked: 'firma.2', answers: [null, 2] })
    })

    it('si sube a 5, no manda el comentario ni el nombre que ya no ve', async () => {
      await abrir(extra)
      fireEvent.click(await estrella(4))
      fireEvent.change(screen.getByPlaceholderText('receipt.review.commentPlaceholder'), { target: { value: 'Tardaron' } })
      fireEvent.change(screen.getByPlaceholderText('receipt.review.namePlaceholder'), { target: { value: 'Ana' } })
      fireEvent.click(await estrella(5))
      fireEvent.click(screen.getByText('receipt.review.submit'))
      await waitFor(() => expect(axios.post).toHaveBeenCalled())
      expect(vi.mocked(axios.post).mock.calls[0][1]).toMatchObject({ overallRating: 5, comment: null, customerName: null })
    })

    it('sin la principal no se puede enviar; con 1 a 4 además pide qué mejorar', async () => {
      await abrir(extra)
      fireEvent.click(await screen.findByRole('button', { name: '¿La comida?: 1' }))
      expect(screen.queryByText('receipt.review.submit')).not.toBeInTheDocument()
      fireEvent.click(await estrella(2))
      expect(screen.getByPlaceholderText('receipt.review.commentPlaceholder')).toBeInTheDocument()
      fireEvent.click(screen.getByText('receipt.review.submit'))
      expect(await screen.findByText('receipt.review.thanksTitle')).toBeInTheDocument()
      expect(vi.mocked(axios.post).mock.calls[0][1]).toMatchObject({ overallRating: 2, answers: [1, null] })
    })
  })
})
