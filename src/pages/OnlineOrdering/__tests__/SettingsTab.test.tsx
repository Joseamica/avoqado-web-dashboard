import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o ? `${key}|${Object.values(o).join(',')}` : key) }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue-1', venueSlug: 'taqueria', fullBasePath: '/venues/taqueria' }),
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: (d: string) => `T(${d})`, formatDateTime: (d: string) => `DT(${d})` }),
}))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
// El editor real tiene sus propias pruebas. Aquí sólo dice a qué hora abre el lunes y deja cambiarla a las 10:00 (Codex p2v5-r3 #3).
vi.mock('@/pages/Reservations/components/OperatingHoursEditor', () => ({
  OperatingHoursEditor: ({
    value,
    onChange,
  }: {
    value: Record<string, { enabled: boolean; ranges: { open: string; close: string }[] }> | null
    onChange: (next: unknown) => void
  }) => (
    <div data-testid="hours-editor" data-open={value?.monday?.ranges[0]?.open}>
      <button type="button" onClick={() => onChange({ ...value, monday: { enabled: true, ranges: [{ open: '10:00', close: '21:00' }] } })}>
        abrir-a-las-10
      </button>
    </div>
  ),
}))
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: ({ value, size, marginSize, style }: { value: string; size: number; marginSize: number; style: object }) => (
    <canvas data-testid="qr" data-value={value} data-margen={marginSize} width={size} height={size} style={style} />
  ),
}))
const access = { denied: [] as string[], role: 'ADMIN' }
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !access.denied.includes(p), canAny: () => true, canAll: () => true, role: access.role }),
}))
// El editor es el MISMO de Clientes y tiene sus propias pruebas: aquí sólo importa que se abra con el negocio y qué pasa al cerrarlo.
// `sigueMontado` imita la animación de salida de Radix (300 ms en el navegador): el editor sigue en el DOM tras cerrarse.
const editor = { sigueMontado: false }
vi.mock('@/pages/Customers/components/PrivacyNoticeModal', () => ({
  PrivacyNoticeModal: ({ venueId, open, onClose }: { venueId: string; open: boolean; onClose: () => void }) =>
    open || editor.sigueMontado ? (
      <div role="dialog" aria-label="editor-del-aviso" data-venue-id={venueId}>
        <button type="button" onClick={onClose}>
          cerrar-editor
        </button>
      </div>
    ) : null,
}))

const getSettings = vi.fn()
const updateSettings = vi.fn()
const getToPay = vi.fn()
const pauseOrdering = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/onlineOrdering.service')>()
  return {
    ...actual,
    getSettings: (...a: unknown[]) => getSettings(...a),
    updateSettings: (...a: unknown[]) => updateSettings(...a),
    getToPay: (...a: unknown[]) => getToPay(...a),
    pauseOrdering: (...a: unknown[]) => pauseOrdering(...a),
  }
})

import enOnline from '@/locales/en/onlineOrdering.json'
import esOnline from '@/locales/es/onlineOrdering.json'

import { SettingsTab } from '../components/SettingsTab'

const base = (over: Record<string, unknown> = {}) => ({
  enabled: false,
  minOrderAmount: 50,
  defaultPrepMinutes: 20,
  acceptsPayAtPickup: true,
  acceptsCardOnline: false,
  card: { enabled: false, merchantStatus: 'NOT_CONNECTED' },
  manualPause: false,
  pausedUntil: null,
  hours: null,
  lastInboxPollAt: null,
  store: { status: 'DISABLED', reason: 'NOT_ENABLED', pausedUntil: null, manualPause: false },
  requirements: { address: true, phone: true, privacyNotice: true },
  ...over,
})

// La forma REAL del PUT de hoy: los ajustes, SIN `store` ni `requirements` (sólo el GET los trae).
const putToday = (over: Record<string, unknown> = {}) => {
  const { store: _store, requirements: _requirements, ...rest } = base(over)
  return rest
}

const renderTab = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SettingsTab />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/**
 * Espera a que el formulario tenga lo que mandó el servidor. Va después de CADA `renderTab()` que carga datos.
 * `values` de react-hook-form se copia en un EFECTO (`useForm`, 7.66), así que el primer render con datos todavía trae el
 * formulario vacío: interruptores apagados, «Encender» bloqueado y el mínimo sin número. En una máquina lenta la prueba
 * alcanzaba a mirar ese cuadro (CI del 21-oct: dos pruebas distintas en rojo), y «pedido mínimo vacío» pasaba sin probar
 * nada porque vaciaba un campo que todavía estaba vacío.
 * 🔴 No se «arregla» escondiendo ese primer cuadro (esqueleto hasta que cargue): el Controller del mínimo se monta en él y se
 * queda con «vacío» como respaldo, y eso es lo que deja borrar el número; montado ya con 50, al borrarlo vuelve el 50.
 */
const formularioCargado = () => waitFor(() => expect(screen.getByLabelText('settings.minOrder')).not.toHaveValue(null))

/** «Estado de la tienda» en la barra de arriba. */
const estadoTienda = () => document.querySelector('[data-tour="online-ordering-store-status"]') as HTMLElement

/** El renglón de un paso de la lista («Antes de encender la tienda»). */
const paso = (r: string) => screen.getByText(`settings.requirements.${r}.label`).closest('li') as HTMLElement

