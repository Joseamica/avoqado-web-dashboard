import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import ReferralMessages from '../ReferralMessages'
import type { ReferralProgramConfig } from '@/types/referrals'

// hz:5f9d6fb6:D3: los correos de referidos ya usan el mensaje del negocio (hz:5f9d6fb6:D1), pero no había dónde escribirlo.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts
        ? `${key}(${Object.entries(opts)
            .map(([k, v]) => `${k}=${v}`)
            .join(',')})`
        : key,
    i18n: { language: 'es' },
  }),
}))
const toastMock = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-1', venue: { name: 'Barbería Norte' } }) }))
const canMock = vi.fn()
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: canMock, canAny: canMock, canAll: canMock }) }))
const updateConfig = vi.fn()
const getConfig = vi.fn()
vi.mock('@/services/referrals.service', () => ({
  default: { updateConfig: (...a: unknown[]) => updateConfig(...a), getConfig: (...a: unknown[]) => getConfig(...a) },
}))

const BIENVENIDA = 'referrals-message-welcomeMessageTemplate'
const NIVEL = 'referrals-message-tierUpMessageTemplate'
const DE_SIEMPRE = 'Ya eres parte de {{negocio}}. Aquí tienes tu código de referido para compartir con tus amistades y tu familia.'

const LLAVE = ['referrals-config', 'venue-1']
let client: QueryClient
let servidor: ReferralProgramConfig // lo que hay guardado de verdad
const guardaEnElServidor = async (_venue: string, cambio: object) => {
  servidor = { ...servidor, ...cambio }
  return { ok: true }
}
const pierdeLaRespuesta = async (venue: string, cambio: object) => {
  await guardaEnElServidor(venue, cambio)
  throw new Error('Network Error')
}
/** La página: lee la configuración con la misma llave que `ReferralsSettings`. */
function Pagina() {
  const { data } = useQuery<ReferralProgramConfig>({ queryKey: LLAVE, queryFn: () => getConfig('venue-1') })
  return <ReferralMessages venueId="venue-1" config={data!} />
}
const pintar = (config: Partial<ReferralProgramConfig> = {}) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  servidor = { active: true, ...config }
  client.setQueryData(LLAVE, servidor)
  render(
    <QueryClientProvider client={client}>
      <Pagina />
    </QueryClientProvider>,
  )
}
const volverALaPestana = () => act(() => client.invalidateQueries({ queryKey: LLAVE }))
const abrir = (cual: string) => fireEvent.click(screen.getByTestId(`${cual}-edit-btn`))
const caja = () => screen.getByRole('textbox') as HTMLTextAreaElement
const escribir = (value: string) => fireEvent.change(caja(), { target: { value } })
const guardar = () => fireEvent.click(screen.getByText('messages.save'))

