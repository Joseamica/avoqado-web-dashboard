// hz:5fad4f26:D10 (Codex r1 #8): el SERVIDOR puede negar la activación («Todavía no se puede activar la cuenta…», un grupo de extras se
// quedaría sin vender). El dueño cierra el asistente, corrige el menú y vuelve: los documentos que ya subió siguen ahí, no los vuelve a
// subir. La ficha del negocio no los tiene (el 400 no guardó nada), así que salen de lo que se subió en esta sesión.
// Codex r2 #5: también si RECARGA la página antes de volver (un borrador por sucursal en la pestaña; se borra al activar).
// Codex r3 #5: una subida que termina después de cambiar de sucursal se queda en la sucursal donde EMPEZÓ, y montar el asistente en
// StrictMode (doble montaje en desarrollo) no borra el borrador.
import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import { getVenuePlan } from '@/services/features.service'
import { ConversionWizard } from '../ConversionWizard'
import { OFERTA_V1, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
vi.mock('react-i18next', async () => {
  const [{ default: common }, { default: onboarding }, { default: billing }] = await Promise.all([
    import('@/locales/es/common.json'),
    import('@/locales/es/onboarding.json'),
    import('@/locales/es/billing.json'),
  ])
  const porEspacio: Record<string, unknown> = { common, onboarding, billing }
  const traductor = (ns?: string) => {
    const raiz = porEspacio[ns ?? 'common']
    return (key: string, params: Record<string, unknown> = {}) => {
      const buscar = (llave: string) => llave.split('.').reduce((node: any, part) => node?.[part], raiz)
      return String(buscar(key) ?? params.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name]))
    }
  }
  return { useTranslation: (ns?: string) => ({ t: traductor(ns), i18n: { language: 'es' } }) }
})
const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastSpy }) }))
vi.mock('@/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('firebase/storage', () => ({
  ref: (_storage: unknown, path: string) => ({ path }),
  uploadBytesResumable: () => ({ on: (_e: string, _p: unknown, _error: unknown, listo: () => void) => listo() }),
  getDownloadURL: async (r: { path: string }) => `https://docs.example.com/${r.path}`,
}))
vi.mock('@/services/features.service', () => ({ getVenuePlan: vi.fn(), createPlanCheckoutSession: vi.fn() }))

/** La demo ya eligió persona física al registrarse, pero no ha subido documentos. */
const NEGOCIO = { id: 'venue', entityType: 'PERSONA_FISICA' }
const MOTIVO =
  'Todavía no se puede activar la cuenta: al activarla se borran las opciones de ejemplo y un grupo de extras se quedaría sin poder venderse.'

const siguiente = () => document.querySelector('[data-tour="conversion-next-btn"]') as HTMLButtonElement
const confirmar = () => document.querySelector('[data-tour="conversion-submit-btn"]') as HTMLButtonElement
const convertir = () => vi.mocked(api.post).mock.calls.filter(([url]) => String(url).endsWith('/convert-from-demo'))
const subir = async (id: string) => {
  const input = document.getElementById(id) as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File(['x'], `${id}.pdf`, { type: 'application/pdf' })] } })
  await waitFor(() => expect(screen.getByText(`${id}.pdf`)).toBeInTheDocument())
}

