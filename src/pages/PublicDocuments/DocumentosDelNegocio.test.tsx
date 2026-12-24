import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DocumentosDelNegocio from './DocumentosDelNegocio'
import i18n from './i18n'
import { documentosDelNegocio, type DocumentosDelNegocio as Datos } from '@/services/publicDocuments.service'

vi.mock('@/services/publicDocuments.service', async () => {
  const real = await vi.importActual<typeof import('@/services/publicDocuments.service')>('@/services/publicDocuments.service')
  return { ...real, documentosDelNegocio: { ver: vi.fn(), subir: vi.fn(), enviar: vi.fn() } }
})
const api = vi.mocked(documentosDelNegocio)
const liga = 'eyJ2IjoidjEifQ'
const token = 'a'.repeat(64)
const CUATRO = ['ineUrl', 'rfcDocumentUrl', 'comprobanteDomicilioUrl', 'caratulaBancariaUrl']
const datos = (guardados: string[], extra: Partial<Datos> = {}): Datos => ({
  negocio: 'Estética Luna',
  estado: 'ABIERTO',
  documentos: CUATRO.map(key => ({
    key,
    estado: guardados.includes(key) ? ('GUARDADO' as const) : ('FALTA' as const),
    opcional: false,
    editable: true,
  })),
  puedeEnviar: guardados.length === 4,
  maxBytes: 10 * 1024 * 1024,
  ...extra,
})
const falla = (status?: number, data?: object) => Object.assign(new Error('x'), status ? { response: { status, data } } : {})
const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DocumentosDelNegocio liga={liga} />
    </QueryClientProvider>,
  )