describe('SettingsTab', () => {
  beforeEach(() => {
    getSettings.mockReset()
    updateSettings.mockReset()
    getToPay.mockReset()
    // Sin respuesta, una consulta que se dispara (p. ej. al volver a «Mi equipo») deja «Query data cannot be undefined» en la salida.
    getToPay.mockResolvedValue({
      counts: { toPay: 0, toDeliver: 0 },
      toPay: [],
      toDeliver: [],
      nextCursors: { toPay: null, toDeliver: null },
    })
    toast.mockReset()
    access.denied = []
    access.role = 'ADMIN'
    editor.sigueMontado = false
  })
  afterEach(() => vi.unstubAllGlobals())

  it('rehidrata el formulario y Guardar empieza deshabilitado', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    expect(screen.getByLabelText('settings.minOrder')).toHaveValue(50)
    expect(screen.getByRole('button', { name: 'settings.save' })).toBeDisabled()
    expect(screen.queryByTestId('hours-editor')).toBeNull()
  })

  it('pausada por muchos pedidos (TOO_BUSY) no dice «Pausada desde Configuración»', async () => {
    getSettings.mockResolvedValue(
      base({ enabled: true, store: { status: 'PAUSED', reason: 'TOO_BUSY', pausedUntil: null, manualPause: false } }),
    )
    renderTab()
    await formularioCargado()
    expect(await screen.findByText('settings.status.pausedBusy')).toBeInTheDocument()
    expect(screen.queryByText('settings.status.pausedManual')).toBeNull()
  })

  it('D662: pausada sola ⇒ «Se pausó sola» y el botón «Reanudar» aquí mismo (con permiso de pausar)', async () => {
    getSettings.mockResolvedValue(
      base({
        enabled: true,
        store: {
          status: 'PAUSED',
          reason: 'MANUAL_PAUSE',
          pausedUntil: null,
          manualPause: false,
          autoPausedAt: '2026-11-20T18:00:00.000Z',
        },
      }),
    )
    pauseOrdering.mockResolvedValue({ pausedUntil: null, manualPause: false })
    renderTab()
    await formularioCargado()
    expect(await screen.findByText('settings.status.pausedMissed')).toBeInTheDocument()
    const reanudar = screen.getByRole('button', { name: 'inbox.pause.resume' })
    // Codex p2-r4 #4: vive dentro del formulario; sin `type="button"` lo enviaría con lo que esté sin guardar.
    expect(reanudar).toHaveAttribute('type', 'button')
    fireEvent.click(reanudar)
    await waitFor(() => expect(pauseOrdering).toHaveBeenCalledWith('venue-1', null))
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('🔴 D662 v5 (Codex p2v5-r1 #2): si la relectura trae ajustes GUARDADOS más nuevos (otra persona apagó), el interruptor y el encabezado salen de la misma lectura; lo que estoy editando se queda', async () => {
    const leida = (over: Record<string, unknown>) =>
      base({ storeReadAt: '2026-11-20T18:00:00.000Z', storeNextDeadlineAt: null, enviadoEn: Date.now(), ...over })
    getSettings.mockResolvedValue(
      leida({
        enabled: true,
        storeVersion: 1,
        store: { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false },
      }),
    )
    renderTab()
    await formularioCargado()
    expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeChecked()
    // Estoy cambiando el pedido mínimo (sin guardar).
    const minimo = screen.getByLabelText('settings.minOrder')
    fireEvent.change(minimo, { target: { value: '80' } })
    // Otra gerente APAGA la tienda: la relectura del estado trae los ajustes guardados después.
    getSettings.mockResolvedValue(
      leida({
        enabled: false,
        storeReadAt: '2026-11-20T18:00:10.000Z',
        storeVersion: 4,
        store: { status: 'DISABLED', reason: 'NOT_ENABLED', pausedUntil: null, manualPause: false },
      }),
    )
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'settings.enable' })).not.toBeChecked())
    expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
  })

  it('🔴 D662 v5 (Codex p2v5-r2 #10): lo que edité y otra persona guardó IGUAL deja de ser edición: su siguiente guardado sí me llega y «Guardar» no lo revierte', async () => {
    const leida = (over: Record<string, unknown>) =>
      base({ enabled: true, storeReadAt: '2026-11-20T18:00:00.000Z', storeNextDeadlineAt: null, enviadoEn: Date.now(), ...over })
    getSettings.mockResolvedValue(leida({ minOrderAmount: 50, storeVersion: 1 }))
    renderTab()
    await formularioCargado()
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    expect(await screen.findByText('settings.unsaved')).toBeInTheDocument()
    // Otra gerente guarda $80.
    getSettings.mockResolvedValue(leida({ minOrderAmount: 80, storeVersion: 2 }))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByText('settings.unsaved')).toBeNull())
    // Y luego guarda $90: ya no es mi edición, me llega.
    getSettings.mockResolvedValue(leida({ minOrderAmount: 90, storeVersion: 3 }))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByLabelText('settings.minOrder')).toHaveValue(90))
    expect(screen.queryByText('settings.unsaved')).toBeNull()
  })

  it('🔴 D662 v5 (Codex p2v5-r3 #3): el HORARIO que edité y otra persona guardó igual deja de ser edición: su cambio posterior me llega y guardar el mínimo no lo revierte', async () => {
    const semana = (open: string) => ({ monday: { enabled: true, ranges: [{ open, close: '21:00' }] } })
    const leida = (over: Record<string, unknown>) =>
      base({ enabled: true, storeReadAt: '2026-11-20T18:00:00.000Z', storeNextDeadlineAt: null, enviadoEn: Date.now(), ...over })
    getSettings.mockResolvedValue(leida({ hours: semana('09:00'), storeVersion: 1 }))
    renderTab()
    await formularioCargado()
    // Yo cambio la apertura a las 10:00 (sin guardar).
    fireEvent.click(screen.getByRole('button', { name: 'abrir-a-las-10' }))
    expect(await screen.findByText('settings.unsaved')).toBeInTheDocument()
    // Otra gerente guarda las 10:00…
    getSettings.mockResolvedValue(leida({ hours: semana('10:00'), storeVersion: 2 }))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByText('settings.unsaved')).toBeNull())
    // …y luego las 11:00: ya no es mi edición, me llega.
    getSettings.mockResolvedValue(leida({ hours: semana('11:00'), storeVersion: 3 }))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByTestId('hours-editor')).toHaveAttribute('data-open', '11:00'))
    expect(screen.queryByText('settings.unsaved')).toBeNull()
    // Guardo el pedido mínimo: sólo va el mínimo, el horario de 11:00 no vuelve a las 10:00.
    updateSettings.mockResolvedValue(putToday({ enabled: true, hours: semana('11:00'), minOrderAmount: 80 }))
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 })
  })

  it('🔴 D662 v5 (Codex p2v5-r4 #1): el horario que activé y otra persona guardó igual, con las claves en OTRO orden (Postgres), deja de ser edición', async () => {
    // Lo que manda el panel al activar el horario: lunes a domingo, `{ enabled, ranges: [{ open, close }] }`.
    const semana = (lunes: string) =>
      Object.fromEntries(
        ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [
          d,
          { enabled: true, ranges: [{ open: d === 'monday' ? lunes : '09:00', close: '22:00' }] },
        ]),
      )
    // Lo mismo como lo devuelve Postgres (jsonb ordena las claves: primero las cortas): otro texto JSON, el mismo horario.
    const comoPostgres = (h: Record<string, { enabled: boolean; ranges: { open: string; close: string }[] }>) =>
      Object.fromEntries(
        ['friday', 'monday', 'sunday', 'tuesday', 'saturday', 'thursday', 'wednesday'].map(d => [
          d,
          { ranges: h[d].ranges.map(r => ({ open: r.open, close: r.close })), enabled: h[d].enabled },
        ]),
      )
    const leida = (over: Record<string, unknown>) =>
      base({ enabled: true, storeReadAt: '2026-11-20T18:00:00.000Z', storeNextDeadlineAt: null, enviadoEn: Date.now(), ...over })
    getSettings.mockResolvedValue(leida({ hours: null, storeVersion: 1 }))
    renderTab()
    await formularioCargado()
    // Yo activo el horario (sin guardar).
    await userEvent.click(screen.getByRole('switch', { name: 'settings.hours.use' }))
    expect(await screen.findByText('settings.unsaved')).toBeInTheDocument()
    // Otra gerente activa el MISMO horario y lo guarda: vuelve con las claves en otro orden.
    getSettings.mockResolvedValue(leida({ hours: comoPostgres(semana('09:00')), storeVersion: 2 }))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByText('settings.unsaved')).toBeNull())
    // Luego cambia la apertura del lunes a las 11:00: me llega.
    getSettings.mockResolvedValue(leida({ hours: comoPostgres(semana('11:00')), storeVersion: 3 }))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByTestId('hours-editor')).toHaveAttribute('data-open', '11:00'))
    // Guardo el pedido mínimo: sólo va el mínimo; el lunes no vuelve a las 09:00.
    updateSettings.mockResolvedValue(putToday({ enabled: true, hours: comoPostgres(semana('11:00')), minOrderAmount: 80 }))
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 })
  })

  it('🔴 D662 v5 (Codex p2v5-r4 #5): reanudar y pausar cruzados: la lectura con la versión MAYOR gana aunque haya entrado antes ⇒ «Pausada»', async () => {
    const abierta = { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false }
    const pausada = { status: 'PAUSED', reason: 'MANUAL_PAUSE', pausedUntil: '2026-11-20T18:15:00.000Z', manualPause: false }
    getSettings.mockResolvedValue(
      base({ enabled: true, store: abierta, storeReadAt: '2026-11-20T18:00:00.000Z', storeVersion: 11, enviadoEn: Date.now() }),
    )
    renderTab()
    await formularioCargado()
    // Leyó «Abierta» entre los dos guardados (el «Reanudar» ya confirmado, versión 12)…
    getSettings.mockResolvedValue(
      base({ enabled: true, store: abierta, storeReadAt: '2026-11-20T18:00:10.000Z', storeVersion: 12, enviadoEn: Date.now() }),
    )
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    // …y después la pausa, que confirmó al último (versión 100), en una lectura que ENTRÓ antes.
    getSettings.mockResolvedValue(
      base({ enabled: true, store: pausada, storeReadAt: '2026-11-20T18:00:09.000Z', storeVersion: 100, enviadoEn: Date.now() }),
    )
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText(/^settings\.status\.pausedUntil/)).toBeInTheDocument()
  })

  it('D662 v5 (Codex p2v5-r2 #9): si el negocio nunca había guardado y otra persona lo configura y enciende, el interruptor también lo dice', async () => {
    getSettings.mockResolvedValue(base({ storeReadAt: '2026-11-20T18:00:00.000Z', storeVersion: null, enviadoEn: Date.now() }))
    renderTab()
    await formularioCargado()
    expect(screen.getByRole('switch', { name: 'settings.enable' })).not.toBeChecked()
    getSettings.mockResolvedValue(
      base({
        enabled: true,
        storeReadAt: '2026-11-20T18:00:10.000Z',
        storeVersion: 4,
        enviadoEn: Date.now(),
        store: { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false },
      }),
    )
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeChecked())
  })

  it('D662: sin la pausa sola Configuración no muestra «Reanudar» (la pausa corta se quita en la bandeja)', async () => {
    getSettings.mockResolvedValue(
      base({
        enabled: true,
        store: { status: 'PAUSED', reason: 'MANUAL_PAUSE', pausedUntil: '2026-11-20T18:15:00.000Z', manualPause: false },
      }),
    )
    renderTab()
    await formularioCargado()
    expect(screen.queryByRole('button', { name: 'inbox.pause.resume' })).toBeNull()
  })

  it('D662: sin el permiso de pausar no sale «Reanudar»', async () => {
    access.denied = ['online-orders:pause']
    try {
      getSettings.mockResolvedValue(
        base({
          enabled: true,
          store: {
            status: 'PAUSED',
            reason: 'MANUAL_PAUSE',
            pausedUntil: null,
            manualPause: false,
            autoPausedAt: '2026-11-20T18:00:00.000Z',
          },
        }),
      )
      renderTab()
      await formularioCargado()
      expect(screen.queryByRole('button', { name: 'inbox.pause.resume' })).toBeNull()
    } finally {
      access.denied = []
    }
  })

  it('guardar manda sólo lo cambiado', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockResolvedValue(base({ minOrderAmount: 80 }))
    renderTab()
    await formularioCargado()
    const input = await screen.findByLabelText('settings.minOrder')
    fireEvent.change(input, { target: { value: '80' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
  })

  it('🔴 guardar con la respuesta REAL del PUT (sin store ni requirements) no tira la pestaña y vuelve a pedir el GET', async () => {
    getSettings.mockResolvedValueOnce(base()).mockResolvedValue(base({ minOrderAmount: 80 }))
    updateSettings.mockResolvedValue(putToday({ minOrderAmount: 80 }))
    renderTab()
    await formularioCargado()
    fireEvent.change(await screen.findByLabelText('settings.minOrder'), { target: { value: '80' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' })
    // La pestaña sigue en pie: estado de la tienda, formulario con lo guardado y Guardar otra vez apagado.
    expect(await screen.findByText('settings.status.DISABLED|DISABLED')).toBeInTheDocument()
    expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
    await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeDisabled())
  })

  it('guardar con la respuesta COMPLETA del PUT (con store y requirements) también deja la pestaña en pie', async () => {
    const open = { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false }
    getSettings.mockResolvedValueOnce(base()).mockResolvedValue(base({ enabled: true, store: open }))
    updateSettings.mockResolvedValue(base({ enabled: true, store: open }))
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('switch', { name: 'settings.enable' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    expect(await screen.findByText('settings.status.OPEN|OPEN')).toBeInTheDocument()
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
  })

  it('si el servidor llega a contestar sin store, la pestaña no truena', async () => {
    getSettings.mockResolvedValue(putToday())
    renderTab()
    await formularioCargado()
    expect(screen.getByLabelText('settings.minOrder')).toHaveValue(50)
    expect(screen.getByText('settings.status.label', { exact: false })).toBeInTheDocument()
    // Sin `requirements` no se sabe qué falta: no se inventa un «Todo listo» con tres ✅.
    expect(screen.queryByText('settings.requirements.allSet')).toBeNull()
    expect(screen.queryByText('settings.requirements.title')).toBeNull()
  })

  it('pedido mínimo vacío no manda 0', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockResolvedValue(base({ defaultPrepMinutes: 20, manualPause: true }))
    renderTab()
    await formularioCargado()
    const input = await screen.findByLabelText('settings.minOrder')
    fireEvent.change(input, { target: { value: '' } })
    expect(input).toHaveValue(null)
    await userEvent.click(screen.getByRole('switch', { name: 'settings.manualPause' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalled())
    expect(updateSettings.mock.calls[0][1]).toEqual({ manualPause: true })
  })

  it('pedido mínimo fuera de rango muestra el error y no llama updateSettings', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    fireEvent.change(await screen.findByLabelText('settings.minOrder'), { target: { value: '200000' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    expect(await screen.findByText('settings.minOrderErrors.range')).toBeInTheDocument()
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('pedido mínimo con 3 decimales muestra error de decimales', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    fireEvent.change(await screen.findByLabelText('settings.minOrder'), { target: { value: '80.555' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    expect(await screen.findByText('settings.minOrderErrors.decimals')).toBeInTheDocument()
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('vaciar el mínimo sin otro cambio deja Guardar deshabilitado', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    fireEvent.change(await screen.findByLabelText('settings.minOrder'), { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'settings.save' })).toBeDisabled()
  })

  // ── Lista de pasos para encender la tienda (aviso de privacidad sin salir de Pedidos en línea, 20-oct) ──
  it('lista de pasos con lo que falta: domicilio ✅, teléfono ⬜ con su liga, aviso ✅; «Encender» deshabilitado', async () => {
    getSettings.mockResolvedValue(base({ requirements: { address: true, phone: false, privacyNotice: true } }))
    renderTab()
    await formularioCargado()
    expect(await screen.findByRole('switch', { name: 'settings.enable' })).toBeDisabled()
    expect(screen.getByText('settings.enableBlocked')).toBeInTheDocument()
    expect(screen.getByText('settings.requirements.title')).toBeInTheDocument()
    expect(within(paso('address')).getByText('settings.requirements.done')).toBeInTheDocument()
    expect(within(paso('address')).queryByRole('link')).toBeNull()
    expect(within(paso('phone')).getByText('settings.requirements.pending')).toBeInTheDocument()
    expect(within(paso('phone')).getByRole('link', { name: 'settings.requirements.phone.link' })).toBeInTheDocument()
    expect(within(paso('privacyNotice')).getByText('settings.requirements.done')).toBeInTheDocument()
    expect(within(paso('privacyNotice')).queryByRole('button')).toBeNull()
  })

  it('cada dato faltante liga a la pestaña donde se captura: domicilio → Información básica, teléfono → Contacto e Imágenes', async () => {
    getSettings.mockResolvedValue(base({ requirements: { address: false, phone: false, privacyNotice: true } }))
    renderTab()
    await formularioCargado()
    await screen.findByRole('switch', { name: 'settings.enable' })
    expect(within(paso('address')).getByRole('link', { name: 'settings.requirements.address.link' })).toHaveAttribute(
      'href',
      '/venues/taqueria/settings/local/basic-info',
    )
    expect(within(paso('phone')).getByRole('link', { name: 'settings.requirements.phone.link' })).toHaveAttribute(
      'href',
      '/venues/taqueria/settings/local/contact-images',
    )
  })

  it('con todo listo y la tienda apagada la lista sigue: cuatro ✅ (con la forma de cobro) y «Todo listo», y «Encender» se puede usar', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    expect(await screen.findByRole('switch', { name: 'settings.enable' })).toBeEnabled()
    expect(screen.getByText('settings.requirements.allSet')).toBeInTheDocument()
    expect(screen.queryByText('settings.requirements.title')).toBeNull()
    expect(screen.queryByText(/settings\.requirements\.payment\.hint/)).toBeNull()
    for (const r of ['address', 'phone', 'privacyNotice', 'payment']) {
      expect(within(paso(r)).getByText('settings.requirements.done')).toBeInTheDocument()
      expect(within(paso(r)).queryByRole('link')).toBeNull()
      expect(within(paso(r)).queryByRole('button')).toBeNull()
      // `text-success` no se genera (el @theme no registra --color-success): el verde va por la variable `--success`.
      expect(paso(r).querySelector('svg')).toHaveClass('text-(--success)')
    }
    expect(screen.getByText('settings.enableHelp')).toBeInTheDocument()
    // Un aviso cortés (status), no una alarma (alert) en cada visita; y la lista se anuncia como lista aunque no lleve viñetas.
    expect(within(screen.getByRole('status')).getByRole('list')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('settings.requirements.allSet')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  // ── El botón de «Todo listo»: el interruptor apagado casi no se veía en tema oscuro ──
  const botonEncender = () => within(screen.getByRole('status')).queryByRole('button', { name: 'settings.enable' })

  it('con todo listo, «Encender la tienda» prende y guarda por el mismo camino: un PUT, su aviso, y el foco pasa al interruptor', async () => {
    getSettings.mockResolvedValueOnce(base())
    getSettings.mockResolvedValue(base({ enabled: true }))
    updateSettings.mockResolvedValue(putToday({ enabled: true }))
    renderTab()
    await formularioCargado()
    await userEvent.click(botonEncender()!)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { enabled: true }))
    expect(updateSettings).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
    await waitFor(() => expect(screen.queryByText('settings.requirements.allSet')).toBeNull())
    const interruptor = screen.getByRole('switch', { name: 'settings.enable' })
    expect(interruptor).toBeChecked()
    expect(interruptor).toHaveFocus()
  })

  it('no se pierde lo que estaba sin guardar: el botón guarda también el cambio pendiente', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockResolvedValue(putToday({ enabled: true, minOrderAmount: 80 }))
    renderTab()
    await formularioCargado()
    const minimo = screen.getByLabelText('settings.minOrder')
    await userEvent.clear(minimo)
    await userEvent.type(minimo, '80')
    await userEvent.click(botonEncender()!)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { enabled: true, minOrderAmount: 80 }))
  })

  it('sin todo listo no hay botón; apagar «Pagar al recoger» sin guardar lo quita', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    expect(botonEncender()).not.toBeNull()
    await userEvent.click(screen.getByRole('switch', { name: 'settings.payAtPickup' }))
    expect(botonEncender()).toBeNull()
  })

  it('con la tienda encendida no hay lista ni botón', async () => {
    getSettings.mockResolvedValue(base({ enabled: true }))
    renderTab()
    await formularioCargado()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: 'settings.enable' })).toBeNull()
  })

  it('mientras guarda se deshabilita, igual que «Guardar», y no manda dos veces', async () => {
    getSettings.mockResolvedValue(base())
    let terminar: (v: unknown) => void = () => {}
    updateSettings.mockReturnValue(new Promise(r => (terminar = r)))
    renderTab()
    await formularioCargado()
    const boton = botonEncender()!
    await userEvent.click(boton)
    await waitFor(() => expect(boton).toBeDisabled())
    expect(screen.getByRole('button', { name: 'settings.save' })).toBeDisabled()
    await userEvent.click(boton)
    expect(updateSettings).toHaveBeenCalledTimes(1)
    terminar(putToday({ enabled: true }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
  })

  it('con un horario inválido se deshabilita, igual que «Guardar»: nada se manda', async () => {
    getSettings.mockResolvedValue(base({ hours: { monday: { enabled: true, ranges: [{ open: '09:00', close: '09:00' }] } } }))
    renderTab()
    await formularioCargado()
    expect(screen.getByRole('button', { name: 'settings.save' })).toBeDisabled()
    expect(botonEncender()).toBeDisabled()
  })

  it('STORE_REQUIREMENTS_MISSING al usar el botón: pinta lo que falta, como con el interruptor', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockRejectedValue({
      response: { data: { code: 'STORE_REQUIREMENTS_MISSING', details: { missing: ['privacyNotice'] } } },
    })
    renderTab()
    await formularioCargado()
    await userEvent.click(botonEncender()!)
    expect(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' })).toBeInTheDocument()
    expect(within(paso('privacyNotice')).getByText('settings.requirements.pending')).toBeInTheDocument()
    expect(botonEncender()).toBeNull()
  })

  it('un error del servidor al usar el botón sale en el mismo aviso que al guardar', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockRejectedValue({ response: { data: { error: 'Tu plan no incluye la tienda' } } })
    renderTab()
    await formularioCargado()
    await userEvent.click(botonEncender()!)
    expect(await screen.findByText('Tu plan no incluye la tienda')).toBeInTheDocument()
  })

  it('un error del servidor no borra lo que estaba sin guardar: reintentar manda todo otra vez', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockRejectedValueOnce({ response: { data: { error: 'No se pudo guardar' } } })
    updateSettings.mockResolvedValueOnce(putToday({ enabled: true, minOrderAmount: 80 }))
    renderTab()
    await formularioCargado()
    const minimo = screen.getByLabelText('settings.minOrder')
    await userEvent.clear(minimo)
    await userEvent.type(minimo, '80')
    await userEvent.click(botonEncender()!)
    expect(await screen.findByText('No se pudo guardar')).toBeInTheDocument()
    expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
    await userEvent.click(botonEncender()!)
    await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith('venue-1', { enabled: true, minOrderAmount: 80 }))
  })

  it('en tema oscuro, los interruptores apagados de esta pantalla (también los del horario) se distinguen de la tarjeta', async () => {
    getSettings.mockResolvedValue(base())
    const { container } = renderTab()
    await formularioCargado()
    expect(container.querySelector('form')).toHaveClass('dark:[&_[role=switch][data-state=unchecked]]:bg-muted-foreground/60')
  })

  // ── La forma de cobro (Codex r1): el servidor rechaza una tienda encendida sin medio de pago (`NO_PAYMENT_MODE`) ──
  it('con los tres datos listos, apagar «Pagar al recoger» sin guardar quita el «Todo listo»: falta una forma de cobro y no deja encender', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('switch', { name: 'settings.payAtPickup' }))
    expect(screen.getByText('settings.requirements.title')).toBeInTheDocument()
    expect(screen.queryByText('settings.requirements.allSet')).toBeNull()
    expect(within(paso('payment')).getByText('settings.requirements.pending')).toBeInTheDocument()
    expect(within(paso('payment')).getByText('settings.requirements.payment.hint|settings.payAtPickup')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeDisabled()
    expect(screen.getByText('settings.enableBlocked')).toBeInTheDocument()
  })

  it('con «Pagar al recoger» guardado apagado, el cobro está ⬜; al prenderlo dice «Todo listo» y encender + guardar manda los dos', async () => {
    getSettings.mockResolvedValue(base({ acceptsPayAtPickup: false }))
    updateSettings.mockResolvedValue(base({ enabled: true, acceptsPayAtPickup: true }))
    renderTab()
    await formularioCargado()
    expect(await screen.findByRole('switch', { name: 'settings.enable' })).toBeDisabled()
    expect(within(paso('payment')).getByText('settings.requirements.pending')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: 'settings.payAtPickup' }))
    expect(screen.getByText('settings.requirements.allSet')).toBeInTheDocument()
    expect(within(paso('payment')).getByText('settings.requirements.done')).toBeInTheDocument()
    const encender = screen.getByRole('switch', { name: 'settings.enable' })
    expect(encender).toBeEnabled()
    await userEvent.click(encender)
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { acceptsPayAtPickup: true, enabled: true }))
  })

  it('con la tienda guardada encendida, apagar «Pagar al recoger» sin guardar no bloquea «Encender» ni muestra la lista', async () => {
    const open = { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false }
    getSettings.mockResolvedValue(base({ enabled: true, store: open }))
    renderTab()
    await formularioCargado()
    await userEvent.click(screen.getByRole('switch', { name: 'settings.payAtPickup' }))
    expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeEnabled()
    expect(screen.queryByText('settings.requirements.title')).toBeNull()
    expect(screen.queryByText('settings.requirements.allSet')).toBeNull()
  })

  it('sin acceso a la configuración del negocio (sólo ADMIN o más), domicilio y teléfono piden a quien administra, sin liga sin salida', async () => {
    access.role = 'MANAGER'
    getSettings.mockResolvedValue(base({ requirements: { address: false, phone: false, privacyNotice: true } }))
    renderTab()
    await formularioCargado()
    expect(await screen.findByText('settings.requirements.address.askAdmin')).toBeInTheDocument()
    expect(screen.getByText('settings.requirements.phone.askAdmin')).toBeInTheDocument()
    expect(within(paso('address')).queryByRole('link')).toBeNull()
    expect(within(paso('phone')).queryByRole('link')).toBeNull()
  })

  it('con la tienda guardada encendida, apagarla sin guardar no bloquea el interruptor ni apunta a una lista escondida', async () => {
    const open = { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false }
    getSettings.mockResolvedValue(base({ enabled: true, store: open, requirements: { address: true, phone: false, privacyNotice: true } }))
    renderTab()
    await formularioCargado()
    const interruptor = screen.getByRole('switch', { name: 'settings.enable' })
    await userEvent.click(interruptor)
    expect(interruptor).not.toBeChecked()
    expect(interruptor).toBeEnabled()
    expect(screen.queryByText('settings.enableBlocked')).toBeNull()
    expect(screen.getByText('settings.enableHelp')).toBeInTheDocument()
  })

  it('con la tienda ya encendida no hay lista de pasos aunque falte algo (los requisitos sólo cuentan para encenderla)', async () => {
    const open = { status: 'OPEN', reason: null, pausedUntil: null, manualPause: false }
    getSettings.mockResolvedValue(base({ enabled: true, store: open, requirements: { address: true, phone: false, privacyNotice: true } }))
    renderTab()
    await formularioCargado()
    expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeChecked()
    expect(screen.queryByText('settings.requirements.title')).toBeNull()
    expect(screen.queryByText('settings.requirements.allSet')).toBeNull()
  })

  it('aviso faltante: ya no manda a Clientes; «Escribir y publicar aviso» abre el editor AHÍ MISMO con el negocio', async () => {
    getSettings.mockResolvedValue(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
    renderTab()
    await formularioCargado()
    const boton = await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' })
    expect(within(paso('privacyNotice')).getByText('settings.requirements.pending')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /privacyNotice/ })).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'editor-del-aviso' })).toBeNull()
    // Con un cambio pendiente en el formulario: si el botón lo mandara (botón «submit» dentro del <form>), se vería aquí.
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    await userEvent.click(boton)
    expect(screen.getByRole('dialog', { name: 'editor-del-aviso' })).toHaveAttribute('data-venue-id', 'venue-1')
    await new Promise(r => setTimeout(r, 30))
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('al cerrar el editor se vuelven a pedir los ajustes: el aviso pasa a ✅ y lo demás que falte sigue ⬜', async () => {
    getSettings
      .mockResolvedValueOnce(base({ requirements: { address: true, phone: false, privacyNotice: false } }))
      .mockResolvedValue(base({ requirements: { address: true, phone: false, privacyNotice: true } }))
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    expect(getSettings).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog', { name: 'editor-del-aviso' })).toBeNull()
    await waitFor(() => expect(within(paso('privacyNotice')).getByText('settings.requirements.done')).toBeInTheDocument())
    expect(within(paso('phone')).getByText('settings.requirements.pending')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeDisabled()
  })

  it('si el aviso era lo único que faltaba, al cerrar el editor pasa a ✅, dice «Todo listo» y «Encender» se habilita solo', async () => {
    getSettings
      .mockResolvedValueOnce(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
      .mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    expect(await screen.findByRole('switch', { name: 'settings.enable' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeEnabled())
    expect(screen.getByText('settings.requirements.allSet')).toBeInTheDocument()
    expect(within(paso('privacyNotice')).getByText('settings.requirements.done')).toBeInTheDocument()
    expect(getSettings).toHaveBeenCalledTimes(2)
  })

  it('al publicar aquí el botón desaparece: el foco pasa a la lista de pasos (que ahora dice «Todo listo»), no a <body>', async () => {
    getSettings
      .mockResolvedValueOnce(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
      .mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    await waitFor(() => expect(document.activeElement).toHaveTextContent('settings.requirements.allSet'))
    expect(document.activeElement).toHaveAttribute('tabindex', '-1')
    expect(document.activeElement).toContainElement(screen.getByRole('status'))
  })

  it('si se cierra el editor sin publicar, el foco vuelve al botón «Escribir y publicar aviso» (el editor no lo devuelve solo)', async () => {
    // El doble del editor no devuelve el foco, igual que el real (Radix sin `Dialog.Trigger`): lo pone el componente.
    getSettings.mockResolvedValue(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'settings.requirements.privacyNotice.action' })),
    )
  })

  it('N-4: si el foco está en el botón que abrió el editor y la recarga dice publicado, pasa a la lista (el botón se va)', async () => {
    let soltar: (v: unknown) => void = () => {}
    getSettings
      .mockResolvedValueOnce(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
      .mockImplementationOnce(() => new Promise(r => (soltar = r)))
    renderTab()
    await formularioCargado()
    const abrir = await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' })
    await userEvent.click(abrir)
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    abrir.focus()
    soltar(base())
    await waitFor(() => expect(document.activeElement).toHaveAttribute('tabindex', '-1'))
    expect(document.activeElement).toContainElement(screen.getByRole('status'))
  })

  it('N-6: con el editor aún montado (su animación de salida) y el foco en su botón cuando llega la recarga, el foco pasa a la lista', async () => {
    getSettings
      .mockResolvedValueOnce(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
      .mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    editor.sigueMontado = true
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    await waitFor(() => expect(document.activeElement).toHaveAttribute('tabindex', '-1'))
    expect(document.activeElement).toContainElement(screen.getByRole('status'))
  })

  it('si el foco ya se movió a otro lado cuando llega la recarga, no se lo roba', async () => {
    let soltar: (v: unknown) => void = () => {}
    getSettings
      .mockResolvedValueOnce(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
      .mockImplementationOnce(() => new Promise(r => (soltar = r)))
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    const minimo = screen.getByLabelText('settings.minOrder')
    minimo.focus()
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    // La recarga llega dentro de `act`: la pestaña vuelve a pintar con cada lectura (Ruling 63 lee la hora de la última buena).
    await act(async () => {
      soltar(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
      await new Promise(r => setTimeout(r, 30))
    })
    expect(document.activeElement).toBe(minimo)
  })

  it('sin marketing:manage no hay botón: dice que lo publique quien administra el negocio', async () => {
    access.denied = ['marketing:manage']
    getSettings.mockResolvedValue(base({ requirements: { address: true, phone: true, privacyNotice: false } }))
    renderTab()
    await formularioCargado()
    expect(await screen.findByText('settings.requirements.privacyNotice.askAdmin')).toBeInTheDocument()
    expect(within(paso('privacyNotice')).getByText('settings.requirements.pending')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'settings.requirements.privacyNotice.action' })).toBeNull()
  })

  it('STORE_REQUIREMENTS_MISSING pinta la lista que manda el servidor', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockRejectedValue({
      response: { data: { code: 'STORE_REQUIREMENTS_MISSING', details: { missing: ['privacyNotice'] } } },
    })
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('switch', { name: 'settings.enable' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    expect(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' })).toBeInTheDocument()
    expect(within(paso('privacyNotice')).getByText('settings.requirements.pending')).toBeInTheDocument()
  })

  it('🔴 tras un STORE_REQUIREMENTS_MISSING, publicar el aviso y cerrar el editor lo quita de lo que falta (manda el GET nuevo)', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockRejectedValue({
      response: { data: { code: 'STORE_REQUIREMENTS_MISSING', details: { missing: ['privacyNotice'] } } },
    })
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('switch', { name: 'settings.enable' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await userEvent.click(await screen.findByRole('button', { name: 'settings.requirements.privacyNotice.action' }))
    await userEvent.click(screen.getByRole('button', { name: 'cerrar-editor' }))
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('settings.requirements.allSet')).toBeInTheDocument()
    expect(within(paso('privacyNotice')).getByText('settings.requirements.done')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'settings.requirements.privacyNotice.action' })).toBeNull()
    // Lo que el usuario ya había movido en el formulario sigue ahí para volver a guardar.
    expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeChecked()
  })

  it('NO_PAYMENT_MODE muestra el mensaje del servidor', async () => {
    getSettings.mockResolvedValue(base())
    updateSettings.mockRejectedValue({ response: { data: { code: 'NO_PAYMENT_MODE', message: 'Activa un modo de pago' } } })
    renderTab()
    await formularioCargado()
    await userEvent.click(await screen.findByRole('switch', { name: 'settings.enable' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    expect(await screen.findByText('Activa un modo de pago')).toBeInTheDocument()
  })

  // ── Fase 2: la tarjeta en línea (el switch es real; cobrar depende del Stripe del negocio) ──
  const tarjeta = () => screen.getByRole('switch', { name: 'settings.cardOnline' })

  it('sin Stripe: el switch sale apagado y en gris, con el alta en Stripe y «Próximamente: Mercado Pago»', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    expect(tarjeta()).toBeDisabled()
    expect(tarjeta()).not.toBeChecked()
    expect(screen.getByText('settings.card.notConnected')).toBeInTheDocument()
    expect(screen.getByText('settings.card.mercadoPagoSoon')).toBeInTheDocument()
    expect(screen.queryByText('settings.card.off')).toBeNull()
  })

  it('con Stripe listo y la tarjeta apagada: el switch se puede usar, dice «Apagado…» y no promete Mercado Pago', async () => {
    getSettings.mockResolvedValue(base({ card: { enabled: true, merchantStatus: 'READY' } }))
    renderTab()
    await formularioCargado()
    expect(tarjeta()).toBeEnabled()
    expect(tarjeta()).not.toBeChecked()
    expect(screen.getByText('settings.card.off')).toBeInTheDocument()
    expect(screen.queryByText('settings.card.mercadoPagoSoon')).toBeNull()
  })

  it('tarjeta prendida con Stripe listo: «Tus clientes pueden pagar con tarjeta.» y sin liga', async () => {
    getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'READY' } }))
    renderTab()
    await formularioCargado()
    expect(tarjeta()).toBeChecked()
    expect(tarjeta()).toBeEnabled()
    expect(screen.getByText('settings.card.ready')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /settings\.card\./ })).toBeNull()
  })

  it('guardada prendida (de fábrica) pero sin Stripe: se ve apagada y en gris, con la liga «Conectar Stripe» a Integraciones', async () => {
    getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'NOT_CONNECTED' } }))
    renderTab()
    await formularioCargado()
    expect(tarjeta()).not.toBeChecked()
    expect(tarjeta()).toBeDisabled()
    expect(screen.getByText('settings.card.notConnected')).toBeInTheDocument()
    expect(screen.getByText('settings.card.mercadoPagoSoon')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'settings.card.connect' })).toHaveAttribute('href', '/venues/taqueria/settings/integrations')
  })

  it('tarjeta prendida con Stripe que no cobra: «todavía no puede cobrar» con la liga «Revisar Stripe»', async () => {
    getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'NOT_CHARGEABLE' } }))
    renderTab()
    await formularioCargado()
    expect(tarjeta()).not.toBeChecked()
    expect(tarjeta()).toBeDisabled()
    expect(screen.getByText('settings.card.notChargeable')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'settings.card.review' })).toHaveAttribute('href', '/venues/taqueria/settings/integrations')
  })

  it('sin acceso a Integraciones (sólo ADMIN o más) no hay liga sin salida', async () => {
    access.role = 'MANAGER'
    getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'NOT_CONNECTED' } }))
    renderTab()
    await formularioCargado()
    expect(screen.getByText('settings.card.notConnected')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'settings.card.connect' })).toBeNull()
  })

  it('con Stripe listo, prender la tarjeta y guardar manda acceptsCardOnline: true', async () => {
    getSettings.mockResolvedValue(base({ card: { enabled: true, merchantStatus: 'READY' } }))
    updateSettings.mockResolvedValue(putToday({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'READY' } }))
    renderTab()
    await formularioCargado()
    await userEvent.click(tarjeta())
    expect(screen.getByText('settings.card.ready')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { acceptsCardOnline: true }))
  })

  it('sin Stripe, guardar otro cambio no apaga la tarjeta guardada prendida: queda lista para cuando conecte Stripe', async () => {
    getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'NOT_CONNECTED' } }))
    updateSettings.mockResolvedValue(putToday({ acceptsCardOnline: true, acceptsPayAtPickup: false }))
    renderTab()
    await formularioCargado()
    await userEvent.click(screen.getByRole('switch', { name: 'settings.payAtPickup' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { acceptsPayAtPickup: false }))
  })

  it('con la tarjeta prendida y Stripe listo, quitar «Pagar al recoger» sigue dejando encender (la tarjeta es forma de cobro)', async () => {
    getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'READY' } }))
    updateSettings.mockResolvedValue(putToday({ enabled: true, acceptsPayAtPickup: false, acceptsCardOnline: true }))
    renderTab()
    await formularioCargado()
    await userEvent.click(screen.getByRole('switch', { name: 'settings.payAtPickup' }))
    expect(screen.getByText('settings.requirements.allSet')).toBeInTheDocument()
    expect(within(paso('payment')).getByText('settings.requirements.done')).toBeInTheDocument()
    const encender = screen.getByRole('switch', { name: 'settings.enable' })
    expect(encender).toBeEnabled()
    await userEvent.click(encender)
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { enabled: true, acceptsPayAtPickup: false }))
  })

  it.each(['NOT_CONNECTED', 'NOT_CHARGEABLE'])(
    'con la tarjeta prendida pero Stripe %s, quitar «Pagar al recoger» NO deja encender',
    async st => {
      getSettings.mockResolvedValue(base({ acceptsCardOnline: true, card: { enabled: true, merchantStatus: st } }))
      renderTab()
      await formularioCargado()
      await userEvent.click(screen.getByRole('switch', { name: 'settings.payAtPickup' }))
      expect(within(paso('payment')).getByText('settings.requirements.pending')).toBeInTheDocument()
      expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeDisabled()
      expect(screen.getByText('settings.enableBlocked')).toBeInTheDocument()
    },
  )

  it('«Usar horario» muestra el editor y un 09:00–09:00 bloquea guardar; apagar manda hours:null', async () => {
    const week = Object.fromEntries(
      ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [
        d,
        { enabled: true, ranges: [{ open: '09:00', close: '09:00' }] },
      ]),
    )
    getSettings.mockResolvedValue(base({ enabled: true, hours: week }))
    updateSettings.mockResolvedValue(base({ enabled: true, hours: null }))
    renderTab()
    await formularioCargado()
    expect(await screen.findByTestId('hours-editor')).toBeInTheDocument()
    expect(screen.getByText('settings.hours.errors.sameTime')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: 'settings.hours.use' }))
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { hours: null }))
  })

  it('🔴 un turno al que le falta una hora dice de qué día es (hz:7adb287b:D2)', async () => {
    getSettings.mockResolvedValue(base({ enabled: true, hours: { friday: { enabled: true, ranges: [{ open: '', close: '' }] } } }))
    renderTab()
    await formularioCargado()
    expect(await screen.findByRole('alert')).toHaveTextContent('availability.missingTime')
    expect(screen.queryByText('settings.hours.errors.incompleteRange')).toBeNull()
  })

  it('compartir: liga, snippet de script (sin iframe) y QR con el slug', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    const link = 'https://pedidos.avoqado.io/taqueria'
    expect(await screen.findByDisplayValue(link)).toBeInTheDocument()
    expect(screen.getByTestId('qr')).toHaveAttribute('data-value', `${link}?canal=qr`)
    const snippet = screen.getByTestId('widget-snippet').textContent ?? ''
    expect(snippet).toContain('<script src="https://cdn.avoqado.io/widget.js" defer></script>')
    expect(snippet).toContain('<avoqado-order venue="taqueria"></avoqado-order>')
    expect(snippet).not.toContain('<iframe')
    expect(screen.getByTitle('settings.share.previewTitle')).toHaveAttribute('src', link)
  })

  it('🔴 hz:15ec4b14:D23 · el QR se baja grande y con su margen blanco, para imprimirlo; en pantalla se ve del mismo tamaño', async () => {
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    const qr = screen.getByTestId('qr') as HTMLCanvasElement
    expect(qr).toHaveAttribute('data-margen', '4')
    expect(qr.width).toBeGreaterThanOrEqual(1024)
    expect(qr.style.width).toBe('184px')
    let bajado: string | undefined
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      bajado = this.download
    })
    qr.toDataURL = () => 'data:image/png;base64,AA'
    await userEvent.click(screen.getByRole('button', { name: 'settings.share.downloadQr' }))
    expect(bajado).toBe('pedidos-taqueria.png')
    click.mockRestore()
  })

  it('el QR codifica <url>?canal=qr; la liga copiada no lo lleva', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    const link = 'https://pedidos.avoqado.io/taqueria'
    expect(screen.getByTestId('qr')).toHaveAttribute('data-value', `${link}?canal=qr`)
    await userEvent.click(screen.getByRole('button', { name: 'settings.share.copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(link))
  })

  // ── Ronda final · D3 (+ ronda 1): la vista previa sólo en los orígenes que la tienda deja enmarcar ──
  // La lista debe coincidir con `frame-ancestors` de `avoqado-booking-widget/public/_headers`.
  const openedFrom = (origin: string) => {
    const url = new URL(origin)
    vi.stubGlobal('location', { ...window.location, origin: url.origin, hostname: url.hostname, href: `${url.origin}/` })
  }

  it.each([
    'https://dashboard.avoqado.io',
    'https://dashboardv2.avoqado.io',
    'https://demo.dashboard.avoqado.io',
    'https://staging.dashboard.avoqado.io',
    'http://localhost:5173',
    'http://127.0.0.1:3000',
  ])('la vista previa (iframe) se ve desde %s', async origin => {
    openedFrom(origin)
    getSettings.mockResolvedValue(base())
    renderTab()
    await formularioCargado()
    expect(await screen.findByTitle('settings.share.previewTitle')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'settings.share.openInTab' })).toBeNull()
  })

  it.each(['https://otro.example.com', 'https://dashboard.avoqado.io.evil.example', 'http://dashboard.avoqado.io'])(
    '🔴 desde %s (origen que la tienda no deja enmarcar) no hay iframe: hay una liga «Abrir la tienda en otra pestaña»',
    async origin => {
      openedFrom(origin)
      getSettings.mockResolvedValue(base())
      renderTab()
      await formularioCargado()
      const link = await screen.findByRole('link', { name: 'settings.share.openInTab' })
      expect(link).toHaveAttribute('href', 'https://pedidos.avoqado.io/taqueria')
      expect(link).toHaveAttribute('target', '_blank')
      expect(screen.queryByTitle('settings.share.previewTitle')).toBeNull()
    },
  )

  // ── Ronda 1 de la revisión · D1: un refetch fallido tras guardar no tumba la pestaña ──
  // hz:f12ba928:D1 (Codex r1 #3)
  it('🔴 la red se cae al guardar y sigue caída: «Guardar» no se queda trabado y lo escrito sigue ahí', async () => {
    getSettings.mockResolvedValueOnce(base()).mockRejectedValue(new Error('Network Error'))
    updateSettings.mockImplementation(async () => {
      onlineManager.setOnline(false)
      throw new Error('Network Error')
    })
    try {
      renderTab()
      await formularioCargado()
      fireEvent.change(await screen.findByLabelText('settings.minOrder'), { target: { value: '80' } })
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      expect(await screen.findByText('settings.saveUnconfirmed')).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled())
      expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('🔴 si la recarga tras guardar falla, la pestaña sigue en pie con los datos guardados', async () => {
    getSettings.mockResolvedValueOnce(base()).mockRejectedValue(new Error('Network Error'))
    updateSettings.mockResolvedValue(putToday({ minOrderAmount: 80 }))
    renderTab()
    await formularioCargado()
    fireEvent.change(await screen.findByLabelText('settings.minOrder'), { target: { value: '80' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' })
    await new Promise(r => setTimeout(r, 30))
    expect(screen.queryByText('settings.loadFailed')).toBeNull()
    expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
  })

  it('si NUNCA hubo datos y el GET falla, sí dice «No se pudo cargar»', async () => {
    getSettings.mockRejectedValue(new Error('Network Error'))
    renderTab()
    expect(await screen.findByText('settings.loadFailed')).toBeInTheDocument()
  })

  // ── Tienda híbrida · D1: «¿Quién confirma los pedidos?» ──
  describe('¿Quién confirma los pedidos?', () => {
    const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
    const week = Object.fromEntries(
      ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [
        d,
        { enabled: true, ranges: [{ open: '07:00', close: '21:00' }] },
      ]),
    )
    const nadie = (over: Record<string, unknown> = {}) => base({ requiresAcceptance: false, ...over })
    const radio = (k: 'team' | 'noOne') => screen.getByRole('radio', { name: `settings.confirm.${k}.label` })

    it('elegir «Nadie» manda sólo requiresAcceptance:false', async () => {
      getSettings.mockResolvedValue(base({ requiresAcceptance: true }))
      updateSettings.mockResolvedValue(nadie())
      renderTab()
      await formularioCargado()
      expect(radio('team')).toBeChecked()
      await userEvent.click(radio('noOne'))
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { requiresAcceptance: false }))
    })

    it('cada opción trae su ayuda y su caminito', async () => {
      getSettings.mockResolvedValue(base())
      renderTab()
      await formularioCargado()
      for (const k of ['team', 'noOne']) {
        expect(screen.getByText(`settings.confirm.${k}.help`)).toBeInTheDocument()
        expect(screen.getByText(`settings.confirm.${k}.path`)).toBeInTheDocument()
      }
      expect(screen.queryByText('settings.confirm.noOneNote')).toBeNull()
    })

    it('R66 (a): sin ajustes guardados y el giro sugiere «Nadie»: viene marcado, «Sugerido para tu giro» y «Cambios sin guardar» hasta Guardar', async () => {
      getSettings.mockResolvedValue(base({ requiresAcceptance: true, suggestedRequiresAcceptance: false, hasSavedSettings: false }))
      updateSettings.mockResolvedValue(nadie({ suggestedRequiresAcceptance: false, hasSavedSettings: true }))
      renderTab()
      await formularioCargado()
      await waitFor(() => expect(radio('noOne')).toBeChecked())
      expect(screen.getByText('settings.confirm.suggested')).toBeInTheDocument()
      expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { requiresAcceptance: false }))
    })

    it.each([[true], [undefined]])(
      'R66 (b): hasSavedSettings=%s con «Mi equipo» guardado: se queda en «Mi equipo», sin «Cambios sin guardar», y guardar otro campo no manda requiresAcceptance',
      async has => {
        getSettings.mockResolvedValue(base({ requiresAcceptance: true, suggestedRequiresAcceptance: false, hasSavedSettings: has }))
        updateSettings.mockResolvedValue(base({ minOrderAmount: 80 }))
        renderTab()
        await formularioCargado()
        expect(radio('team')).toBeChecked()
        expect(screen.queryByText('settings.unsaved')).toBeNull()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
        await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
      },
    )

    it('R66 (c): hasSavedSettings=true con «Nadie» guardado: «Nadie» marcado, sin marca de preselección', async () => {
      getSettings.mockResolvedValue(nadie({ hasSavedSettings: true, suggestedRequiresAcceptance: true }))
      renderTab()
      await formularioCargado()
      expect(radio('noOne')).toBeChecked()
      expect(screen.queryByText('settings.unsaved')).toBeNull()
      expect(screen.queryByText('settings.confirm.suggested')).toBeNull()
    })

    it('bajo «Nadie»: la nota de R51 y «Pagar en caja» prendido y en gris', async () => {
      getSettings.mockResolvedValue(
        nadie({ acceptsPayAtPickup: false, acceptsCardOnline: true, card: { enabled: true, merchantStatus: 'READY' } }),
      )
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.noOneNote')).toBeInTheDocument()
      const pay = screen.getByRole('switch', { name: 'settings.payAtPickup' })
      expect(pay).toBeChecked()
      expect(pay).toBeDisabled()
      expect(screen.getByText('settings.confirm.payNoOne')).toBeInTheDocument()
      // D661: con «Pagar en línea» prendida también se paga en línea; en caja se puede SIEMPRE, no es la única forma.
      expect(esOnline.settings.confirm.payNoOne).toBe('Si los pedidos entran solos, siempre se puede pagar en caja.')
      expect(enOnline.settings.confirm.payNoOne).toBe('When orders come in on their own, they can always pay at the register.')
    })

    // ── D661 · «Pagar en línea» en «No, entran solos»: su propio interruptor (`cardOnlineNadie`), apagado de fábrica ──
    const pagarEnLinea = () => screen.getByRole('switch', { name: 'settings.confirm.cardNoOneLabel' })
    const stripeListo = { card: { enabled: true, merchantStatus: 'READY' } }

    it('en «No, entran solos» se puede prender «Pagar en línea» si Stripe está listo; apagado de fábrica', async () => {
      // La tarjeta de «Mi equipo» prendida (acceptsCardOnline) NO se hereda: el interruptor de «Nadie» nace apagado (r1 #7).
      getSettings.mockResolvedValue(nadie({ acceptsCardOnline: true, cardOnlineNadie: false, ...stripeListo }))
      updateSettings.mockResolvedValue(
        putToday({ requiresAcceptance: false, acceptsCardOnline: true, cardOnlineNadie: true, ...stripeListo }),
      )
      renderTab()
      await formularioCargado()
      expect(screen.queryByRole('switch', { name: 'settings.cardOnline' })).toBeNull()
      const sw = pagarEnLinea()
      expect(sw).not.toBeChecked()
      expect(sw).toBeEnabled()
      // Regla 16 del repo: lo que un recorrido guiado señala lleva su `data-tour` estable.
      expect(sw).toHaveAttribute('data-tour', 'online-ordering-card-no-one')
      expect(screen.getByText('settings.confirm.cardNoOne')).toBeInTheDocument()
      await userEvent.click(sw)
      expect(pagarEnLinea()).toBeChecked()
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { cardOnlineNadie: true }))
    })

    it('«Pagar en línea» apagada y sin un Stripe que cobre: en gris (no se puede prender) y dice qué falta', async () => {
      getSettings.mockResolvedValue(nadie({ cardOnlineNadie: false, card: { enabled: false, merchantStatus: 'NOT_CONNECTED' } }))
      renderTab()
      await formularioCargado()
      const sw = pagarEnLinea()
      expect(sw).not.toBeChecked()
      expect(sw).toBeDisabled()
      expect(screen.getByText('settings.card.notConnected')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'settings.card.connect' })).toHaveAttribute('href', '/venues/taqueria/settings/integrations')
    })

    // Ruling 62: el interruptor dice lo GUARDADO. Si Stripe deja de cobrar, sigue prendido (si no, al volver Stripe la tarjeta se
    // ofrecería sola sin que nadie la viera prendida), explica por qué no se ofrece y se puede apagar; sólo prenderla espera a Stripe.
    it('guardada prendida y Stripe ya no cobra: se ve prendida, dice por qué y se puede apagar y guardar; luego respeta el apagado', async () => {
      getSettings
        .mockResolvedValueOnce(nadie({ cardOnlineNadie: true, card: { enabled: false, merchantStatus: 'NOT_CHARGEABLE' } }))
        .mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
      updateSettings.mockResolvedValue(putToday({ requiresAcceptance: false, cardOnlineNadie: false }))
      renderTab()
      await formularioCargado()
      const sw = pagarEnLinea()
      expect(sw).toBeChecked()
      expect(sw).toBeEnabled()
      expect(screen.getByText('settings.card.notChargeable')).toBeInTheDocument()
      await userEvent.click(sw)
      expect(pagarEnLinea()).not.toBeChecked()
      expect(pagarEnLinea()).toBeDisabled() // apagada y sin Stripe: volver a prenderla espera a Stripe
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { cardOnlineNadie: false }))
      // Stripe vuelve a cobrar: se queda apagada (lo guardado) y ya se puede prender.
      await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(pagarEnLinea()).toBeEnabled())
      expect(pagarEnLinea()).not.toBeChecked()
    })

    it('un SERVIDOR que no conoce «Pagar en línea» (sin cardOnlineNadie) no deja prenderlo', async () => {
      getSettings.mockResolvedValue(nadie({ ...stripeListo }))
      renderTab()
      await formularioCargado()
      expect(pagarEnLinea()).toBeDisabled()
    })

    it('NO_CARD_ALERT_DEVICE → «Actualiza la terminal o el POS para que avise los pedidos pagados»', async () => {
      expect(esOnline.settings.confirm.cardNoOneNoDevice).toBe('Actualiza la terminal o el POS para que avise los pedidos pagados')
      getSettings.mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
      updateSettings.mockRejectedValue({
        response: { status: 409, data: { code: 'NO_CARD_ALERT_DEVICE', message: 'texto crudo del servidor' } },
      })
      renderTab()
      await formularioCargado()
      await userEvent.click(pagarEnLinea())
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      // Junto al interruptor, y el interruptor se queda apagado: no queda nada de la tarjeta por guardar.
      const aviso = await screen.findByText('settings.confirm.cardNoOneNoDevice')
      expect(pagarEnLinea().closest('div.rounded-lg')).toContainElement(aviso)
      expect(pagarEnLinea()).not.toBeChecked()
      expect(screen.getByRole('button', { name: 'settings.save' })).toBeDisabled()
      expect(screen.queryByText('texto crudo del servidor')).toBeNull()
    })

    it('NO_CARD_ALERT_DEVICE con «Mi equipo» ya elegido (sin guardar): el aviso sale arriba, no se pierde', async () => {
      getSettings.mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
      updateSettings.mockRejectedValue({
        response: { status: 409, data: { code: 'NO_CARD_ALERT_DEVICE', message: 'texto crudo del servidor' } },
      })
      renderTab()
      await formularioCargado()
      await userEvent.click(pagarEnLinea())
      await userEvent.click(radio('team'))
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { requiresAcceptance: true, cardOnlineNadie: true }))
      expect(await screen.findByText('settings.confirm.cardNoOneNoDevice')).toBeInTheDocument()
    })

    // «Apagado se ve y se explica»: prendida, la tienda ofrece la tarjeta sólo con una caja avisando a tiempo (bloque `cardNadie`)
    // Y con la tienda abierta: `offeredNow` no mira la tienda, y con ella apagada, cerrada o en pausa nadie puede pedir (Ruling 47).
    const RAZON: Record<string, string | null> = {
      OPEN: null,
      CLOSED: 'OUTSIDE_HOURS',
      PAUSED: 'MANUAL_PAUSE',
      OFFLINE: 'NO_DEVICE',
      DISABLED: 'NOT_ENABLED',
    }
    const tienda = (status: string) => ({
      enabled: status !== 'DISABLED',
      store: { status, reason: RAZON[status], pausedUntil: null, manualPause: status === 'PAUSED' },
    })
    const conCaja = (offeredNow: boolean, lastAlertAt: string | null = ago(0)) => ({
      cardOnlineNadie: true,
      ...stripeListo,
      cardNadie: { enabled: true, lastAlertAt, fastAlertAt: offeredNow ? ago(0) : null, offeredNow },
    })

    it('prendida, ofrecida y la tienda abierta: dice que ahora sus clientes ven «Pagar ahora»', async () => {
      expect(esOnline.settings.confirm.cardNoOneOffered).toContain('«Pagar ahora»')
      getSettings.mockResolvedValue(nadie({ ...tienda('OPEN'), ...conCaja(true, ago(1)) }))
      renderTab()
      await formularioCargado()
      expect(pagarEnLinea()).toBeChecked()
      expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
      expect(screen.queryByText('settings.confirm.cardNoOneNotOffered')).toBeNull()
    })

    it.each([
      ['DISABLED', 'Ahora tus clientes no ven «Pagar ahora»: la tienda está apagada.'],
      ['CLOSED', 'Ahora tus clientes no ven «Pagar ahora»: la tienda está cerrada por horario.'],
      ['PAUSED', 'Ahora tus clientes no ven «Pagar ahora»: la tienda está en pausa.'],
    ])('prendida y con una caja avisando, pero la tienda %s: no dice «Pagar ahora», dice por qué y sin rojo', async (status, texto) => {
      expect(esOnline.settings.confirm.cardNoOneStore[status as keyof typeof esOnline.settings.confirm.cardNoOneStore]).toBe(texto)
      getSettings.mockResolvedValue(nadie({ ...tienda(status), ...conCaja(true) }))
      renderTab()
      await formularioCargado()
      const linea = screen.getByText(`settings.confirm.cardNoOneStore.${status}`)
      expect(linea).not.toHaveClass('text-destructive')
      expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
      expect(screen.queryByText('settings.confirm.cardNoOneNotOffered')).toBeNull()
    })

    it('la tienda cerrada manda sobre la caja: sin una caja que avise sólo dice que está cerrada (nada de «vuelve sola»)', async () => {
      getSettings.mockResolvedValue(nadie({ ...tienda('CLOSED'), ...conCaja(false, ago(45)) }))
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.cardNoOneStore.CLOSED')).toBeInTheDocument()
      expect(screen.queryByText('settings.confirm.cardNoOneNotOffered')).toBeNull()
      expect(screen.queryByText(/^settings\.confirm\.cardNoOneLastAlert/)).toBeNull()
    })

    it('sin aparato (OFFLINE): con una caja avisando no dice «Pagar ahora» sino que la tienda no recibe pedidos', async () => {
      expect(esOnline.settings.confirm.cardNoOneStore.other).toBe(
        'Ahora tus clientes no ven «Pagar ahora»: la tienda no está recibiendo pedidos.',
      )
      getSettings.mockResolvedValue(nadie({ ...tienda('OFFLINE'), ...conCaja(true) }))
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.cardNoOneStore.other')).toBeInTheDocument()
      expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
    })

    it.each(['OPEN', 'OFFLINE'])(
      'prendida y sin una caja que avise (tienda %s): no se ofrece ahora, qué la regresa y cuándo avisó una caja (hora del negocio), sin rojo',
      async status => {
        const last = ago(45)
        getSettings.mockResolvedValue(nadie({ ...tienda(status), ...conCaja(false, last) }))
        renderTab()
        await formularioCargado()
        const estado = screen.getByText('settings.confirm.cardNoOneNotOffered')
        expect(estado).not.toHaveClass('text-destructive')
        expect(screen.getByText(`settings.confirm.cardNoOneLastAlert|DT(${last})`)).toBeInTheDocument()
        expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
        // Qué la regresa: una caja actualizada abierta en la lista de pedidos (el mismo criterio que el SERVIDOR).
        expect(esOnline.settings.confirm.cardNoOneNotOffered).toMatch(/caja actualizada/)
      },
    )

    // El estado es una foto: la ventana del SERVIDOR es de 90 s. Ruling 63: en «Nadie» se vuelve a pedir cada 30 s, prendida o
    // apagada (otra persona puede prenderla), y el «ahora» se retira si la última lectura buena es vieja o la lectura está fallando.
    const esperar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

    it('prendida en «Nadie»: el estado se vuelve a pedir cada 30 s y se ve el nuevo; un cambio sin guardar no se pierde', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true) }))
          .mockResolvedValue(nadie({ ...tienda('OPEN'), ...conCaja(false, ago(2)) }))
        renderTab()
        await formularioCargado()
        expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '75' } })
        expect(getSettings).toHaveBeenCalledTimes(1)
        await esperar(30_500)
        // La del formulario (Ruling 63) y la del estado de la tienda (D662, cada 30 s en los dos modos).
        expect(getSettings).toHaveBeenCalledTimes(3)
        expect(await screen.findByText('settings.confirm.cardNoOneNotOffered')).toBeInTheDocument()
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(75)
      } finally {
        vi.useRealTimers()
      }
    })

    it('guardada en «Mi equipo»: el estado no se vuelve a pedir solo', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings.mockResolvedValue(
          base({ ...stripeListo, ...tienda('OPEN'), requiresAcceptance: true, cardOnlineNadie: true, cardNadie: { enabled: true } }),
        )
        renderTab()
        await formularioCargado()
        await esperar(61_000)
        // Sólo las 2 del estado de la tienda (D662, cada 30 s en los dos modos): la del formulario no se vuelve a pedir sola.
        expect(getSettings).toHaveBeenCalledTimes(3)
        // «Mi equipo» no se vuelve a leer sola: el estado de la tienda se sigue enseñando como hoy.
        expect(estadoTienda()).toHaveTextContent('settings.status.OPEN')
      } finally {
        vi.useRealTimers()
      }
    })

    it('apagada en «Nadie»: otra persona la prende y esta pestaña lo ve en la siguiente lectura', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(
            nadie({ ...stripeListo, ...tienda('OPEN'), cardOnlineNadie: false, cardNadie: { enabled: false, offeredNow: false } }),
          )
          .mockResolvedValue(nadie({ ...tienda('OPEN'), ...conCaja(true) }))
        renderTab()
        await formularioCargado()
        expect(pagarEnLinea()).not.toBeChecked()
        await esperar(30_500)
        expect(getSettings).toHaveBeenCalledTimes(3) // la del formulario y la del estado de la tienda (D662)
        await waitFor(() => expect(pagarEnLinea()).toBeChecked())
        expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })

    // Integración con D662: «¿se ofrece ahora?» sale de la MISMA lectura que el estado de la tienda (la que el SERVIDOR hizo más tarde),
    // nunca la tarjeta de una lectura y la tienda de otra.
    it('una sola foto: la línea de «Pagar en línea» y el estado de la tienda salen de la lectura más nueva', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        const leida = (en: string, offeredNow: boolean) =>
          nadie({ ...tienda('OPEN'), ...conCaja(offeredNow), storeReadAt: en, storeVersion: 5, enviadoEn: Date.now() })
        getSettings
          .mockResolvedValueOnce(leida('2026-11-22T18:00:00.000Z', true)) // la carga
          .mockResolvedValueOnce(leida('2026-11-22T18:00:30.000Z', true)) // el sondeo del formulario
          .mockResolvedValue(leida('2026-11-22T18:00:31.000Z', false)) // la del estado, más nueva: ya no se ofrece
        renderTab()
        await formularioCargado()
        expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
        await esperar(30_500)
        expect(await screen.findByText('settings.confirm.cardNoOneNotOffered')).toBeInTheDocument()
        expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('una lectura que dijo «Pagar ahora» y la siguiente falla: se retira el «ahora» (y el estado de la tienda) y dice cuándo se vio', async () => {
      expect(esOnline.settings.read.offline).toBe('Visto a las {{time}}; sin conexión')
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings.mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true) })).mockRejectedValue(new Error('Network Error'))
        renderTab()
        await formularioCargado()
        expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
        expect(estadoTienda()).toHaveTextContent('settings.status.OPEN')
        await esperar(30_500)
        expect(await screen.findByText(/^settings\.read\.offline\|T\(/, { selector: 'p' })).toBeInTheDocument()
        expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
        // Ronda 3: «Estado de la tienda» tampoco se dice con una lectura que falla.
        expect(estadoTienda()).toHaveTextContent(/settings\.read\.offline\|T\(/)
        expect(estadoTienda()).not.toHaveTextContent('settings.status.OPEN')
      } finally {
        vi.useRealTimers()
      }
    })

    it('una lectura todavía en camino pasados 60 s: dice «Actualizando…», nunca «sin conexión»', async () => {
      expect(esOnline.settings.read.refreshing).toBe('Actualizando…')
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings.mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true) })).mockImplementation(() => new Promise(() => {}))
        renderTab()
        await formularioCargado()
        await esperar(45_000)
        expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
        await esperar(20_000)
        expect(await screen.findByText('settings.read.refreshing', { selector: 'p' })).toBeInTheDocument()
        expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
        expect(screen.queryByText(/^settings\.read\.offline/)).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('una lectura de hace más de 60 s sin otra en camino (pestaña en segundo plano): dice «Visto a las…», sin «sin conexión»', async () => {
      expect(esOnline.settings.read.seen).toBe('Visto a las {{time}}')
      vi.useFakeTimers({ shouldAdvanceTime: true })
      focusManager.setFocused(false) // en segundo plano no corre el sondeo de 30 s
      try {
        getSettings.mockResolvedValue(nadie({ ...tienda('OPEN'), ...conCaja(true) }))
        renderTab()
        await formularioCargado()
        await esperar(65_000)
        expect(getSettings).toHaveBeenCalledTimes(1)
        expect(await screen.findByText(/^settings\.read\.seen\|T\(/, { selector: 'p' })).toBeInTheDocument()
        expect(screen.queryByText(/^settings\.read\.offline/)).toBeNull()
      } finally {
        focusManager.setFocused(undefined)
        vi.useRealTimers()
      }
    })

    // Ruling 65: la lectura de cada 30 s pone lo que cambió otra persona, pero no toca lo que se está editando aquí; si alguien cambió
    // ESE mismo campo, se avisa antes de guardar.
    it('editando el mínimo mientras otra persona cambia el tiempo de preparación: se queda lo tecleado y se pone el tiempo nuevo', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true), defaultPrepMinutes: 20 }))
          .mockResolvedValue(nadie({ ...tienda('OPEN'), ...conCaja(true), defaultPrepMinutes: 30 }))
        renderTab()
        await formularioCargado()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '75' } })
        await esperar(30_500)
        await waitFor(() => expect(screen.getByRole('combobox', { name: 'settings.prepTime' })).toHaveTextContent('settings.prepOption|30'))
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(75)
        expect(screen.queryByText('settings.conflict')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('el mismo campo cambiado aquí y por otra persona: se queda lo de aquí y avisa antes de guardar', async () => {
      expect(esOnline.settings.conflict).toBe('Otra persona cambió esto mientras editabas; si guardas, se queda lo tuyo.')
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true), minOrderAmount: 50 }))
          .mockResolvedValue(nadie({ ...tienda('OPEN'), ...conCaja(true), minOrderAmount: 60 }))
        renderTab()
        await formularioCargado()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '75' } })
        expect(screen.queryByText('settings.conflict')).toBeNull()
        await esperar(30_500)
        const aviso = await screen.findByText('settings.conflict')
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(75)
        expect(screen.getByLabelText('settings.minOrder').closest('div')).toContainElement(aviso)
      } finally {
        vi.useRealTimers()
      }
    })

    // Ruling 64: sin respuesta al guardar no se sabe si se guardó. Se relee antes de decir nada. Ronda 3: si no entró, lo tecleado se
    // queda (sin guardar) y se dice que no se guardó, sin «No hubo respuesta» (un 5xx sí respondió). Ruling 92: «No se guardó» sólo
    // cuando la petición ya no puede seguir en camino: un 5xx de NUESTRO servidor (con su JSON) ya terminó.
    const sinRed = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })

    it('un 5xx del SERVIDOR al guardar y no entró: no dice «Guardado»; lo tecleado se queda y dice que no se guardó', async () => {
      expect(esOnline.settings.saveNotSaved).toBe('No se guardó: tus cambios siguen aquí, vuelve a guardar.')
      expect(esOnline.settings.saveNotSaved).not.toMatch(/No hubo respuesta/)
      getSettings.mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
      updateSettings.mockRejectedValue({ response: { status: 500, data: { message: 'falló algo' } } })
      renderTab()
      await formularioCargado()
      await userEvent.click(pagarEnLinea())
      fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      expect(await screen.findByText('settings.saveNotSaved')).toBeInTheDocument()
      // hz:24d26862:D3: pegado a «Guardar», que se queda a la vista: quien guarda desde abajo lo lee.
      expect(screen.getByText('settings.saveNotSaved').closest('.sticky')).toContainElement(
        screen.getByRole('button', { name: 'settings.save' }),
      )
      expect(getSettings).toHaveBeenCalledTimes(2)
      expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
      expect(pagarEnLinea()).toBeChecked()
      expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
      expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
      expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'settings.saved' }))
    })

    // Ruling 92 (regresión del 64): sin respuesta, el guardado puede seguir en el SERVIDOR. Una lectura que todavía no lo trae no dice
    // que no se guardó: dice que no se pudo confirmar todavía, y se sigue revisando con el sondeo.
    it('🔴 sin respuesta y la primera lectura todavía no lo trae: «No se pudo confirmar todavía»; cuando el sondeo lo trae, «Guardado»', async () => {
      expect(esOnline.settings.saveUnconfirmed).toBe(
        'No se pudo confirmar todavía si se guardó; seguimos revisando. Tus cambios siguen aquí.',
      )
      expect(enOnline.settings.saveUnconfirmed).toBe(
        "We couldn't confirm yet whether it was saved; we're still checking. Your changes are still here.",
      )
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la carga
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la relectura: el PUT sigue en el SERVIDOR
          .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo })) // el PUT terminó: el sondeo ya la ve prendida
        updateSettings.mockRejectedValue(sinRed())
        renderTab()
        await formularioCargado()
        fireEvent.click(pagarEnLinea())
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
        // Ya releyó (el guardado terminó y «Guardar» vuelve a poder usarse): todavía no se sabe, y lo dice.
        await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled())
        expect(screen.getByText('settings.saveUnconfirmed').closest('[role="status"]')).not.toBeNull()
        expect(screen.queryByText('settings.saveNotSaved')).toBeNull()
        expect(pagarEnLinea()).toBeChecked()
        expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'settings.saved' }))
        await esperar(30_500)
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
        expect(screen.queryByText('settings.saveNotSaved')).toBeNull()
        expect(pagarEnLinea()).toBeChecked()
        expect(screen.queryByText('settings.unsaved')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    // Ruling 97 (rotura del 92): lo que se edita mientras el aviso dice «Tus cambios siguen aquí» no se borra cuando una lectura confirma
    // el guardado: lo confirmado se da por guardado y lo demás se queda sin guardar.
    it('🔴 sin respuesta, se edita otro campo mientras se espera y el sondeo confirma: la edición se queda, marcada sin guardar', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la carga
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la relectura: todavía no
          .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo })) // el sondeo: la tarjeta ya quedó guardada
        updateSettings
          .mockRejectedValueOnce(sinRed())
          .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo, minOrderAmount: 75 }))
        renderTab()
        await formularioCargado()
        fireEvent.click(pagarEnLinea())
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled())
        expect(screen.getByText('settings.saveUnconfirmed')).toBeInTheDocument()
        // Mientras espera, la dueña cambia el mínimo.
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '75' } })
        await esperar(30_500)
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(75)
        expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
        expect(pagarEnLinea()).toBeChecked()
        // Guardar otra vez manda sólo lo que falta: la tarjeta ya quedó guardada.
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith('venue-1', { minOrderAmount: 75 }))
      } finally {
        vi.useRealTimers()
      }
    })

    // Ruling 104 (resto del 97): si vuelve a apagar el MISMO interruptor mientras el «prendido» está en duda, «apagado» coincide con la
    // última lectura y dejaba de contar como editado: al confirmarse el «prendido», la lectura se lo borraba. Su última edición se queda.
    it('🔴 apaga otra vez el mismo interruptor mientras el «prendido» está en duda; la lectura confirma prendido: se queda apagado, sin guardar', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la carga
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la relectura: todavía no
          .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo })) // el sondeo: el «prendido» sí quedó guardado
        updateSettings.mockRejectedValueOnce(sinRed()).mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
        renderTab()
        await formularioCargado()
        fireEvent.click(pagarEnLinea())
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(screen.getByText('settings.saveUnconfirmed')).toBeInTheDocument())
        // Mientras espera, se arrepiente: lo apaga otra vez (igual a la última lectura).
        fireEvent.click(pagarEnLinea())
        expect(pagarEnLinea()).not.toBeChecked()
        await esperar(30_500)
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(pagarEnLinea()).not.toBeChecked()
        expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith('venue-1', { cardOnlineNadie: false }))
      } finally {
        vi.useRealTimers()
      }
    })

    it('sin respuesta y ninguna lectura lo trae: cuando la petición ya no puede seguir en camino (10 min), «No se guardó»', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings.mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
        updateSettings.mockRejectedValue(sinRed())
        renderTab()
        await formularioCargado()
        fireEvent.click(pagarEnLinea())
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        expect(await screen.findByText('settings.saveUnconfirmed')).toBeInTheDocument()
        await esperar(9 * 60_000)
        expect(screen.getByText('settings.saveUnconfirmed')).toBeInTheDocument()
        expect(screen.queryByText('settings.saveNotSaved')).toBeNull()
        await esperar(90_000)
        expect(await screen.findByText('settings.saveNotSaved')).toBeInTheDocument()
        expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
        expect(pagarEnLinea()).toBeChecked()
        expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
        expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'settings.saved' }))
      } finally {
        vi.useRealTimers()
      }
    })

    // Ruling 118 (completa el 104): lo que edita mientras el guardado todavía va EN CAMINO (antes de quedar en duda) también se queda.
    it('🔴 apaga el interruptor mientras el guardado del «prendido» va en camino; queda en duda y el sondeo confirma prendido: se queda apagado', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        let cortar: (e: unknown) => void = () => {}
        getSettings
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la carga
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo })) // la relectura: todavía no
          .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo })) // el sondeo: el «prendido» sí quedó guardado
        updateSettings
          .mockImplementationOnce(() => new Promise((_ok, falla) => (cortar = falla))) // el PUT tarda (no tiene tiempo límite)
          .mockResolvedValue(nadie({ cardOnlineNadie: false, ...stripeListo }))
        renderTab()
        await formularioCargado()
        fireEvent.click(pagarEnLinea())
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
        // Con el guardado todavía en camino, lo vuelve a apagar (el interruptor no se bloquea).
        fireEvent.click(pagarEnLinea())
        expect(pagarEnLinea()).not.toBeChecked()
        await act(async () => cortar(sinRed()))
        await waitFor(() => expect(screen.getByText('settings.saveUnconfirmed')).toBeInTheDocument())
        await esperar(30_500)
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(pagarEnLinea()).not.toBeChecked()
        expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith('venue-1', { cardOnlineNadie: false }))
      } finally {
        vi.useRealTimers()
      }
    })

    it('🔴 guardado normal con una edición hecha mientras iba en camino: la edición se queda, sin guardar', async () => {
      let responder: (v: unknown) => void = () => {}
      getSettings.mockResolvedValue(nadie({ ...stripeListo }))
      updateSettings
        .mockImplementationOnce(() => new Promise(r => (responder = r)))
        .mockResolvedValue(nadie({ ...stripeListo, minOrderAmount: 90 }))
      renderTab()
      await formularioCargado()
      fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
      fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
      // Mientras va en camino, cambia el mínimo otra vez.
      fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '90' } })
      await act(async () => responder(nadie({ ...stripeListo, minOrderAmount: 80 })))
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
      expect(screen.getByLabelText('settings.minOrder')).toHaveValue(90)
      expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith('venue-1', { minOrderAmount: 90 }))
    })

    // Un 5xx de NUESTRO servidor ya terminó, pero mientras corre la lectura que decide todavía no se sabe; si esa lectura falla, no se le
    // echa la culpa a la conexión (contestó el servidor).
    it('5xx del SERVIDOR: mientras corre la lectura que decide, «No se pudo confirmar todavía»; si falla, sin «revisa tu conexión»', async () => {
      expect(esOnline.settings.saveUnknownServer).toBe('No se pudo confirmar si se guardó: tus cambios siguen aquí. Vuelve a guardar.')
      expect(enOnline.settings.saveUnknownServer).toBe("We couldn't confirm whether it was saved: your changes are still here. Save again.")
      expect(esOnline.settings.saveUnknownServer).not.toMatch(/conexi/)
      let fallarLectura: () => void = () => {}
      getSettings
        .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo }))
        .mockImplementationOnce(() => new Promise((_ok, falla) => (fallarLectura = () => falla(new Error('Network Error')))))
      updateSettings.mockRejectedValue({ response: { status: 500, data: { message: 'falló algo' } } })
      renderTab()
      await formularioCargado()
      fireEvent.click(pagarEnLinea())
      fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
      expect(await screen.findByText('settings.saveUnconfirmed')).toBeInTheDocument()
      expect(screen.queryByText('settings.saveUnknown')).toBeNull()
      await act(async () => fallarLectura())
      expect(await screen.findByText('settings.saveUnknownServer')).toBeInTheDocument()
      expect(screen.queryByText('settings.saveUnknown')).toBeNull()
      expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
      expect(pagarEnLinea()).toBeChecked()
    })

    // Ruling 105 (regresión): en «Mi equipo» con todas las lecturas fallando, la revisión no puede seguir para siempre. Al terminar la
    // ventana deja de leer sola, conserva lo tecleado y sigue diciendo que no se sabe si se guardó.
    it('«Mi equipo» y todas las lecturas fallan: al terminar la ventana deja de leer sola, conserva lo tecleado y dice que no se sabe', async () => {
      expect(esOnline.settings.saveUnknown).toBe(
        'No se pudo confirmar si se guardó: tus cambios siguen aquí. Revisa tu conexión y vuelve a intentarlo.',
      )
      expect(enOnline.settings.saveUnknown).toBe(
        "We couldn't confirm whether it was saved: your changes are still here. Check your connection and try again.",
      )
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings.mockResolvedValueOnce(base()).mockRejectedValue(new Error('Network Error'))
        updateSettings.mockRejectedValue(sinRed())
        renderTab()
        await formularioCargado()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        expect(await screen.findByText('settings.saveUnconfirmed')).toBeInTheDocument()
        await esperar(10 * 60_000 + 31_000)
        expect(await screen.findByText('settings.saveUnknown')).toBeInTheDocument()
        expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
        expect(screen.queryByText('settings.saveNotSaved')).toBeNull()
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
        expect(screen.getByText('settings.unsaved')).toBeInTheDocument()
        const lecturas = getSettings.mock.calls.length
        await esperar(2 * 60_000)
        // La del formulario ya no se lee sola; sólo sigue la del estado de la tienda (D662): 4 en 2 min, cada una con su reintento.
        expect(getSettings).toHaveBeenCalledTimes(lecturas + 8)
      } finally {
        vi.useRealTimers()
      }
    })

    it('en «Mi equipo» (sin sondeo) también se sigue revisando mientras no se confirme; confirmado, deja de leer sola', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        getSettings
          .mockResolvedValueOnce(base()) // la carga: mínimo $50
          .mockResolvedValueOnce(base()) // la relectura: todavía $50
          .mockResolvedValue(base({ minOrderAmount: 80 })) // el guardado terminó en el SERVIDOR
        updateSettings.mockRejectedValue(sinRed())
        renderTab()
        await formularioCargado()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
        expect(await screen.findByText('settings.saveUnconfirmed')).toBeInTheDocument()
        await esperar(30_500)
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
        const lecturas = getSettings.mock.calls.length
        await esperar(61_000)
        // La del formulario ya no se lee sola; sólo las 2 del estado de la tienda (D662, cada 30 s).
        expect(getSettings).toHaveBeenCalledTimes(lecturas + 2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('sin respuesta al guardar con una lectura ya en camino: se lee otra vez después (nunca la de antes del guardado)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        let vieja: (v: unknown) => void = () => {}
        getSettings
          .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo }))
          .mockImplementationOnce(() => new Promise(r => (vieja = r))) // el sondeo de 30 s, que empezó antes del guardado
          .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo })) // la lectura de después: sí entró
        updateSettings.mockRejectedValue(sinRed())
        renderTab()
        await formularioCargado()
        await esperar(30_500)
        // La 2.ª es el sondeo del formulario (empezó primero y se queda en camino); la 3.ª, la del estado de la tienda (D662).
        expect(getSettings).toHaveBeenCalledTimes(3)
        fireEvent.click(pagarEnLinea())
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(4))
        await act(async () => vieja(nadie({ cardOnlineNadie: false, ...stripeListo }))) // llega tarde: no cuenta
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(pagarEnLinea()).toBeChecked()
        expect(screen.queryByText('settings.saveNotSaved')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('sin respuesta al guardar y sí entró: tras releer dice «Guardado» y lo enseña', async () => {
      getSettings
        .mockResolvedValueOnce(nadie({ cardOnlineNadie: false, ...stripeListo }))
        .mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo }))
      updateSettings.mockRejectedValue(sinRed())
      renderTab()
      await formularioCargado()
      await userEvent.click(pagarEnLinea())
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
      expect(pagarEnLinea()).toBeChecked()
      expect(screen.queryByText('settings.saveNotSaved')).toBeNull()
      expect(screen.queryByText('settings.unsaved')).toBeNull()
    })

    // Integración con D662 v5 (Codex p2v5-r4 #1): lo mandado se compara por VALOR, como los demás campos. Postgres (jsonb) devuelve el
    // horario con sus claves en otro orden; comparando el texto JSON, la relectura que sí lo trae parecía otra cosa.
    it('sin respuesta al guardar el horario y sí entró: la relectura lo trae con las claves en otro orden (Postgres) y dice «Guardado»', async () => {
      const dias = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
      const semana = (lunes: string) =>
        Object.fromEntries(dias.map(d => [d, { enabled: true, ranges: [{ open: d === 'monday' ? lunes : '09:00', close: '21:00' }] }]))
      const comoPostgres = (h: Record<string, { enabled: boolean; ranges: { open: string; close: string }[] }>) =>
        Object.fromEntries([...dias].reverse().map(d => [d, { ranges: h[d].ranges, enabled: h[d].enabled }]))
      getSettings
        .mockResolvedValueOnce(base({ hours: comoPostgres(semana('09:00')) }))
        .mockResolvedValue(base({ hours: comoPostgres(semana('10:00')) })) // el guardado sí entró
      updateSettings.mockRejectedValue(sinRed())
      renderTab()
      await formularioCargado()
      await userEvent.click(screen.getByRole('button', { name: 'abrir-a-las-10' }))
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
      expect(screen.queryByText('settings.saveUnconfirmed')).toBeNull()
      expect(screen.queryByText('settings.unsaved')).toBeNull()
    })

    // Ruling 91: la vista conserva el estado MÁS NUEVO. El SERVIDOR no manda versión de los ajustes: cuenta el orden en que EMPEZARON
    // las peticiones, y la respuesta de un guardado que empezó antes que la lectura que ya se ve no la regresa.
    it('🔴 PUT viejo → GET nuevo → respuesta del PUT viejo: se queda el estado nuevo (la tarjeta y el estado de la tienda)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        let responder: (v: unknown) => void = () => {}
        // Mientras el guardado del mínimo tarda, otra persona apaga «Pagar en línea» y la tienda queda cerrada por horario.
        const apagada = { enabled: false, lastAlertAt: null, fastAlertAt: null, offeredNow: false }
        const nuevo = nadie({ ...tienda('CLOSED'), ...stripeListo, cardOnlineNadie: false, cardNadie: apagada, minOrderAmount: 80 })
        getSettings.mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true) })).mockResolvedValue(nuevo)
        updateSettings.mockImplementationOnce(() => new Promise(r => (responder = r)))
        renderTab()
        await formularioCargado()
        expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
        fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
        fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
        await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
        await esperar(30_500) // el sondeo empieza DESPUÉS del guardado y llega antes que su respuesta
        await waitFor(() => expect(pagarEnLinea()).not.toBeChecked())
        expect(estadoTienda()).toHaveTextContent('settings.status.CLOSED')
        // Llega la respuesta del guardado: lo que vio el SERVIDOR al guardar, antes del cambio de la otra persona.
        await act(async () => responder(nadie({ ...tienda('OPEN'), ...conCaja(true), minOrderAmount: 80 })))
        await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
        expect(pagarEnLinea()).not.toBeChecked()
        expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
        expect(estadoTienda()).toHaveTextContent('settings.status.CLOSED')
        expect(estadoTienda()).not.toHaveTextContent('settings.status.OPEN')
        // Y se vuelve a leer: lo de después del guardado (la 3.ª fue la del estado de la tienda, D662).
        await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(4))
        expect(pagarEnLinea()).not.toBeChecked()
        expect(screen.getByLabelText('settings.minOrder')).toHaveValue(80)
        expect(screen.queryByText('settings.unsaved')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    // Ruling 103: el orden vive con la caché de la sucursal, no en la pantalla: salir a «Bandeja» y volver no deja que el guardado
    // viejo publique «Pagar ahora» en la caché compartida.
    it('🔴 PUT viejo, salir y volver a Configuración (misma caché), GET nuevo, respuesta del PUT viejo: se queda el estado nuevo', async () => {
      let responder: (v: unknown) => void = () => {}
      const apagada = { enabled: false, lastAlertAt: null, fastAlertAt: null, offeredNow: false }
      const nuevo = nadie({ ...tienda('CLOSED'), ...stripeListo, cardOnlineNadie: false, cardNadie: apagada, minOrderAmount: 80 })
      getSettings
        .mockResolvedValueOnce(nadie({ ...tienda('OPEN'), ...conCaja(true) }))
        .mockResolvedValueOnce(nuevo)
        .mockImplementation(() => new Promise(() => {})) // la relectura de después del guardado tarda: se mira lo que quedó en pantalla
      updateSettings.mockImplementationOnce(() => new Promise(r => (responder = r)))
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const pestana = () => (
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <SettingsTab />
          </MemoryRouter>
        </QueryClientProvider>
      )
      const { unmount } = render(pestana())
      await formularioCargado()
      expect(screen.getByText('settings.confirm.cardNoOneOffered')).toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
      fireEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
      unmount() // a «Bandeja»
      render(pestana()) // y de vuelta: la lectura nueva (empezó después del guardado) ya enseña la tarjeta apagada
      await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(pagarEnLinea()).not.toBeChecked())
      expect(estadoTienda()).toHaveTextContent('settings.status.CLOSED')
      // Llega la respuesta del guardado viejo, con lo que vio el SERVIDOR antes del cambio de la otra persona.
      await act(async () => responder(nadie({ ...tienda('OPEN'), ...conCaja(true), minOrderAmount: 80 })))
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'settings.saved' }))
      await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(3)) // se vuelve a leer (y esa lectura todavía no llega)
      expect(pagarEnLinea()).not.toBeChecked()
      expect(screen.queryByText('settings.confirm.cardNoOneOffered')).toBeNull()
      expect(estadoTienda()).toHaveTextContent('settings.status.CLOSED')
    })

    it('sin el bloque cardNadie (SERVIDOR viejo) o apagada, no se dice si se ofrece', async () => {
      getSettings.mockResolvedValue(nadie({ cardOnlineNadie: true, ...stripeListo }))
      const { unmount } = renderTab()
      await formularioCargado()
      expect(screen.queryByText(/^settings\.confirm\.cardNoOne(Offered|NotOffered|LastAlert)/)).toBeNull()
      unmount()
      getSettings.mockResolvedValue(
        nadie({
          cardOnlineNadie: false,
          ...stripeListo,
          cardNadie: { enabled: false, lastAlertAt: null, fastAlertAt: null, offeredNow: false },
        }),
      )
      renderTab()
      await formularioCargado()
      expect(screen.queryByText(/^settings\.confirm\.cardNoOne(Offered|NotOffered|LastAlert)/)).toBeNull()
    })

    it('lista «Para recibir pedidos con Nadie»: horario y «Un aparato que cobra folios se conectó hace N min»', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: ago(3) }))
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.checklistTitle')).toBeInTheDocument()
      expect(screen.getByText('settings.confirm.hoursOk|settings.confirm.allWeek,07:00,21:00')).toBeInTheDocument()
      expect(screen.getByText('settings.confirm.deviceOk|3')).toBeInTheDocument()
      expect(screen.queryByText('settings.confirm.deviceMissing')).toBeNull()
    })

    it('sin aparato que cobre folios: avisa, dice qué hacer y «Encender la tienda» sale en gris con su razón', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: null }))
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.deviceMissing')).toBeInTheDocument()
      expect(screen.getByText('settings.confirm.deviceWhatToDo')).toBeInTheDocument()
      expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeDisabled()
      expect(screen.getByText('settings.confirm.enableNoDevice')).toBeInTheDocument()
      expect(screen.queryByText('settings.requirements.allSet')).toBeNull()
    })

    it('un aparato visto hace más de 7 días cuenta como ninguno', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: ago(8 * 24 * 60) }))
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.deviceMissing')).toBeInTheDocument()
    })

    it('con aparato, «Encender» queda libre', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: ago(1) }))
      renderTab()
      await formularioCargado()
      expect(screen.getByRole('switch', { name: 'settings.enable' })).toBeEnabled()
    })

    it('sin horario, el renglón del horario pide ponerlo y liga al apartado de Horario', async () => {
      getSettings.mockResolvedValue(nadie({ hours: null, lastToPayPollAt: ago(1) }))
      renderTab()
      await formularioCargado()
      expect(screen.getByText('settings.confirm.hoursMissing')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'settings.confirm.hoursLink' })).toHaveAttribute('href', '#oo-hours-card')
    })

    it.each([
      ['NO_FOLIO_DEVICE', 'settings.confirm.errors.NO_FOLIO_DEVICE'],
      ['HOURS_REQUIRED', 'settings.confirm.errors.HOURS_REQUIRED'],
      ['PAY_AT_PICKUP_REQUIRED', 'settings.confirm.errors.PAY_AT_PICKUP_REQUIRED'],
    ])('el código %s muestra su texto traducido (no el del servidor)', async (code, text) => {
      getSettings.mockResolvedValue(base())
      updateSettings.mockRejectedValue({ response: { status: 409, data: { code, message: 'texto crudo del servidor' } } })
      renderTab()
      await formularioCargado()
      await userEvent.click(radio('noOne'))
      await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
      expect(await screen.findByText(text)).toBeInTheDocument()
      expect(screen.queryByText('texto crudo del servidor')).toBeNull()
    })

    it('volver a «Mi equipo» con folios por pagar avisa cuántos y que siguen en la terminal y el POS', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: ago(1) }))
      getToPay.mockResolvedValue({
        counts: { toPay: 3, toDeliver: 0 },
        toPay: [],
        toDeliver: [],
        nextCursors: { toPay: null, toDeliver: null },
      })
      renderTab()
      await formularioCargado()
      expect(screen.queryByText('settings.confirm.toPayNotice.title|3')).toBeNull()
      await userEvent.click(radio('team'))
      expect(await screen.findByText('settings.confirm.toPayNotice.title|3')).toBeInTheDocument()
      expect(screen.getByText('settings.confirm.toPayNotice.body')).toBeInTheDocument()
      expect(getToPay).toHaveBeenCalledWith('venue-1')
    })

    it('R36: con «Nadie» no hay aviso de que los beneficios «todavía no se suman ni se canjean» (la parte 2 ya los liga a la clienta)', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: ago(1) }))
      renderTab()
      await formularioCargado()
      expect(radio('noOne')).toBeChecked()
      // `t` devuelve la llave: ni una llave ni un texto de beneficios, lealtad o sellos en la pantalla.
      expect(document.body.textContent).not.toMatch(/benefi|lealtad|loyalty|sello|stamp|canje|redeem/i)
      // Y ningún texto de Configuración lo trae, en ningún idioma.
      for (const settings of [esOnline.settings, enOnline.settings]) {
        expect(JSON.stringify(settings)).not.toMatch(/todavía no se suman|no se canjean|benefi|aren't added|redeem/i)
      }
    })

    it('volver a «Mi equipo» sin folios por pagar no avisa nada', async () => {
      getSettings.mockResolvedValue(nadie({ hours: week, lastToPayPollAt: ago(1) }))
      getToPay.mockResolvedValue({
        counts: { toPay: 0, toDeliver: 2 },
        toPay: [],
        toDeliver: [],
        nextCursors: { toPay: null, toDeliver: null },
      })
      renderTab()
      await formularioCargado()
      await userEvent.click(radio('team'))
      await waitFor(() => expect(getToPay).toHaveBeenCalled())
      expect(screen.queryByText('settings.confirm.toPayNotice.body')).toBeNull()
    })
  })
})