beforeEach(() => {
  sessionStorage.clear()
  toastSpy.mockReset()
  ofertaActual.valor = OFERTA_V1
  vi.stubGlobal('fetch', async () => ({ blob: async () => new Blob(['x'], { type: 'application/pdf' }) }))
  vi.mocked(api.get).mockReset()
  vi.mocked(api.get).mockResolvedValue({ data: { data: NEGOCIO } } as never)
  vi.mocked(getVenuePlan).mockReset()
  vi.mocked(getVenuePlan).mockResolvedValue({ hasPlan: false, state: 'none', planTier: null, grandfathered: false } as never)
  vi.mocked(api.post).mockReset()
  let intento = 0
  vi.mocked(api.post).mockImplementation((async (url: string) => {
    if (url.includes('/upload-document')) {
      return { data: { success: true, data: { buffer: 'eA==', filename: 'doc.pdf', mimeType: 'application/pdf' } } }
    }
    if (++intento === 1) throw Object.assign(new Error('400'), { response: { status: 400, data: { message: MOTIVO } } })
    return { data: { success: true, data: { id: 'venue' } } }
  }) as never)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ConversionWizard · un rechazo del SERVIDOR no hace volver a subir los documentos', () => {
  it('🔴 sube sus 4 documentos, la activación se niega, cierra, vuelve a abrir y activa sin volver a subirlos', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
    const asistente = (open: boolean) => (
      <QueryClientProvider client={cliente}>
        <ConversionWizard open={open} onOpenChange={vi.fn()} venueId="venue" venueSlug="demo" venueName="Demo" />
      </QueryClientProvider>
    )
    // Al cerrar y reabrir, Radix deja `pointer-events: none` en el body un momento: el clic va directo.
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const vista = render(asistente(true))

    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    await subir('idDocument')
    await subir('rfcDocument')
    await user.click(siguiente())
    await subir('comprobanteDomicilio')
    await subir('caratulaBancaria')
    await user.click(siguiente())
    await user.click(siguiente())
    await user.click(confirmar())
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ description: MOTIVO })))

    // Cierra para corregir el menú y vuelve a abrir.
    vista.rerender(asistente(false))
    vista.rerender(asistente(true))
    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    await user.click(siguiente())
    await user.click(siguiente())
    await user.click(siguiente())
    await user.click(confirmar())

    await waitFor(() => expect(convertir()).toHaveLength(2))
    expect(convertir()[1][1]).toMatchObject({
      idDocumentUrl: expect.stringContaining('ID.'),
      rfcDocumentUrl: expect.stringContaining('CSF.'),
      comprobanteDomicilioUrl: expect.stringContaining('documents/'),
      caratulaBancariaUrl: expect.stringContaining('documents/'),
    })
  })

  it('🔴 r2 #5 · la activación se niega, RECARGA la página, vuelve y activa sin volver a subirlos; al activar se borra el borrador', async () => {
    const asistente = (cliente: QueryClient) => (
      <QueryClientProvider client={cliente}>
        <ConversionWizard open onOpenChange={vi.fn()} venueId="venue" venueSlug="demo" venueName="Demo" />
      </QueryClientProvider>
    )
    const nuevoCliente = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const vista = render(asistente(nuevoCliente()))

    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    await subir('idDocument')
    await subir('rfcDocument')
    await user.click(siguiente())
    await subir('comprobanteDomicilio')
    await subir('caratulaBancaria')
    await user.click(siguiente())
    await user.click(siguiente())
    await user.click(confirmar())
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ description: MOTIVO })))

    // Recarga: se desmonta todo, memoria y caché incluidas.
    vista.unmount()
    render(asistente(nuevoCliente()))
    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    await user.click(siguiente())
    await user.click(siguiente())
    await user.click(siguiente())
    await user.click(confirmar())

    await waitFor(() => expect(convertir()).toHaveLength(2))
    expect(convertir()[1][1]).toMatchObject({
      idDocumentUrl: expect.stringContaining('ID.'),
      rfcDocumentUrl: expect.stringContaining('CSF.'),
      comprobanteDomicilioUrl: expect.stringContaining('documents/'),
      caratulaBancariaUrl: expect.stringContaining('documents/'),
    })
    await waitFor(() => expect(Object.keys(sessionStorage).filter(k => k.includes('venue'))).toEqual([]))
  })
})