const elegir = (nombre: string, archivo = new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' })) =>
  fireEvent.change(screen.getByLabelText(`Agregar archivo: ${nombre}`), { target: { files: [archivo] } })
const enviar = () => screen.getByRole('button', { name: /Enviar a Revisión/ })

beforeEach(() => {
  vi.resetAllMocks()
  void i18n.changeLanguage('es')
  history.replaceState({}, '', `/documentos/${liga}#token=${token}`)
  sessionStorage.clear()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  onlineManager.setOnline(true)
})
afterEach(cleanup)

describe('subir los documentos desde el correo', () => {
  it('enseña qué falta, quita la clave de la dirección y no pide iniciar sesión', async () => {
    api.ver.mockResolvedValue(datos(['ineUrl']))
    montar()
    expect(await screen.findByText('Estética Luna')).toBeVisible()
    expect(screen.getByText('1 de 4 documentos listos')).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Identificación oficial' })).getByText('Guardado')).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Carátula del banco' })).getByText('Falta')).toBeVisible()
    expect(api.ver).toHaveBeenCalledWith(liga, token)
    expect(window.location.hash).toBe('')
    expect(screen.queryByText(/KYC|contraseña|iniciar sesión/i)).not.toBeInTheDocument()
    expect(enviar()).toBeDisabled()
  })

  it('sube uno y dice «Guardado» sólo cuando el SERVIDOR lo tiene', async () => {
    api.ver.mockResolvedValueOnce(datos([])).mockResolvedValue(datos(['ineUrl']))
    let terminar!: () => void
    api.subir.mockReturnValue(new Promise<void>(r => (terminar = r)))
    montar()
    await screen.findByText('0 de 4 documentos listos')
    elegir('Identificación oficial')
    expect(await screen.findByRole('progressbar', { name: 'Identificación oficial' })).toBeVisible()
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument()
    terminar()
    expect(await screen.findByText('1 de 4 documentos listos')).toBeVisible()
    expect(api.subir.mock.calls[0].slice(0, 3)).toEqual([liga, token, 'ineUrl'])
  })

  it('si se pierde la respuesta, deja reintentar el mismo archivo', async () => {
    api.ver.mockResolvedValue(datos([]))
    api.subir.mockRejectedValueOnce(falla()).mockResolvedValue(undefined)
    montar()
    await screen.findByText('0 de 4 documentos listos')
    elegir('Identificación oficial')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se confirmó la carga')
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(api.subir).toHaveBeenCalledTimes(2))
    expect(api.subir.mock.calls[1][3]).toBe(api.subir.mock.calls[0][3])
  })

  it('un archivo muy grande no sale del teléfono; uno que el SERVIDOR no acepta dice por qué y pide otro', async () => {
    api.ver.mockResolvedValue(datos([]))
    montar()
    await screen.findByText('0 de 4 documentos listos')
    const enorme = new File(['x'], 'foto.jpg', { type: 'image/jpeg' })
    Object.defineProperty(enorme, 'size', { value: 11 * 1024 * 1024 })
    elegir('Identificación oficial', enorme)
    expect(await screen.findByRole('alert')).toHaveTextContent('10 MB')
    expect(api.subir).not.toHaveBeenCalled()
    api.subir.mockRejectedValue(falla(400, { message: 'Ese archivo no es un PDF, JPG o PNG. Elige otro.' }))
    elegir('Identificación oficial')
    expect(await screen.findByText('Ese archivo no es un PDF, JPG o PNG. Elige otro.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('con los 4 envía una vez y confirma; si falla la red, se puede volver a tocar', async () => {
    api.ver.mockResolvedValue(datos(CUATRO))
    api.enviar.mockRejectedValueOnce(falla()).mockResolvedValue(undefined)
    montar()
    await waitFor(() => expect(enviar()).toBeEnabled())
    fireEvent.click(enviar())
    fireEvent.click(enviar())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se confirmó el envío')
    expect(api.enviar).toHaveBeenCalledTimes(1)
    api.ver.mockResolvedValue(datos([], { estado: 'ENVIADO', documentos: [] }))
    fireEvent.click(enviar())
    expect(await screen.findByRole('heading', { name: 'Recibimos tus documentos' })).toBeVisible()
  })

  it('tras un rechazo dice el motivo y sólo deja cambiar los señalados', async () => {
    api.ver.mockResolvedValue(
      datos(CUATRO, {
        estado: 'RECHAZADO',
        motivo: 'La foto de tu INE salió borrosa',
        puedeEnviar: false,
        documentos: CUATRO.map(key => ({
          key,
          estado: key === 'ineUrl' ? ('CAMBIAR' as const) : ('GUARDADO' as const),
          opcional: false,
          editable: key === 'ineUrl',
        })),
      }),
    )
    montar()
    expect(await screen.findByText('La foto de tu INE salió borrosa')).toBeVisible()
    expect(screen.getByText('Hay que cambiarlo')).toBeVisible()
    expect(document.querySelectorAll('input[type=file]')).toHaveLength(1)
    expect(enviar()).toBeDisabled()
  })

  it('si otro teléfono ya los envió mientras subía, enseña «Recibimos tus documentos»', async () => {
    api.ver.mockResolvedValueOnce(datos([])).mockResolvedValue(datos([], { estado: 'ENVIADO', documentos: [] }))
    api.subir.mockRejectedValue(falla(410, { code: 'DOCUMENTOS_YA_ENVIADOS' }))
    montar()
    await screen.findByText('0 de 4 documentos listos')
    elegir('Identificación oficial')
    expect(await screen.findByText('Recibimos tus documentos')).toBeVisible()
    // Y no le hace creer que ese archivo también entró.
    expect(screen.getByRole('alert')).toHaveTextContent('El último archivo que elegiste no se guardó')
  })

  it.each(['ENVIADO', 'APROBADO'] as const)('%s: si falta la dirección del local, lo dice y lleva a ponerla', async estado => {
    api.ver.mockResolvedValue(datos([], { estado, documentos: [], faltaDireccion: '/venues/estetica-luna/activar-cobros' }))
    montar()
    expect(await screen.findByText(/Sólo falta la dirección de tu sucursal/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Poner la dirección' })).toHaveAttribute('href', '/venues/estetica-luna/activar-cobros')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('recién enviado también dice que falta la dirección, sin recargar la página', async () => {
    api.ver
      .mockResolvedValueOnce(datos(CUATRO))
      .mockResolvedValue(datos([], { estado: 'ENVIADO', documentos: [], faltaDireccion: '/venues/x/activar-cobros' }))
    api.enviar.mockResolvedValue(undefined)
    montar()
    await waitFor(() => expect(enviar()).toBeEnabled())
    fireEvent.click(enviar())
    expect(await screen.findByRole('link', { name: 'Poner la dirección' })).toBeVisible()
  })

  it('al cambiar uno guardado avisa que quita el anterior, y el tope del día dice su razón', async () => {
    api.ver.mockResolvedValue(datos(['ineUrl']))
    api.subir.mockRejectedValue(falla(429, { message: 'Van muchos archivos por hoy. Sigue mañana o desde tu panel.' }))
    montar()
    expect(await screen.findByText('Reemplaza al que ya guardaste')).toBeVisible()
    elegir('Identificación oficial')
    expect(await screen.findByRole('alert')).toHaveTextContent('Van muchos archivos por hoy')
  })

  it.each([
    [falla(410, { code: 'LIGA_VENCIDA' }), 'Esta liga ya venció'],
    [falla(410, {}), 'Esta liga ya no está disponible'],
    [falla(404, {}), 'Esta liga ya no está disponible'],
  ])('una liga que ya no sirve lo dice y ofrece el panel (%#)', async (error, titulo) => {
    api.ver.mockRejectedValue(error)
    montar()
    expect(await screen.findByText(titulo)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Entrar a mi panel' })).toHaveAttribute('href', '/')
  })

  it('un rechazo que no señala cuáles dice qué hacer, en vez de «4 de 4 documentos listos» con el botón apagado', async () => {
    api.ver
      .mockResolvedValueOnce(datos(CUATRO, { estado: 'RECHAZADO', puedeEnviar: false }))
      .mockResolvedValue(datos(CUATRO, { estado: 'RECHAZADO' }))
    montar()
    expect(await screen.findByText('Cambia al menos un documento para volver a enviarlos')).toBeVisible()
    expect(screen.queryByText(/documentos listos/)).not.toBeInTheDocument()
    elegir('Identificación oficial')
    expect(await screen.findByText('4 de 4 documentos listos')).toBeVisible()
    expect(enviar()).toBeEnabled()
  })

  it('si la liga vence con la página abierta lo dice, no culpa a la conexión', async () => {
    const vencida = falla(410, { code: 'LIGA_VENCIDA' })
    api.ver.mockResolvedValueOnce(datos([])).mockRejectedValue(vencida)
    api.subir.mockRejectedValue(vencida)
    montar()
    await screen.findByText('0 de 4 documentos listos')
    elegir('Identificación oficial')
    expect(await screen.findByRole('link', { name: 'Entrar a mi panel' })).toBeVisible()
    expect(screen.queryByText(/Revisa tu conexión/)).not.toBeInTheDocument()
  })

  it('el aviso de un archivo que no entró se va al guardar otro, aunque envíe el otro teléfono', async () => {
    api.ver
      .mockResolvedValueOnce(datos([]))
      .mockResolvedValueOnce(datos(CUATRO, { estado: 'RECHAZADO' }))
      .mockResolvedValue(datos([], { estado: 'ENVIADO', documentos: [] }))
    api.subir.mockRejectedValueOnce(falla(410, { code: 'DOCUMENTOS_YA_ENVIADOS' })).mockResolvedValue(undefined as never)
    montar()
    await screen.findByText('0 de 4 documentos listos')
    elegir('Identificación oficial')
    await screen.findByText('4 de 4 documentos listos')
    elegir('Identificación oficial')
    expect(await screen.findByText('Recibimos tus documentos')).toBeVisible()
    expect(screen.queryByText(/no se guardó/)).not.toBeInTheDocument()
  })

  it('si no pudo recargar y toca «Enviar a Revisión», sigue diciendo que ese archivo quedó fuera', async () => {
    api.ver
      .mockResolvedValueOnce(datos(CUATRO))
      .mockRejectedValueOnce(falla())
      .mockResolvedValue(datos([], { estado: 'ENVIADO', documentos: [] }))
    api.subir.mockRejectedValue(falla(410, { code: 'DOCUMENTOS_YA_ENVIADOS' }))
    api.enviar.mockResolvedValue(undefined as never)
    montar()
    await screen.findByText('4 de 4 documentos listos')
    elegir('Identificación oficial')
    await waitFor(() => expect(api.ver).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(enviar()).toBeEnabled())
    fireEvent.click(enviar())
    expect(await screen.findByText('Recibimos tus documentos')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('El último archivo que elegiste no se guardó')
  })

  it('si la segunda carga se cae por la red, el aviso de la primera no se pierde', async () => {
    api.ver
      .mockResolvedValueOnce(datos(CUATRO))
      .mockRejectedValueOnce(falla())
      .mockResolvedValue(datos([], { estado: 'ENVIADO', documentos: [] }))
    api.subir.mockRejectedValueOnce(falla(410, { code: 'DOCUMENTOS_YA_ENVIADOS' })).mockRejectedValue(falla())
    api.enviar.mockResolvedValue(undefined as never)
    montar()
    await screen.findByText('4 de 4 documentos listos')
    elegir('Identificación oficial')
    await waitFor(() => expect(api.ver).toHaveBeenCalledTimes(2))
    elegir('Identificación oficial')
    await waitFor(() => expect(api.subir).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(enviar()).toBeEnabled())
    fireEvent.click(enviar())
    expect(await screen.findByText('Recibimos tus documentos')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('El último archivo que elegiste no se guardó')
  })

  it('sin internet al abrir: reintentar; sin clave: volver al correo', async () => {
    api.ver.mockRejectedValueOnce(falla()).mockResolvedValue(datos([]))
    const vista = montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('0 de 4 documentos listos')).toBeVisible()
    vista.unmount()
    sessionStorage.clear()
    history.replaceState({}, '', `/documentos/${liga}`)
    api.ver.mockClear()
    montar()
    expect(await screen.findByText('Abre esta página desde tu correo')).toBeVisible()
    expect(api.ver).not.toHaveBeenCalled()
  })
})
