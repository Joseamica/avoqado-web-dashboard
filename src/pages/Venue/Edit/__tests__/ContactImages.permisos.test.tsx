/**
 * hz:a3cf9914:D31 (hz:b82ca1b7:D3, Codex r1 #1 y #3): «Contacto e imágenes» decide por permiso, como su ruta. Teléfono, sitio, logo,
 * portada y colores son «Editar datos de la sucursal»; el correo es de ADMIN o DUEÑO (ahí llegan los avisos del plan). «Guardar» manda la
 * ficha como en develop, pero sólo lo que la persona puede editar (parada tras Codex r14); el logo y la portada, sólo si cambiaron.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
  lecturaColgada: false,
  lecturaEnEspera: false,
  soltarLectura: null as null | (() => void),
  urlFalla: false,
  put: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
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
  return {
    data: {
      id: 'v1',
      phone: h.telefono,
      email: h.correo,
      website: h.sitio,
      logo: h.logo,
      heroImageUrl: h.portada,
      primaryColor: '#111111',
    },
  }
}
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-sucursal' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('../../VenueEditLayout', () => ({
  useVenueEditActions: () => ({ setActions: (a: NonNullable<typeof h.acciones>) => (h.acciones = a) }),
}))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))
vi.mock('firebase/storage', () => ({
  getDownloadURL: async () => {
    if (h.urlFalla) throw new Error('sin liga')
    return 'https://x/portada-nueva.png'
  },
  ref: () => ({}),
  // La subida termina cuando la prueba llama a `h.subidaLista`.
  uploadBytesResumable: () => ({
    snapshot: { ref: {} },
    on: (_e: string, _p: unknown, _error: unknown, listo: () => void) => (h.subidaLista = listo),
  }),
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

beforeEach(() => {
  h.put.mockClear()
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

  // Codex r15 #2: una imagen con valor viaja siempre (como en develop); sólo una vacía viaja si se quitó aquí. Antes, tras una respuesta
  // perdida, regresar la portada a la liga anterior no la mandaba (coincidía con la primera lectura) y decía «actualizada».
  it('🔴 respuesta perdida al cambiar la portada: regresarla a la anterior sí se guarda', async () => {
    h.portada = 'https://x/a.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg')
      await userEvent.clear(liga)
      await userEvent.type(liga, 'https://x/b.png')
      h.put.mockImplementationOnce(async () => {
        h.portada = 'https://x/b.png' // el SERVIDOR sí la guardó
        throw new Error('Network Error') // y la respuesta no llegó
      })
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r, 50))
      await userEvent.clear(liga)
      await userEvent.type(liga, 'https://x/a.png')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).toMatchObject({ heroImageUrl: 'https://x/a.png' })
    } finally {
      h.portada = ''
    }
  })

  // Codex r15 #3: el logo que se quitó (o subió) y aún no se guarda no se pierde si la ficha se relee porque otra persona cambió otra cosa.
  it('🔴 un logo quitado sin guardar sigue quitado aunque la ficha se relea; «Guardar» lo manda', async () => {
    h.logo = 'https://x/logo.png'
    try {
      const { qc } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
      await userEvent.click(screen.getByRole('button', { name: 'remove' }))
      expect(screen.queryByAltText('edit.logoAlt')).toBeNull()
      h.telefono = '5500000000' // el DUEÑO corrige el teléfono en otra sesión
      await act(async () => {
        await qc.invalidateQueries({ queryKey: ['get-venue-data', 'v1'] })
      })
      await waitFor(() => expect((screen.getByLabelText('telefono') as HTMLInputElement).value).toBe('5500000000'))
      expect(screen.queryByAltText('edit.logoAlt')).toBeNull()
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
      expect(cuerpo(0)).toMatchObject({ logo: '', phone: '5500000000' })
    } finally {
      h.logo = ''
    }
  })

  // Codex r16 #1 y r18 #1: tras guardar la primera portada, sus botones esperan a la relectura; después, «Quitar» prende «Guardar» y el
  // siguiente guardado la quita.
  it('🔴 guardar la primera portada: «Quitar» espera a la relectura y después sí la quita', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg')
    await userEvent.type(liga, 'https://x/h.png')
    h.put.mockImplementationOnce(async () => {
      h.portada = 'https://x/h.png'
      return { data: {} }
    })
    h.lecturaEnEspera = true
    h.acciones!.onSave()
    await waitFor(() => expect(h.soltarLectura).not.toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'remove' })).toBeDisabled())
    expect(liga).toBeDisabled()
    h.lecturaEnEspera = false
    await act(async () => h.soltarLectura!())
    await waitFor(() => expect(screen.getByRole('button', { name: 'remove' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    await waitFor(() => expect(h.acciones!.isDirty).toBe(true))
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ heroImageUrl: null })
  })

  // Codex r18 #2: si la relectura trae lo mismo que la ficha leyó al abrir (el DUEÑO quitó la portada que se acababa de guardar), la portada
  // se pone como la tiene el SERVIDOR y el siguiente guardado no la vuelve a publicar.
  it('🔴 relectura idéntica a la primera: la portada queda como en el SERVIDOR y no se vuelve a publicar', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg') as HTMLInputElement
    await userEvent.type(liga, 'https://x/h.png')
    h.put.mockImplementationOnce(async () => {
      h.portada = '' // se guardó, pero el DUEÑO la quitó antes de la relectura: la ficha vuelve a ser la de antes
      return { data: {} }
    })
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(liga.value).toBe(''))
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).not.toHaveProperty('heroImageUrl')
  })

  // Codex r16 #2: la portada que esta ficha ya guardó no queda «pendiente»: si el DUEÑO pone otra antes de la relectura, la ficha muestra la
  // del DUEÑO y el siguiente guardado no regresa la suya.
  it('🔴 la portada guardada aquí no pisa la que el DUEÑO puso después', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg') as HTMLInputElement
    await userEvent.type(liga, 'https://x/h1.png')
    h.put.mockImplementationOnce(async () => {
      h.portada = 'https://x/h1.png'
      return { data: {} }
    })
    h.lecturaEnEspera = true
    h.acciones!.onSave()
    await waitFor(() => expect(h.soltarLectura).not.toBeNull())
    h.portada = 'https://x/h2-del-dueno.png' // el DUEÑO la cambia antes de que llegue la relectura
    h.lecturaEnEspera = false
    await act(async () => h.soltarLectura!())
    await waitFor(() => expect(liga.value).toBe('https://x/h2-del-dueno.png'))
    await userEvent.type(screen.getByPlaceholderText('edit.placeholders.website'), 'https://mi-sucursal.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ heroImageUrl: 'https://x/h2-del-dueno.png' })
  })

  // Codex r17 #1: lo mismo con el LOGO (que no es un campo registrado del formulario): quitarlo y guardar lo marca como guardado; si el
  // DUEÑO pone otro antes de la relectura, la ficha muestra el del DUEÑO y el siguiente guardado no lo quita.
  it('🔴 el logo quitado y guardado aquí no borra el que el DUEÑO puso después', async () => {
    h.logo = 'https://x/logo-viejo.png'
    await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.click(screen.getByRole('button', { name: 'remove' }))
    h.put.mockImplementationOnce(async () => {
      h.logo = ''
      return { data: {} }
    })
    h.lecturaEnEspera = true
    h.acciones!.onSave()
    await waitFor(() => expect(h.soltarLectura).not.toBeNull())
    expect(cuerpo(0)).toMatchObject({ logo: '' })
    h.logo = 'https://x/logo-del-dueno.png' // el DUEÑO sube otro antes de que llegue la relectura
    h.lecturaEnEspera = false
    await act(async () => h.soltarLectura!())
    await waitFor(() => expect(screen.getByAltText('edit.logoAlt')).toBeInTheDocument())
    await userEvent.type(screen.getByPlaceholderText('edit.placeholders.website'), 'https://mi-sucursal.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ logo: 'https://x/logo-del-dueno.png' })
  })

  // Codex r17 #2 y r18: mientras guarda (y relee), los controles de la portada esperan: nada que el 200 o la relectura deshagan.
  it('🔴 mientras otro dato se guarda, «Quitar» la portada va apagado', async () => {
    h.portada = 'https://x/h.png'
    await abrir(['venues:read', 'venues:edit-info'])
    let soltar: (v: { data: object }) => void = () => undefined
    h.put.mockImplementationOnce(() => new Promise(r => (soltar = r)))
    await userEvent.type(screen.getByPlaceholderText('edit.placeholders.website'), 'https://mi-sucursal.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'remove' })).toBeDisabled())
    await act(async () => soltar({ data: {} }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'remove' })).toBeEnabled())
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

  // Codex r11 #2: si la imagen sube pero su liga no llega, «Guardar» y «Cancelar» no se quedan apagados.
  it('🔴 si la liga de la portada no llega, «Guardar» y «Cancelar» vuelven a prenderse', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    h.urlFalla = true
    const archivo = new File(['x'], 'p.png', { type: 'image/png' })
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo)
    await waitFor(() => expect(h.acciones!.isBusy).toBe(true))
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.acciones!.isBusy).toBe(false))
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

  // Codex r8 #1: «Quitar» el logo se apaga mientras hay un guardado en camino.
  it('🔴 «Quitar» el logo se apaga mientras un guardado sigue en camino', async () => {
    h.logo = 'https://x/logo.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      let soltar: (v: { data: object }) => void = () => undefined
      h.put.mockImplementationOnce(() => new Promise(r => (soltar = r)))
      const tel = screen.getByLabelText('telefono')
      await userEvent.clear(tel)
      await userEvent.type(tel, '5599998888')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
      const quitar = screen.getByRole('button', { name: 'remove' })
      await waitFor(() => expect(quitar).toBeDisabled())
      soltar({ data: {} })
      await waitFor(() => expect(quitar).toBeEnabled())
    } finally {
      h.logo = ''
    }
  })

  // Rumbo C tras la parada de r9 (founder, 14-dic): el logo ya no se guarda solo. «Quitar» (o subir) sólo cambia el formulario y todo
  // sale junto con «Guardar», como la portada.
  it('🔴 «Quitar» el logo no guarda nada solo: sale con «Guardar», junto con lo demás', async () => {
    h.logo = 'https://x/logo.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      await userEvent.click(screen.getByRole('button', { name: 'remove' }))
      const tel = screen.getByLabelText('telefono')
      await userEvent.clear(tel)
      await userEvent.type(tel, '5599998888')
      await new Promise(r => setTimeout(r, 50))
      expect(h.put).not.toHaveBeenCalled()
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
      expect(cuerpo(0)).toMatchObject({ phone: '5599998888', logo: '' })
    } finally {
      h.logo = ''
    }
  })

  // Codex r10 #1: tras guardar y releer, «Cancelar» no trae de vuelta el logo quitado ni el siguiente guardado lo reenvía.
  it('🔴 quitar el logo, guardar y «Cancelar»: el logo no vuelve ni se reenvía', async () => {
    h.logo = 'https://x/logo.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      h.put.mockImplementationOnce(async () => {
        h.logo = '' // el SERVIDOR lo quitó; la relectura lo trae
        return { data: {} }
      })
      await userEvent.click(screen.getByRole('button', { name: 'remove' }))
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r, 100))
      await act(async () => h.acciones!.onCancel())
      expect(screen.queryByAltText('edit.logoAlt')).toBeNull()
      const tel = screen.getByLabelText('telefono')
      await userEvent.clear(tel)
      await userEvent.type(tel, '5599998888')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).not.toHaveProperty('logo')
    } finally {
      h.logo = ''
    }
  })

  // Codex r10 #2: mientras sube una imagen, «Guardar» y «Cancelar» se apagan: no se guarda a medias ni reaparece después de cancelar.
  it('🔴 mientras sube la portada, «Guardar» y «Cancelar» van apagados', async () => {
    const { container } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    const archivo = new File(['x'], 'portada.png', { type: 'image/png' })
    await userEvent.upload(container.querySelector('input[type="file"][accept]') as HTMLInputElement, archivo)
    await waitFor(() => expect(h.acciones!.isBusy).toBe(true))
    await act(async () => h.subidaLista!())
    await waitFor(() => expect(h.acciones!.isBusy).toBe(false))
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

  // Codex r7 #2: la portada vieja con liga inválida tampoco frena a quien SÍ puede editarla, si no la toca (y no viaja).
  it('🔴 una portada vieja con liga inválida no frena al GERENTE con la casilla que sólo cambia el sitio web', async () => {
    h.portada = 'portada-sin-https.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      await userEvent.type(screen.getByPlaceholderText('edit.placeholders.website'), 'https://mi-sucursal.mx')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      // La liga vieja viaja tal cual (como en develop) y el SERVIDOR la ve igual a la guardada: no la cambia.
      expect(cuerpo(0)).toMatchObject({ website: 'https://mi-sucursal.mx', heroImageUrl: 'portada-sin-https.png' })
    } finally {
      h.portada = ''
    }
  })

  it('una liga de portada NUEVA inválida sí se rechaza y no se manda nada', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const liga = screen.getByPlaceholderText('https://cdn.tu-marca.com/hero.jpg')
    await userEvent.type(liga, 'no-es-liga')
    h.acciones!.onSave()
    expect(await screen.findByText('Debe ser una URL válida (https://…)')).toBeInTheDocument()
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
