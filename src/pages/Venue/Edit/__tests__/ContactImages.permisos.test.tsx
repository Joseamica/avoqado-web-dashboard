/**
 * hz:a3cf9914:D31 (hz:b82ca1b7:D3, Codex r1 #1 y #3): «Contacto e imágenes» decide por permiso, como su ruta. Teléfono, sitio, logo,
 * portada y colores son «Editar datos de la sucursal»; el correo es de ADMIN o DUEÑO (ahí llegan los avisos del plan). Y manda sólo lo
 * que cambió: no reenvía lo que otra persona pudo guardar mientras tanto.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ContactImages from '../ContactImages'

const h = vi.hoisted(() => ({
  acciones: null as null | { onSave: () => void; onCancel: () => void; canEdit: boolean; isBusy?: boolean },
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
})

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
    expect(h.put.mock.calls[0][1]).toEqual({ phone: '5599998888' })
  })

  // Codex r5 #3 y r12 #4: tras guardar, la comparación parte de lo que el SERVIDOR tiene. Antes, regresar un dato al de antes se
  // comparaba con la lectura vieja, no mandaba nada y decía «actualizado». Ahora la ficha se apaga hasta releer (r13).
  it('🔴 regresar un dato al de antes después de guardar sí se guarda', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const tel = screen.getByLabelText('telefono') as HTMLInputElement
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.lecturaEnEspera = true
    h.put.mockImplementationOnce(async () => {
      h.telefono = '5599998888' // el SERVIDOR lo guardó
      return { data: {} }
    })
    h.acciones!.onSave()
    await waitFor(() => expect(h.soltarLectura).not.toBeNull())
    expect(tel).toBeDisabled()
    h.lecturaEnEspera = false
    await act(async () => h.soltarLectura!())
    await waitFor(() => expect(tel).toBeEnabled())
    await userEvent.clear(tel)
    await userEvent.type(tel, '5512345678')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(h.put.mock.calls[1][1]).toEqual({ phone: '5512345678' })
  })

  // Codex r13 #1 y #3 (ajuste del rumbo D): desde «Guardar» hasta que termina de releer, la ficha va apagada: nada de lo que se
  // escriba o se regrese a medio guardado lo pisa la respuesta ni la relectura. Al terminar se prende con lo guardado.
  it('🔴 desde «Guardar» hasta que termina de releer la ficha va apagada; luego se prende con lo guardado', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    let soltar: (v: { data: object }) => void = () => undefined
    h.put.mockImplementationOnce(() => new Promise(r => (soltar = r)))
    const tel = screen.getByLabelText('telefono') as HTMLInputElement
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    const sitio = screen.getByPlaceholderText('edit.placeholders.website') as HTMLInputElement
    await waitFor(() => expect(sitio).toBeDisabled())
    h.lecturaEnEspera = true
    h.telefono = '5599998888' // la relectura trae lo guardado
    await act(async () => soltar({ data: {} }))
    await waitFor(() => expect(h.soltarLectura).not.toBeNull())
    expect(sitio).toBeDisabled()
    expect(h.acciones!.isBusy).toBe(true)
    h.lecturaEnEspera = false
    await act(async () => h.soltarLectura!())
    await waitFor(() => expect(sitio).toBeEnabled())
    expect(h.acciones!.isBusy).toBe(false)
    expect(tel.value).toBe('5599998888')
  })

  // Codex r12 #3: sin red, el guardado falla al momento (no queda «Guardando…» en pausa) y la ficha se libera sin esperar la relectura.
  it('🔴 sin red: el guardado falla al momento y la ficha no se queda apagada', async () => {
    await abrir(['venues:read', 'venues:edit-info'])
    const tel = screen.getByLabelText('telefono') as HTMLInputElement
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.put.mockImplementationOnce(async () => {
      throw new Error('Network Error')
    })
    onlineManager.setOnline(false)
    try {
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(tel).toBeEnabled())
      expect(h.acciones!.isBusy).toBe(false)
      expect(tel.value).toBe('5599998888')
    } finally {
      onlineManager.setOnline(true)
    }
  })

  // Codex r12 #1: tras una respuesta perdida, la relectura ya no deja pegada la marca de «editado». Antes, el sitio que el GERENTE ya
  // había guardado seguía en pantalla aunque el DUEÑO lo cambiara después, y un teléfono nuevo lo volvía a mandar y pisaba el del DUEÑO.
  it('🔴 respuesta perdida al guardar el sitio y luego el DUEÑO lo cambia: se ve el del DUEÑO y un teléfono nuevo no lo pisa', async () => {
    const { qc } = await abrirConContenedor(['venues:read', 'venues:edit-info'])
    const sitio = screen.getByPlaceholderText('edit.placeholders.website') as HTMLInputElement
    await userEvent.type(sitio, 'https://gerente.mx')
    h.put.mockImplementationOnce(async () => {
      h.sitio = 'https://gerente.mx' // el SERVIDOR sí lo guardó
      throw new Error('Network Error') // y la respuesta no llegó
    })
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 100))
    h.sitio = 'https://dueno.mx' // el DUEÑO lo cambia en otra sesión
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['get-venue-data', 'v1'] })
    })
    await waitFor(() => expect(sitio.value).toBe('https://dueno.mx'))
    const tel = screen.getByLabelText('telefono')
    await userEvent.clear(tel)
    await userEvent.type(tel, '5599998888')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    expect(h.put.mock.calls[1][1]).toEqual({ phone: '5599998888' })
  })

  // Codex r11 #3 y r13 #4: si el guardado termina sin respuesta, la pantalla vuelve a leer y, mientras lee, «Cancelar» va apagado:
  // al terminar, «Cancelar» regresa a lo que de verdad quedó (el logo que el SERVIDOR ya quitó no vuelve).
  it('🔴 respuesta perdida al quitar el logo: «Cancelar» espera a la relectura y no trae de vuelta el logo quitado', async () => {
    h.logo = 'https://x/logo.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      h.lecturaEnEspera = true
      h.put.mockImplementationOnce(async () => {
        h.logo = '' // el SERVIDOR sí lo guardó
        throw new Error('Network Error') // y la respuesta no llegó
      })
      await userEvent.click(screen.getByRole('button', { name: 'remove' }))
      h.acciones!.onSave()
      await waitFor(() => expect(h.soltarLectura).not.toBeNull())
      expect(h.acciones!.isBusy).toBe(true)
      h.lecturaEnEspera = false
      await act(async () => h.soltarLectura!())
      await waitFor(() => expect(h.acciones!.isBusy).toBe(false))
      await act(async () => h.acciones!.onCancel())
      expect(screen.queryByAltText('edit.logoAlt')).toBeNull()
    } finally {
      h.logo = ''
    }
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
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      const sitio = screen.getByPlaceholderText('edit.placeholders.website')
      await userEvent.type(sitio, 'https://mi-sucursal.mx')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(h.put.mock.calls[0][1]).toEqual({ website: 'https://mi-sucursal.mx' })
    } finally {
      h.telefono = '5512345678'
    }
  })

  // Codex r8 #1: «Quitar» el logo se apaga mientras hay un guardado en camino (así nunca se cruzan dos guardados del logo).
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
  // sale junto con «Guardar», como la portada: no hay un segundo guardado que se cruce con otro ni que borre lo que se escribía.
  it('🔴 «Quitar» el logo no guarda nada solo: sale con «Guardar», junto con lo demás que cambió', async () => {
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
      expect(h.put.mock.calls[0][1]).toEqual({ phone: '5599998888', logo: '' })
    } finally {
      h.logo = ''
    }
  })

  // Codex r10 #1: tras guardar, «Cancelar» regresa a lo que se acaba de guardar (no a la lectura de antes, que traería de vuelta el logo
  // quitado y lo reenviaría con el siguiente guardado). Mientras relee, «Cancelar» va apagado (r13).
  it('🔴 quitar el logo, guardar y «Cancelar»: el logo no vuelve ni se reenvía', async () => {
    h.logo = 'https://x/logo.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      h.lecturaEnEspera = true
      h.put.mockImplementationOnce(async () => {
        h.logo = ''
        return { data: {} }
      })
      await userEvent.click(screen.getByRole('button', { name: 'remove' }))
      h.acciones!.onSave()
      await waitFor(() => expect(h.soltarLectura).not.toBeNull())
      expect(h.acciones!.isBusy).toBe(true)
      h.lecturaEnEspera = false
      await act(async () => h.soltarLectura!())
      await waitFor(() => expect(h.acciones!.isBusy).toBe(false))
      await act(async () => h.acciones!.onCancel())
      expect(screen.queryByAltText('edit.logoAlt')).toBeNull()
      const tel = screen.getByLabelText('telefono')
      await userEvent.clear(tel)
      await userEvent.type(tel, '5599998888')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
      expect(h.put.mock.calls[1][1]).toEqual({ phone: '5599998888' })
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
      expect(h.put.mock.calls[0][1]).toEqual({ website: 'https://mi-sucursal.mx' })
    } finally {
      h.correo = 'sucursal@correo.mx'
    }
  })

  it('🔴 un ADMIN que sólo cambia el correo manda sólo el correo (no reenvía teléfono ni colores)', async () => {
    const correo = await abrir(['venues:read', 'venues:edit-info', 'venues:manage'])
    expect(correo).not.toBeDisabled()
    await userEvent.clear(correo)
    await userEvent.type(correo, 'nuevo@correo.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(h.put.mock.calls[0][1]).toEqual({ email: 'nuevo@correo.mx' })
  })

  it('🔴 un ADMIN al que le quitaron la casilla sigue cambiando el correo; lo demás va apagado y dice por qué (Codex r2 #4)', async () => {
    const correo = await abrir(['venues:read', 'venues:manage'])
    expect(correo).not.toBeDisabled()
    expect(screen.getByLabelText('telefono')).toBeDisabled()
    expect(screen.getByText('edit.needDataPermissionContact')).toBeInTheDocument()
    expect(h.acciones!.canEdit).toBe(true)
    await userEvent.clear(correo)
    await userEvent.type(correo, 'admin@correo.mx')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(h.put.mock.calls[0][1]).toEqual({ email: 'admin@correo.mx' })
  })

  it('🔴 sin teléfono guardado, el ADMIN sin la casilla igual cambia el correo (el teléfono apagado no lo traba) (Codex r3 #4)', async () => {
    h.telefono = null
    try {
      const correo = await abrir(['venues:read', 'venues:manage'])
      await userEvent.clear(correo)
      await userEvent.type(correo, 'admin@correo.mx')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(h.put.mock.calls[0][1]).toEqual({ email: 'admin@correo.mx' })
    } finally {
      h.telefono = '5512345678'
    }
  })

  // Codex r7 #2: la portada vieja con liga inválida tampoco frena a quien SÍ puede editarla, si no la toca.
  it('🔴 una portada vieja con liga inválida no frena al GERENTE con la casilla que sólo cambia el sitio web', async () => {
    h.portada = 'portada-sin-https.png'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      await userEvent.type(screen.getByPlaceholderText('edit.placeholders.website'), 'https://mi-sucursal.mx')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(h.put.mock.calls[0][1]).toEqual({ website: 'https://mi-sucursal.mx' })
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
      expect(h.put.mock.calls[0][1]).toEqual({ email: 'admin@correo.mx' })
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
