import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
vi.mock('@/services/referrals.service', () => ({ default: { updateConfig: (...a: unknown[]) => updateConfig(...a) } }))

const BIENVENIDA = 'referrals-message-welcomeMessageTemplate'
const NIVEL = 'referrals-message-tierUpMessageTemplate'
const DE_SIEMPRE = 'Ya eres parte de {{negocio}}. Aquí tienes tu código de referido para compartir con tus amistades y tu familia.'

let client: QueryClient
const pintar = (config: Partial<ReferralProgramConfig> = {}) => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const con = (c: Partial<ReferralProgramConfig>) => (
    <QueryClientProvider client={client}>
      <ReferralMessages venueId="venue-1" config={{ active: true, ...c }} />
    </QueryClientProvider>
  )
  const vista = render(con(config))
  return { otraVez: (c: Partial<ReferralProgramConfig>) => vista.rerender(con(c)) }
}
const abrir = (cual: string) => fireEvent.click(screen.getByTestId(`${cual}-edit-btn`))
const caja = () => screen.getByRole('textbox') as HTMLTextAreaElement
const escribir = (value: string) => fireEvent.change(caja(), { target: { value } })
const guardar = () => fireEvent.click(screen.getByText('messages.save'))

describe('ReferralMessages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    canMock.mockReturnValue(true)
    updateConfig.mockResolvedValue({ ok: true })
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

  it('sin cambiar nada no manda nada', () => {
    pintar()
    abrir(NIVEL)
    guardar()
    expect(updateConfig).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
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
    pintar()
    client.setQueryData(['referrals-config', 'venue-1'], { active: true, codePrefix: 'NORTE' })
    abrir(BIENVENIDA)
    escribir('Hola')
    guardar()
    await waitFor(() =>
      expect(client.getQueryData(['referrals-config', 'venue-1'])).toEqual({
        active: true,
        codePrefix: 'NORTE',
        welcomeMessageTemplate: 'Hola',
      }),
    )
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

  it('si otra persona lo cambia con la ventana abierta, no se borra lo que se escribe y se avisa', () => {
    const { otraVez } = pintar()
    abrir(BIENVENIDA)
    escribir('Hola')
    expect(screen.queryByText(/messages.changedByOther/)).not.toBeInTheDocument()
    otraVez({ welcomeMessageTemplate: 'De otra persona' })
    expect(caja()).toHaveValue('Hola')
    expect(screen.getByText('messages.changedByOther(texto=De otra persona)')).toBeInTheDocument()
  })

  it('si se pierde la respuesta, regresar al de siempre SÍ se manda: el SERVIDOR pudo guardar lo anterior', async () => {
    updateConfig.mockRejectedValueOnce(new Error('Network Error'))
    const { otraVez } = pintar()
    client.setQueryData(['referrals-config', 'venue-1'], { active: true })
    abrir(BIENVENIDA)
    escribir('Sólo por hoy')
    guardar()
    await screen.findByText('basicsEditor.error')
    expect(client.getQueryState(['referrals-config', 'venue-1'])?.isInvalidated).toBe(true) // la lista se vuelve a leer
    otraVez({ welcomeMessageTemplate: 'Sólo por hoy' })
    expect(screen.queryByText(/messages.changedByOther/)).not.toBeInTheDocument() // es lo suyo, no de otra persona
    fireEvent.click(screen.getByText('messages.useUsual'))
    guardar()
    await waitFor(() => expect(updateConfig).toHaveBeenLastCalledWith('venue-1', { welcomeMessageTemplate: '' }))
  })

  it('sin permiso para configurar se leen, pero no hay «Editar»', () => {
    canMock.mockReturnValue(false)
    pintar({ welcomeMessageTemplate: 'Hola' })
    expect(screen.getByTestId(BIENVENIDA)).toHaveTextContent('Hola')
    expect(screen.queryByTestId(`${BIENVENIDA}-edit-btn`)).not.toBeInTheDocument()
  })
})