describe('ConversionWizard · el borrador es de la sucursal donde se subió (Codex r3 #5)', () => {
  const llave = (venueId: string) => `avq:conversion-docs:${venueId}`
  const nuevoCliente = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

  it('🔴 sube la INE en A, cambia a B mientras dice «Subiendo archivo...»: la INE queda en A y B no la ve (ni al recargar)', async () => {
    let terminarSubida!: () => void
    const subidaDeA = new Promise<void>(r => (terminarSubida = r))
    vi.mocked(api.post).mockImplementation((async (url: string) => {
      if (url.includes('/venues/venue-a/upload-document')) await subidaDeA
      return { data: { success: true, data: { buffer: 'eA==', filename: 'doc.pdf', mimeType: 'application/pdf' } } }
    }) as never)
    const cliente = nuevoCliente()
    const asistente = (venueId: string) => (
      <QueryClientProvider client={cliente}>
        <ConversionWizard open onOpenChange={vi.fn()} venueId={venueId} venueSlug={venueId} venueName={venueId} />
      </QueryClientProvider>
    )
    const vista = render(asistente('venue-a'))
    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    const input = document.getElementById('idDocument') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'ine-de-a.pdf', { type: 'application/pdf' })] } })
    await waitFor(() => expect(screen.getByText('Subiendo archivo...')).toBeInTheDocument())

    vista.rerender(asistente('venue-b'))
    terminarSubida()

    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(llave('venue-a')) ?? '{}').idDocumentUrl).toContain('ID.'))
    expect(sessionStorage.getItem(llave('venue-b'))).toBeNull()
    expect(screen.queryByText('Documento ya cargado')).not.toBeInTheDocument()

    // Recarga ya en B.
    vista.unmount()
    render(
      <QueryClientProvider client={nuevoCliente()}>
        <ConversionWizard open onOpenChange={vi.fn()} venueId="venue-b" venueSlug="venue-b" venueName="venue-b" />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    expect(screen.queryByText('Documento ya cargado')).not.toBeInTheDocument()
  })

  it('🔴 r4 #2 · una INE vieja que termina después NO pisa la corregida (cierra a media subida, vuelve y sube otra)', async () => {
    let terminarLaVieja!: () => void
    const laVieja = new Promise<void>(r => (terminarLaVieja = r))
    let subidas = 0
    vi.mocked(api.post).mockImplementation((async (url: string) => {
      if (url.includes('/venues/venue-a/upload-document') && ++subidas === 1) {
        await laVieja
        return { data: { success: true, data: { buffer: 'eA==', filename: 'vieja.pdf', mimeType: 'application/pdf' } } }
      }
      return { data: { success: true, data: { buffer: 'eA==', filename: 'nueva.png', mimeType: 'image/png' } } }
    }) as never)
    const asistente = () => (
      <QueryClientProvider client={nuevoCliente()}>
        <ConversionWizard open onOpenChange={vi.fn()} venueId="venue-a" venueSlug="venue-a" venueName="venue-a" />
      </QueryClientProvider>
    )
    // DUEÑO sube la INE y cierra mientras dice «Subiendo archivo...».
    const primera = render(asistente())
    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    fireEvent.change(document.getElementById('idDocument') as HTMLInputElement, {
      target: { files: [new File(['x'], 'ine-vieja.pdf', { type: 'application/pdf' })] },
    })
    await waitFor(() => expect(screen.getByText('Subiendo archivo...')).toBeInTheDocument())
    primera.unmount()

    // Vuelve, sube la INE corregida y ésa termina primero.
    render(asistente())
    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    fireEvent.change(document.getElementById('idDocument') as HTMLInputElement, {
      target: { files: [new File(['x'], 'ine-corregida.png', { type: 'image/png' })] },
    })
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(llave('venue-a')) ?? '{}').idDocumentUrl).toMatch(/ID\.png$/))

    // La vieja termina al último: el borrador sigue con la corregida.
    terminarLaVieja()
    await new Promise(r => setTimeout(r, 50))
    expect(JSON.parse(sessionStorage.getItem(llave('venue-a')) ?? '{}').idDocumentUrl).toMatch(/ID\.png$/)
  })

  it('🔴 con StrictMode (doble montaje en desarrollo), al recargar sigue «Documento ya cargado» y el borrador no se borra', async () => {
    sessionStorage.setItem(llave('venue'), JSON.stringify({ idDocumentUrl: 'https://docs.example.com/venues/demo/ID.pdf' }))

    render(
      <StrictMode>
        <QueryClientProvider client={nuevoCliente()}>
          <ConversionWizard open onOpenChange={vi.fn()} venueId="venue" venueSlug="demo" venueName="Demo" />
        </QueryClientProvider>
      </StrictMode>,
    )

    await waitFor(() => expect(screen.getByText(/Paso 2/)).toBeInTheDocument())
    expect(screen.getByText('Documento ya cargado')).toBeInTheDocument()
    expect(JSON.parse(sessionStorage.getItem(llave('venue')) ?? '{}').idDocumentUrl).toBe('https://docs.example.com/venues/demo/ID.pdf')
  })
})