describe('ReferralMessages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    canMock.mockReturnValue(true)
    updateConfig.mockImplementation(guardaEnElServidor)
    getConfig.mockImplementation(async () => servidor)
  })

  it('enseña el mensaje guardado, y «el de siempre» cuando no hay uno', () => {
    pintar({ welcomeMessageTemplate: 'Hola {{nombre}}' })
    expect(screen.getByTestId(BIENVENIDA)).toHaveTextContent('Hola {{nombre}}')
    expect(screen.getByTestId(NIVEL)).toHaveTextContent('messages.usual')
  })

  it('uno viejo con un dato que no existe no se manda: la lista dice «el de siempre» y al abrirlo dice por qué', () => {
    pintar({ welcomeMessageTemplate: 'Hola {{customerName}}' })
    expect(screen.getByTestId(BIENVENIDA)).toHaveTextContent('messages.usual')
    abrir(BIENVENIDA)
    expect(screen.getByText('messages.unknown(dato={{customerName}})')).toBeInTheDocument()
    expect(screen.getByText('messages.save')).toBeDisabled()
  })

  it('abre con el texto que hoy sale, y guarda sólo el que se cambió', async () => {
    pintar()
    abrir(BIENVENIDA)
    expect(caja()).toHaveValue(DE_SIEMPRE)
    escribir('  Hola {{nombre}}, trae tu identificación.  ')
    expect(screen.getByTestId('referrals-message-preview')).toHaveTextContent('Hola Ana, trae tu identificación.')
    guardar()
    await waitFor(() =>
      expect(updateConfig).toHaveBeenCalledWith('venue-1', { welcomeMessageTemplate: 'Hola {{nombre}}, trae tu identificación.' }),
    )
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
  })

  it('sin cambiar nada no manda nada', async () => {
    pintar()
    abrir(BIENVENIDA)
    guardar()
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
    expect(updateConfig).not.toHaveBeenCalled()
  })

  it.each([
    ['«Usar el de siempre»', () => fireEvent.click(screen.getByText('messages.useUsual'))],
    ['dejarlo vacío', () => escribir('   ')],
  ])('%s guarda vacío: así el SERVIDOR pone el suyo', async (_nombre, hacer) => {
    pintar({ welcomeMessageTemplate: 'Hola' })
    abrir(BIENVENIDA)
    hacer()
    expect(screen.getByTestId('referrals-message-preview')).toHaveTextContent('Ya eres parte de Barbería Norte.')
    guardar()
    await waitFor(() => expect(updateConfig).toHaveBeenCalledWith('venue-1', { welcomeMessageTemplate: '' }))
  })

  it('un dato se inserta donde está el cursor', () => {
    pintar({ tierUpMessageTemplate: 'Usa  hoy' })
    abrir(NIVEL)
    caja().setSelectionRange(4, 4)
    fireEvent.click(screen.getByText('messages.data.cupon'))
    expect(caja()).toHaveValue('Usa {{cupon}} hoy')
    expect(screen.queryByText('messages.data.codigo')).not.toBeInTheDocument()
  })

  it('la lista cambia al guardar, sin esperar a que se vuelva a leer', async () => {
    pintar({ codePrefix: 'NORTE' })
    abrir(BIENVENIDA)
    escribir('Hola')
    getConfig.mockImplementationOnce(async () => servidor).mockReturnValue(new Promise(() => {})) // sólo contesta la lectura de «Guardar»
    guardar()
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
    expect(screen.getByTestId(BIENVENIDA)).toHaveTextContent('Hola')
    expect(client.getQueryData(LLAVE)).toEqual({ active: true, codePrefix: 'NORTE', welcomeMessageTemplate: 'Hola' })
  })

  it('si el SERVIDOR lo rechaza, dice por qué y no borra lo escrito', async () => {
    updateConfig.mockRejectedValue({ response: { data: { message: 'No se pudo' } } })
    pintar()
    abrir(BIENVENIDA)
    escribir('Hola')
    guardar()
    expect(await screen.findByText('No se pudo')).toBeInTheDocument()
    expect(caja()).toHaveValue('Hola')
  })

  it('mientras guarda no se cierra con Esc ni se manda dos veces', async () => {
    updateConfig.mockReturnValue(new Promise(() => {}))
    pintar()
    abrir(BIENVENIDA)
    escribir('Hola')
    const boton = screen.getByText('messages.save')
    fireEvent.click(boton)
    fireEvent.click(boton)
    await screen.findByText('basicsEditor.saving')
    fireEvent.keyDown(caja(), { key: 'Escape' })
    fireEvent.click(screen.getByText('common:close').closest('button')!)
    expect(caja()).toHaveValue('Hola')
    expect(updateConfig).toHaveBeenCalledTimes(1)
  })

  it('si otra persona lo cambia con la ventana abierta, no se borra lo que se escribe y se avisa', async () => {
    pintar()
    abrir(BIENVENIDA)
    escribir('Hola')
    expect(screen.queryByText(/messages.changed/)).not.toBeInTheDocument()
    servidor = { ...servidor, welcomeMessageTemplate: 'De otra persona' }
    await volverALaPestana()
    expect(await screen.findByText('messages.changed(texto=De otra persona)')).toBeInTheDocument()
    expect(caja()).toHaveValue('Hola')
  })

  it('si otra persona lo cambió y la pantalla no se enteró, el primer «Guardar» avisa y no lo encima; el segundo sí', async () => {
    pintar({ welcomeMessageTemplate: 'Válida el lunes' })
    abrir(BIENVENIDA)
    escribir('Válida el lunes. ¡Te esperamos!')
    servidor = { ...servidor, welcomeMessageTemplate: 'Válida el viernes' }
    guardar()
    expect(await screen.findByText('messages.changed(texto=Válida el viernes)')).toBeInTheDocument()
    expect(updateConfig).not.toHaveBeenCalled()
    guardar()
    await waitFor(() => expect(servidor.welcomeMessageTemplate).toBe('Válida el lunes. ¡Te esperamos!'))
  })

  it('si se pierde la respuesta, regresar al de siempre SÍ se manda: el SERVIDOR pudo guardar lo anterior', async () => {
    updateConfig.mockImplementationOnce(pierdeLaRespuesta)
    pintar()
    abrir(BIENVENIDA)
    escribir('Sólo por hoy')
    guardar()
    await screen.findByText('basicsEditor.error')
    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(screen.queryByText(/messages.changed/)).not.toBeInTheDocument() // lo guardado es justo lo que está escrito
    fireEvent.click(screen.getByText('messages.useUsual'))
    guardar()
    await waitFor(() => expect(servidor.welcomeMessageTemplate).toBe(''))
  })

  it('tras una respuesta perdida, cerrar y reabrir antes de que se vuelva a leer no deja pasar un «ya está» falso', async () => {
    updateConfig.mockImplementationOnce(pierdeLaRespuesta)
    pintar()
    abrir(BIENVENIDA)
    escribir('Último día')
    getConfig.mockImplementationOnce(async () => servidor).mockReturnValueOnce(new Promise(() => {})) // la relectura no llega
    guardar()
    await screen.findByText('basicsEditor.error')
    fireEvent.keyDown(caja(), { key: 'Escape' })
    abrir(BIENVENIDA)
    guardar() // sin tocar nada: en pantalla está el de siempre
    expect(await screen.findByText('messages.changed(texto=Último día)')).toBeInTheDocument()
    guardar()
    await waitFor(() => expect(servidor.welcomeMessageTemplate).toBe(''))
  })

  it('sin permiso para configurar se leen, pero no hay «Editar»', () => {
    canMock.mockReturnValue(false)
    pintar({ welcomeMessageTemplate: 'Hola' })
    expect(screen.getByTestId(BIENVENIDA)).toHaveTextContent('Hola')
    expect(screen.queryByTestId(`${BIENVENIDA}-edit-btn`)).not.toBeInTheDocument()
  })
})
