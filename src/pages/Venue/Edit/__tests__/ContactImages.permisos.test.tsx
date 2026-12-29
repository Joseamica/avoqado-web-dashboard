/**
 * hz:a3cf9914:D31 (hz:b82ca1b7:D3, Codex r1 #1 y #3): «Contacto e imágenes» decide por permiso, como su ruta. Teléfono, sitio, logo,
 * portada y colores son «Editar datos de la sucursal»; el correo es de ADMIN o DUEÑO (ahí llegan los avisos del plan). «Guardar» manda la
 * ficha como en develop, pero sólo lo que la persona puede editar (parada tras Codex r14). El logo y la portada se guardan solos, cada uno con
 * su botón, y «Guardar» ya no los manda (parada tras Codex r19, regla del mercado).
 */
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ContactImages from '../ContactImages'

const h = vi.hoisted(() => ({
  acciones: null as null | { onSave: () => void; onCancel: () => void; canEdit: boolean; isBusy?: boolean; isDirty?: boolean },
  subidaLista: null as null | (() => void),
  permisos: [] as string[],
  telefono: '5512345678' as string | null,
  portada: '' as string,
  logo: '' as string,
  correo: 'sucursal@correo.mx' as string,
  sitio: '' as string,
  latitud: null as number | null,
  lecturaColgada: false,
  lecturaEnEspera: false,
  soltarLectura: null as null | (() => void),
  urlFalla: false,
  lecturas: 0,
  subidas: 0,
  toast: vi.fn(),
  // Un SERVIDOR de mentira: lo que se guarda es lo que la siguiente lectura trae.
  put: vi.fn(async (_url: string, body: unknown) => {
    const b = body as Record<string, unknown>
    if ('logo' in b) h.logo = (b.logo as string | null) ?? ''
    if ('heroImageUrl' in b) h.portada = (b.heroImageUrl as string | null) ?? ''
    if ('phone' in b) h.telefono = b.phone as string
    if ('website' in b) h.sitio = b.website as string
    return { data: {} }
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({
  default: {
    // Codex r5 #3: la relectura tras guardar puede tardar; mientras, la pantalla sólo tiene lo que leyó antes.
    get: async () =>
      h.lecturaColgada ? new Promise(() => undefined) : h.lecturaEnEspera ? new Promise(r => (h.soltarLectura = () => r(leer()))) : leer(),
    put: h.put,
  },
}))
function leer() {
  h.lecturas++
  return {
    data: {
      id: 'v1',
      phone: h.telefono,
      email: h.correo,
      website: h.sitio,
      logo: h.logo,
      heroImageUrl: h.portada,
      primaryColor: '#111111',
      latitude: h.latitud,
    },
  }
}
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-sucursal' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('../../VenueEditLayout', () => ({
  useVenueEditActions: () => ({ setActions: (a: NonNullable<typeof h.acciones>) => (h.acciones = a) }),
}))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))
vi.mock('firebase/storage', () => ({
  getDownloadURL: async () => {
    if (h.urlFalla) throw new Error('sin liga')
    return 'https://x/imagen-nueva.png'
  },
  ref: () => ({}),
  // La subida termina cuando la prueba llama a `h.subidaLista`.
  uploadBytesResumable: () => {
    h.subidas++
    return {
      snapshot: { ref: {} },
      on: (_e: string, _p: unknown, _error: unknown, listo: () => void) => (h.subidaLista = listo),
    }
  },
}))
// El recorte del logo: el recortador avisa el área en cuanto aparece y la imagen recortada sale al momento.
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react')
  function RecortadorDePrueba({ onCropComplete }: { onCropComplete: (a: unknown, b: unknown) => void }) {
    useEffect(() => onCropComplete({}, { x: 0, y: 0, width: 10, height: 10 }), [onCropComplete])
    return null
  }
  return { default: RecortadorDePrueba }
})
vi.mock('@/utils/cropImage', () => ({
  getCroppedImgWithRotation: async () => 'data:image/jpeg;base64,eA==',
  analyzeImageContrast: async () => 'ok',
}))
vi.mock('@/components/phone-input', () => ({
  PhoneInput: ({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <input aria-label="telefono" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />
  ),
}))

async function abrirConContenedor(permisos: string[]) {
  h.permisos = permisos
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const r = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ContactImages />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const correo = (await screen.findByPlaceholderText('edit.placeholders.email')) as HTMLInputElement
  await waitFor(() => expect(correo.value).toBe('sucursal@correo.mx'))
  return { ...r, qc }
}

async function abrir(permisos: string[]) {
  h.permisos = permisos
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ContactImages />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const correo = (await screen.findByPlaceholderText('edit.placeholders.email')) as HTMLInputElement
  await waitFor(() => expect(correo.value).toBe('sucursal@correo.mx'))
  return correo
}

const archivo = (nombre: string) => new File(['x'], nombre, { type: 'image/png' })

beforeEach(() => {
  vi.stubGlobal('fetch', async () => ({ blob: async () => new Blob(['x']) }))
  h.put.mockClear()
  h.toast.mockClear()
  h.subidaLista = null
  h.lecturas = 0
  h.subidas = 0
  h.correo = 'sucursal@correo.mx'
  h.latitud = null
  onlineManager.setOnline(true)
  h.lecturaColgada = false
  h.lecturaEnEspera = false
  h.soltarLectura = null
  h.urlFalla = false
  h.sitio = ''
  h.telefono = '5512345678'
  h.portada = ''
  h.logo = ''
})

const cuerpo = (n: number) => h.put.mock.calls[n][1] as Record<string, unknown>

describe('Contacto e imágenes · permisos (D31)', () => {
  it('🔴 un GERENTE con «Editar datos de la sucursal» edita y guarda, pero el correo va apagado y no se manda', async () => {
    const correo = await abrir(['venues:read', 'venues:edit-info'])
    expect(correo).toBeDisabled()
    expect(screen.getByText('edit.emailOnlyAdmins')).toBeInTheDocument()
    expect(h.acciones!.canEdit).toBe(true)
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toMatchObject({ phone: '5599998888', website: '', primaryColor: '#111111' })
    expect(cuerpo(0)).not.toHaveProperty('email')
    // El logo y la portada no se tocaron: no viajan.
    expect(cuerpo(0)).not.toHaveProperty('logo')
    expect(cuerpo(0)).not.toHaveProperty('heroImageUrl')
  })

  // Codex r5 #3 y r12 #4: como manda la ficha entera, regresar un dato al de antes antes de que llegue la relectura sí se guarda.
  it('🔴 regresar un dato al de antes, mientras la relectura no llega, sí se guarda', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.lecturaColgada = true
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await userEvent.clear(tel)
    await userEvent.type(tel, '5512345678')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ phone: '5512345678' })
  })

  // Codex r12 #1: la relectura trae lo que otra persona guardó y el siguiente guardado manda eso, no un dato viejo.
  it('🔴 si el DUEÑO cambió el sitio y la ficha se relee, un teléfono nuevo no regresa el sitio viejo', async () => {
    const { qc } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    const sitio = screen.getByPlaceholderText('edit.placeholders.website') as HTMLInputElement
    h.sitio = 'https://dueno.mx' // el DUEÑO lo cambia en otra sesión
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['get-venue-data', 'v1'] })
    })
    await waitFor(() => expect(sitio.value).toBe('https://dueno.mx'))
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toMatchObject({ phone: '5599998888', website: 'https://dueno.mx' })
  })

  // D31 (parada tras r14): el SERVIDOR ya respeta el `null` de una imagen (la quita). Una ficha abierta hace rato no manda la portada vacía
  // que leyó: no borra la que otra persona acaba de subir.
  it('🔴 una ficha abierta antes de que otra persona subiera la portada no la borra al guardar el teléfono', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    h.portada = 'https://x/portada-de-otra-persona.png' // otra persona la sube; esta ficha no se relee
    try {
      const tel = screen.getByLabelText('telefono')
      await userEvent.clear(tel)
      await userEvent.type(tel, '5599998888')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(cuerpo(0)).not.toHaveProperty('heroImageUrl')
      expect(cuerpo(0)).not.toHaveProperty('logo')
    } finally {
      h.portada = ''
    }
  })

  // Codex r19 #3: la coordenada se queda en los 8 decimales que guarda el SERVIDOR (con 9 se quedaba en pantalla y «Guardar» seguía prendido).
  it('🔴 una latitud con más de 8 decimales se redondea a los 8 que guarda el SERVIDOR', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const latitud = screen.getByRole('spinbutton', { name: 'edit.labels.latitude' }) as HTMLInputElement
    await userEvent.type(latitud, '19.123456781')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toMatchObject({ latitude: 19.12345678 })
  })

  // Codex r6 #3: el alta deja el teléfono opcional; una sucursal sin teléfono guarda su sitio web.
  it('🔴 sin teléfono guardado, el GERENTE con la casilla guarda el sitio web', async () => {
    h.telefono = null
    await abrir(['venues:read', 'venues:edit-info'])
    const sitio = screen.getByPlaceholderText('edit.placeholders.website')
    await userEvent.type(sitio, 'https://mi-sucursal.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toMatchObject({ website: 'https://mi-sucursal.mx' })
    expect(cuerpo(0)).not.toHaveProperty('email')
  })

  // Codex r8 #2: el alta deja el correo opcional; uno vacío ya guardado no frena al ADMIN que cambia otro dato.
  it('🔴 sin correo guardado, el ADMIN guarda el sitio web', async () => {
    h.correo = ''
    try {
      h.permisos = ['venues:read', 'venues:edit-info', 'venues:manage']
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ContactImages />
          </MemoryRouter>
        </QueryClientProvider>,
      )
      const sitio = await screen.findByPlaceholderText('edit.placeholders.website')
      await userEvent.type(sitio, 'https://mi-sucursal.mx')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(cuerpo(0)).toMatchObject({ website: 'https://mi-sucursal.mx', email: '' })
    } finally {
      h.correo = 'sucursal@correo.mx'
    }
  })

  it('🔴 un ADMIN cambia el correo (y la ficha viaja como en develop)', async () => {
    const correo = await abrir(['venues:read', 'venues:edit-info', 'venues:manage'])
    expect(correo).not.toBeDisabled()
    await userEvent.clear(correo)
    await userEvent.type(correo, 'nuevo@correo.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toMatchObject({ email: 'nuevo@correo.mx', phone: '5512345678' })
  })

  it('🔴 un ADMIN al que le quitaron la casilla sigue cambiando el correo; lo demás va apagado y no se manda (Codex r2 #4)', async () => {
    const correo = await abrir(['venues:read', 'venues:manage'])
    expect(correo).not.toBeDisabled()
    expect(screen.getByLabelText('telefono')).toBeDisabled()
    expect(screen.getByText('edit.needDataPermissionContact')).toBeInTheDocument()
    expect(h.acciones!.canEdit).toBe(true)
    await userEvent.clear(correo)
    await userEvent.type(correo, 'admin@correo.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toEqual({ email: 'admin@correo.mx' })
  })

  it('🔴 sin teléfono guardado, el ADMIN sin la casilla igual cambia el correo (el teléfono apagado no lo traba) (Codex r3 #4)', async () => {
    h.telefono = null
    const correo = await abrir(['venues:read', 'venues:manage'])
    await userEvent.clear(correo)
    await userEvent.type(correo, 'admin@correo.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toEqual({ email: 'admin@correo.mx' })
  })

  // Parada de r19 (direccion.md, regla del mercado): cada imagen se guarda sola con su propio botón, como la marca de Square; «Guardar»
  // ya no la manda. Desaparece la familia de r15-r19 (qué imagen ya quedó guardada en el segundo que sigue a un guardado).
  it('🔴 «Guardar» nunca manda el logo ni la portada, aunque la sucursal los tenga', async () => {
    h.logo = 'https://x/logo.png'
    h.portada = 'portada-sin-https.png' // una liga vieja inválida tampoco frena
    await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.type(screen.getByPlaceholderText('edit.placeholders.website'), 'https://mi-sucursal.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(cuerpo(0)).toMatchObject({ website: 'https://mi-sucursal.mx' })
    expect(cuerpo(0)).not.toHaveProperty('logo')
    expect(cuerpo(0)).not.toHaveProperty('heroImageUrl')
  })

  it('🔴 confirmar el recorte guarda el logo solo: manda sólo el logo y el teléfono a medio escribir no se pierde', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    const tel = screen.getByLabelText('telefono') as HTMLInputElement
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    await userEvent.upload(container.querySelector('input[type="file"]:not([accept])') as HTMLInputElement, archivo('logo.png'))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveLogo' }))
    await waitFor(() => expect(h.subidaLista).not.toBeNull())
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toEqual({ logo: 'https://x/imagen-nueva.png' })
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.logoSavedTitle' })))
    await waitFor(() => expect(screen.getByAltText('edit.logoAlt')).toHaveAttribute('src', 'https://x/imagen-nueva.png'))
    // La relectura tras guardar el logo no borra lo que la persona estaba escribiendo.
    await waitFor(() => expect(h.lecturas).toBeGreaterThan(1))
    expect(tel.value).toBe('5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ phone: '5599998888' })
    expect(cuerpo(1)).not.toHaveProperty('logo')
  })

  it('🔴 «Quitar» el logo pide confirmar y, al confirmar, lo quita al momento: manda sólo `logo: null`', async () => {
    h.logo = 'https://x/logo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    expect(await screen.findByText('edit.removeLogo.title')).toBeInTheDocument()
    expect(h.put).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'edit.removeLogo.confirm' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toEqual({ logo: null })
    await waitFor(() => expect(screen.queryByAltText('edit.logoAlt')).toBeNull())
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.logoRemovedTitle' }))
  })

  it('🔴 doble clic al confirmar «Quitar logo» manda un solo guardado, y «Quitar» va apagado mientras guarda', async () => {
    h.logo = 'https://x/logo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    let soltar: (v: { data: object }) => void = () => undefined
    h.put.mockImplementationOnce(() => new Promise(r => (soltar = r)))
    const quitar = screen.getByRole('button', { name: 'remove' })
    await userEvent.click(quitar)
    const confirmar = await screen.findByRole('button', { name: 'edit.removeLogo.confirm' })
    await act(async () => {
      confirmar.click()
      confirmar.click()
    })
    await waitFor(() => expect(quitar).toBeDisabled())
    expect(h.put).toHaveBeenCalledTimes(1)
    await act(async () => {
      h.logo = ''
      soltar({ data: {} })
    })
    await waitFor(() => expect(screen.queryByAltText('edit.logoAlt')).toBeNull())
    expect(h.put).toHaveBeenCalledTimes(1)
  })

  it('🔴 «Cancelar» no regresa un logo ya quitado (ya quedó guardado)', async () => {
    h.logo = 'https://x/logo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.removeLogo.confirm' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByAltText('edit.logoAlt')).toBeNull())
    const tel = screen.getByLabelText('telefono') as HTMLInputElement
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    await act(async () => h.acciones!.onCancel())
    expect(screen.queryByAltText('edit.logoAlt')).toBeNull()
    await waitFor(() => expect(tel.value).toBe('5512345678'))
  })

  it('🔴 la portada se ve antes y se guarda sola con «Guardar portada»: manda sólo la portada', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    expect(await screen.findByText('edit.helpers.heroPending')).toBeInTheDocument()
    expect(h.put).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'edit.actions.saveHero' }))
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toEqual({ heroImageUrl: 'https://x/imagen-nueva.png' })
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.heroSavedTitle' })))
    await waitFor(() => expect(container.querySelector('img[src="https://x/imagen-nueva.png"]')).not.toBeNull())
  })

  it('🔴 cancelar la vista previa de la portada no manda nada', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    await userEvent.click(await screen.findByRole('button', { name: 'addDialog.upload.cancel' }))
    expect(screen.queryByText('edit.helpers.heroPending')).toBeNull()
    expect(screen.getByRole('button', { name: 'edit.actions.uploadPhoto' })).toBeEnabled()
    expect(h.put).not.toHaveBeenCalled()
  })

  it('🔴 «Quitar» pide confirmar: con «Cancelar» no se manda nada y la portada sigue', async () => {
    h.portada = 'https://x/h.png'
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    expect(await screen.findByText('edit.removeHero.title')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'addDialog.upload.cancel' }))
    await waitFor(() => expect(screen.queryByText('edit.removeHero.title')).toBeNull())
    expect(h.put).not.toHaveBeenCalled()
    expect(container.querySelector('img[src="https://x/h.png"]')).not.toBeNull()
  })

  it('🔴 «Quitar» la portada, confirmado, la quita al momento: manda sólo `heroImageUrl: null`', async () => {
    h.portada = 'https://x/h.png'
    await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.removeHero.confirm' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toEqual({ heroImageUrl: null })
  })

  it('🔴 pegar una liga de portada y «Guardar esta liga» la guarda sola; una liga inválida no manda nada', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg')
    await userEvent.type(liga, 'no-es-liga')
    await userEvent.click(screen.getByRole('button', { name: 'edit.actions.saveUrl' }))
    expect(await screen.findByText('edit.errors.heroUrlInvalid')).toBeInTheDocument()
    expect(h.put).not.toHaveBeenCalled()
    await userEvent.clear(liga)
    await userEvent.type(liga, 'https://x/h.png')
    await userEvent.click(screen.getByRole('button', { name: 'edit.actions.saveUrl' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toEqual({ heroImageUrl: 'https://x/h.png' })
  })

  // Codex r20 #1 y r21 #1: sin respuesta no se adivina; sale el error, la vista previa se cierra y se ve lo que tiene el SERVIDOR al releer.
  // La segunda es como llega desde que el panel averigua solo si se guardó (hz:dffff673:D9).
  it.each([
    new Error('Network Error'),
    { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } },
  ])(
    '🔴 respuesta perdida al guardar la portada que SÍ quedó: sale el error, la vista previa se cierra y se ve la que quedó',
    async error => {
      const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
      await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
      h.put.mockImplementationOnce(async () => {
        h.portada = 'https://x/imagen-nueva.png' // el SERVIDOR sí la guardó
        throw error // y la respuesta no llegó
      })
      await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveHero' }))
      await act(async () => h.subidaLista!())
      await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
      await waitFor(() => expect(screen.queryByText('edit.helpers.heroPending')).toBeNull())
      await waitFor(() => expect(container.querySelector('img[src="https://x/imagen-nueva.png"]')).not.toBeNull())
      expect(h.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.heroSavedTitle' }))
    },
  )

  it('🔴 respuesta perdida y la portada NO quedó: sale el error, la vista previa se cierra y se puede volver a subir', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    h.put.mockImplementationOnce(async () => {
      throw new Error('Network Error')
    })
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveHero' }))
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    await waitFor(() => expect(screen.queryByText('edit.helpers.heroPending')).toBeNull())
    expect(screen.getByRole('button', { name: 'edit.actions.uploadPhoto' })).toBeEnabled()
    expect(container.querySelector('img[src="https://x/imagen-nueva.png"]')).toBeNull()
  })

  // Codex r20 #2: sin red no se queda esperando para mandarse al volver: falla y lo dice.
  it('🔴 sin red, «Quitar» el logo no se queda esperando: sale el error y el botón vuelve', async () => {
    h.logo = 'https://x/logo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    onlineManager.setOnline(false)
    h.put.mockImplementationOnce(async () => {
      throw new Error('Network Error')
    })
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.removeLogo.confirm' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'remove' })).toBeEnabled())
    expect(screen.getByAltText('edit.logoAlt')).toBeInTheDocument()
  })

  // Codex r20 #3: tras guardar, la ficha queda como en el SERVIDOR (aunque la lectura sea idéntica) y no guarda un dato viejo como pendiente.
  it('🔴 borrar la latitud y guardar: la ficha vuelve a lo que tiene el SERVIDOR y «Guardar» se apaga', async () => {
    h.latitud = 19.4
    await abrir(['venues:read', 'venues:edit-info'])
    const latitud = screen.getByRole('spinbutton', { name: 'edit.labels.latitude' }) as HTMLInputElement
    await waitFor(() => expect(latitud.value).toBe('19.4'))
    await userEvent.clear(latitud)
    await waitFor(() => expect(h.acciones!.isDirty).toBe(true))
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(latitud.value).toBe('19.4'))
    await waitFor(() => expect(h.acciones!.isDirty).toBe(false))
  })

  it('🔴 si el DUEÑO cambia el sitio justo después de que esta ficha lo guardó, el siguiente «Guardar» no regresa el de esta ficha', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const sitio = screen.getByPlaceholderText('edit.placeholders.website') as HTMLInputElement
    await userEvent.type(sitio, 'https://mio.mx')
    h.put.mockImplementationOnce(async () => {
      h.sitio = 'https://dueno.mx' // se guardó el de esta ficha y el DUEÑO lo cambió antes de la relectura
      return { data: {} }
    })
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(sitio.value).toBe('https://dueno.mx'))
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ phone: '5599998888', website: 'https://dueno.mx' })
  })

  // Codex r21 #3: guardar el sitio mientras una imagen sigue en camino no regresa el sitio viejo ni lo deja como guardado.
  it('🔴 guardar el sitio con una imagen en camino: al terminar todo, la ficha tiene el sitio nuevo y el siguiente «Guardar» lo conserva', async () => {
    h.logo = 'https://x/logo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    let soltarLogo: (v: { data: object }) => void = () => undefined
    h.put.mockImplementationOnce(
      () =>
        new Promise(r => {
          soltarLogo = v => {
            h.logo = ''
            r(v)
          }
        }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.removeLogo.confirm' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    const sitio = screen.getByPlaceholderText('edit.placeholders.website') as HTMLInputElement
    await userEvent.type(sitio, 'https://nuevo.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    await act(async () => soltarLogo({ data: {} }))
    await waitFor(() => expect(screen.queryByAltText('edit.logoAlt')).toBeNull())
    await waitFor(() => expect(h.acciones!.isDirty).toBe(false))
    expect(sitio.value).toBe('https://nuevo.mx')
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(3))
    expect(cuerpo(2)).toMatchObject({ phone: '5599998888', website: 'https://nuevo.mx' })
  })

  // Codex r22 #1: si el SERVIDOR contesta con un error (no se guardó), la vista previa se queda para reintentar sin volver a elegir el archivo.
  it('🔴 el SERVIDOR rechaza la portada (503): sale el error, la vista previa se queda y el reintento la guarda', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    h.put.mockImplementationOnce(async () => {
      throw Object.assign(new Error('Service Unavailable'), { response: { status: 503, data: {} } })
    })
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveHero' }))
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect(screen.getByText('edit.helpers.heroPending')).toBeInTheDocument()
    // Codex r23 #2: el reintento usa la liga que Firebase ya dio; no vuelve a subir el archivo.
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveHero' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toEqual({ heroImageUrl: 'https://x/imagen-nueva.png' })
    expect(h.subidas).toBe(1)
    await waitFor(() => expect(screen.queryByText('edit.helpers.heroPending')).toBeNull())
  })

  it('🔴 el SERVIDOR rechaza el logo: el recorte se queda y el reintento no vuelve a subir el archivo', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"]:not([accept])') as HTMLInputElement, archivo('logo.png'))
    h.put.mockImplementationOnce(async () => {
      throw Object.assign(new Error('Service Unavailable'), { response: { status: 503, data: {} } })
    })
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveLogo' }))
    await waitFor(() => expect(h.subidaLista).not.toBeNull())
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    const guardarLogo = await screen.findByRole('button', { name: 'edit.actions.saveLogo' })
    await waitFor(() => expect(guardarLogo).toBeEnabled())
    await userEvent.click(guardarLogo)
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toEqual({ logo: 'https://x/imagen-nueva.png' })
    expect(h.subidas).toBe(1)
    await waitFor(() => expect(screen.getByAltText('edit.logoAlt')).toHaveAttribute('src', 'https://x/imagen-nueva.png'))
  })

  // Codex r23 #1: guardar la portada por liga quita la vista previa del archivo que se había elegido antes.
  it('🔴 con una foto en vista previa, guardar una liga pegada quita la vista previa y se ve la liga guardada', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    expect(await screen.findByText('edit.helpers.heroPending')).toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg'), 'https://x/liga.png')
    await userEvent.click(screen.getByRole('button', { name: 'edit.actions.saveUrl' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toEqual({ heroImageUrl: 'https://x/liga.png' })
    await waitFor(() => expect(screen.queryByText('edit.helpers.heroPending')).toBeNull())
    await waitFor(() => expect(container.querySelector('img[src="https://x/liga.png"]')).not.toBeNull())
    expect(h.subidas).toBe(0)
  })

  // Codex r22 #2: si una imagen cancela la relectura de «Guardar», la siguiente lectura igual pone la ficha como el SERVIDOR.
  it('🔴 borrar la latitud, guardar y eliminar el logo antes de releer: la latitud vuelve a la guardada y «Guardar» se apaga', async () => {
    h.latitud = 19.4
    h.logo = 'https://x/logo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    const latitud = screen.getByRole('spinbutton', { name: 'edit.labels.latitude' }) as HTMLInputElement
    await waitFor(() => expect(latitud.value).toBe('19.4'))
    await userEvent.clear(latitud)
    h.lecturaEnEspera = true // la relectura de «Guardar» no llega…
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(h.soltarLectura).not.toBeNull())
    h.lecturaEnEspera = false // …y la de la imagen sí
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.removeLogo.confirm' }))
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByAltText('edit.logoAlt')).toBeNull())
    await waitFor(() => expect(latitud.value).toBe('19.4'))
    await waitFor(() => expect(h.acciones!.isDirty).toBe(false))
  })

  // Codex r24 #1: si se pierde la respuesta de la liga, la foto elegida aparte (que nunca se mandó) se queda.
  it('🔴 con una foto en vista previa, si se pierde la respuesta de la liga, la foto se queda', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    expect(await screen.findByText('edit.helpers.heroPending')).toBeInTheDocument()
    const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg') as HTMLInputElement
    await userEvent.type(liga, 'https://x/liga.png')
    h.put.mockImplementationOnce(async () => {
      throw new Error('Network Error')
    })
    await userEvent.click(screen.getByRole('button', { name: 'edit.actions.saveUrl' }))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect(screen.getByText('edit.helpers.heroPending')).toBeInTheDocument()
    await waitFor(() => expect(liga.value).toBe(''))
  })

  // Codex r24 #2: el aviso de liga inválida se va cuando la portada se guarda por archivo y el campo se vacía.
  it('🔴 liga inválida y luego guardar la portada por archivo: el aviso de liga inválida se va', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.type(screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg'), 'no-es-liga')
    await userEvent.click(screen.getByRole('button', { name: 'edit.actions.saveUrl' }))
    expect(await screen.findByText('edit.errors.heroUrlInvalid')).toBeInTheDocument()
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('portada.png'))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveHero' }))
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByText('edit.errors.heroUrlInvalid')).toBeNull())
  })

  // Codex r24 #3: tras «Cancelar» el recorte, otro archivo se sube aunque se parezca al anterior.
  it('🔴 logo rechazado, «Cancelar» y otro archivo: se sube el nuevo (no se reusa el anterior)', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    const elegir = () =>
      userEvent.upload(container.querySelector('input[type="file"]:not([accept])') as HTMLInputElement, archivo('logo.png'))
    await elegir()
    h.put.mockImplementationOnce(async () => {
      throw Object.assign(new Error('Service Unavailable'), { response: { status: 503, data: {} } })
    })
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveLogo' }))
    await waitFor(() => expect(h.subidaLista).not.toBeNull())
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    await userEvent.click(await screen.findByRole('button', { name: 'addDialog.upload.cancel' }))
    await elegir()
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveLogo' }))
    await waitFor(() => expect(h.subidas).toBe(2))
  })

  // Codex r20 #4: si le quitan el permiso con la ventana abierta, el botón de confirmar se apaga.
  it('🔴 sin el permiso, con la ventana de «Quitar» abierta, confirmar va apagado y no manda nada', async () => {
    h.logo = 'https://x/logo.png'
    const { qc } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    const confirmar = await screen.findByRole('button', { name: 'edit.removeLogo.confirm' })
    h.permisos = ['venues:read'] // el DUEÑO le quita la casilla y el panel vuelve a pintar (aquí, porque la ficha se relee con otro dato)
    h.sitio = 'https://otro.mx'
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['get-venue-data', 'v1'] })
    })
    await waitFor(() => expect(confirmar).toBeDisabled())
    expect(h.put).not.toHaveBeenCalled()
  })

  it('🔴 si la liga de la imagen no llega, sale el error, no se manda nada y se puede volver a intentar', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    h.urlFalla = true
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo('p.png'))
    await userEvent.click(await screen.findByRole('button', { name: 'edit.actions.saveHero' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'edit.actions.saving' })).toBeDisabled())
    await act(async () => h.subidaLista!())
    // La vista previa se queda para volver a intentar.
    await waitFor(() => expect(screen.getByRole('button', { name: 'edit.actions.saveHero' })).toBeEnabled())
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }))
    expect(h.put).not.toHaveBeenCalled()
  })

  it('🔴 una portada vieja con liga inválida (campo apagado) no frena al ADMIN sin la casilla (Codex r4 #3)', async () => {
    h.portada = 'portada-sin-https.png'
    try {
      const correo = await abrir(['venues:read', 'venues:manage'])
      await userEvent.clear(correo)
      await userEvent.type(correo, 'admin@correo.mx')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(cuerpo(0)).toEqual({ email: 'admin@correo.mx' })
    } finally {
      h.portada = ''
    }
  })

  it('sin la casilla: sólo lectura, como antes para quien no era ADMIN', async () => {
    await abrir(['venues:read'])
    expect(h.acciones!.canEdit).toBe(false)
    expect(screen.getByText('edit.readOnly')).toBeInTheDocument()
  })
})
