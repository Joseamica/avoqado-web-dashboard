// hz:f32fb920:D6: «Editar sucursal» guarda los datos de la sucursal en PUT /venues/:id, que pide venues:manage, y los ajustes
// operativos en PUT /venues/:id/settings, que pide venues:update. Cada parte de la pantalla se habilita con el permiso de SU ruta:
// antes todo pedía venues:update y un puesto con sólo ese permiso veía «Guardar» y recibía 403.
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import BasicInfo from '../BasicInfo'

// hz:eb913fed:D3: cada aviso de TanStack deja la pantalla ya asentada (el porqué, en BasicInfo.regresarTrasGuardar.test.tsx).
notifyManager.setNotifyFunction(avisar => void act(() => avisar()))

const h = vi.hoisted(() => ({
  acciones: null as null | { onSave: () => void; canEdit: boolean },
  permisos: [] as string[],
  role: 'MANAGER' as string,
  cp: '77500' as string,
  nombre: 'Smoke Shop' as string,
  kyc: null as null | string,
  put: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
  toast: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({
  default: {
    get: async () => ({
      data: {
        id: 'v1',
        name: h.nombre,
        address: 'Centro',
        city: 'Cancún',
        state: 'Quintana Roo',
        country: 'MX',
        zipCode: h.cp,
        type: 'RETAIL_STORE',
        timezone: 'America/Cancun',
        currency: 'MXN',
        // Como las manda la ficha: texto (Codex r2 #5).
        latitude: '21.16190000',
        longitude: '-86.85150000',
        kycStatus: h.kyc,
        kycRejectionReason: h.kyc ? 'Falta el INE' : null,
        settings: {},
      },
    }),
    put: h.put,
    post: async () => ({ data: {} }),
    patch: async () => ({ data: {} }),
  },
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'cancun', fullBasePath: '/venues/cancun' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p), role: h.role }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Cancun' } }) }))
vi.mock('../../VenueEditLayout', () => ({
  useVenueEditActions: () => ({ setActions: (a: { onSave: () => void; canEdit: boolean }) => (h.acciones = a) }),
}))
vi.mock('@/components/address-autocomplete', () => ({ AddressAutocomplete: () => null }))
vi.mock('@/components/timezone-combobox', () => ({
  TimezoneCombobox: ({ onValueChange }: { onValueChange: (v: string) => void }) => (
    <button type="button" onClick={() => onValueChange('America/Tijuana')}>
      zona-tijuana
    </button>
  ),
}))
// El Select de Radix no se abre en jsdom: cada opción es un botón «opcion-<valor>» que elige ese valor (para el papel de la sucursal).
vi.mock('@/components/ui/select', async () => {
  const React = await import('react')
  const Elegir = React.createContext<(v: string) => void>(() => {})
  const Pasa = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Select: ({ onValueChange, children }: { onValueChange?: (v: string) => void; children?: React.ReactNode }) => (
      <Elegir.Provider value={onValueChange ?? (() => {})}>{children}</Elegir.Provider>
    ),
    SelectTrigger: Pasa,
    SelectContent: Pasa,
    SelectValue: () => null,
    SelectItem: ({ value }: { value: string }) => {
      const elegir = React.useContext(Elegir)
      return (
        <button type="button" onClick={() => elegir(value)}>
          {`opcion-${value}`}
        </button>
      )
    },
  }
})
vi.mock('../components/CashReconciliationSetting', () => ({ CashReconciliationSetting: () => null }))
vi.mock('../components/ExchangesSetting', () => ({ ExchangesSetting: () => null, StoreCreditSetting: () => null }))
vi.mock('../components/ManagerPinOverrideSetting', () => ({ ManagerPinOverrideSetting: () => null }))
vi.mock('../components/CorteQueCuadraSetting', () => ({ CorteQueCuadraSetting: () => null }))

async function abrir(permisos: string[]) {
  h.permisos = permisos
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <BasicInfo />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return screen.findByPlaceholderText('edit.placeholders.name')
}

const bloqueDe = (el: HTMLElement) => el.closest('fieldset') as HTMLFieldSetElement

describe('Editar sucursal: cada parte pide el permiso de su ruta (D6)', () => {
  it('con sólo venues:update: los datos de la sucursal quedan de lectura y sin «Guardar»; los ajustes operativos sí se cambian', async () => {
    const nombre = await abrir(['venues:read', 'venues:update'])
    expect(bloqueDe(nombre).disabled).toBe(true)
    expect(h.acciones!.canEdit).toBe(false)
    expect(screen.getByText('edit.readOnly')).toBeTruthy()
    expect(bloqueDe(screen.getByText('edit.operations.shiftsTitle')).disabled).toBe(false)
  })

  it('con sólo venues:manage: guarda giro, ventas y zona horaria; el nombre pide «Editar datos de la sucursal» (D31)', async () => {
    const nombre = await abrir(['venues:read', 'venues:manage'])
    expect(bloqueDe(nombre).disabled).toBe(true)
    expect(bloqueDe(screen.getByText('zona-tijuana')).disabled).toBe(false)
    expect(h.acciones!.canEdit).toBe(true)
    expect(screen.getByText('edit.needDataPermission')).toBeTruthy()
    expect(bloqueDe(screen.getByText('edit.operations.shiftsTitle')).disabled).toBe(true)
  })

  // hz:a3cf9914:D31 (hz:b82ca1b7:D3, founder «A»): la casilla «Editar datos de la sucursal», como Square.
  it('🔴 con sólo «Editar datos de la sucursal» (un GERENTE): nombre y dirección se editan; giro, ventas y zona horaria no', async () => {
    const nombre = await abrir(['venues:read', 'venues:edit-info'])
    expect(bloqueDe(nombre).disabled).toBe(false)
    expect(bloqueDe(screen.getByText('zona-tijuana')).disabled).toBe(true)
    expect(bloqueDe(screen.getByText('opcion-CEDIS')).disabled).toBe(true)
    expect(h.acciones!.canEdit).toBe(true)
    expect(screen.getByText('edit.onlyDataEditable')).toBeTruthy()
    // Borrar y suspender siguen siendo de venues:manage.
    expect(bloqueDe(screen.getByText('edit.dangerZone.title')).disabled).toBe(true)
  })

  // Codex r6 #2: sin «Ver configuración del venue» la ficha no trae los ajustes; pintarlos los mostraría apagados aunque estén prendidos.
  it('🔴 con la casilla y sin «Ver configuración del venue», el bloque de ajustes de operación no sale', async () => {
    await abrir(['venues:edit-info'])
    expect(screen.queryByText('edit.operations.title')).toBeNull()
    cleanup()
    await abrir(['venues:read', 'venues:edit-info'])
    expect(screen.getByText('edit.operations.title')).toBeTruthy()
  })

  // Codex r9 #5: la ficha corta no trae el estado de la sucursal; la «Zona de peligro» lo necesita para saber si ofrece suspender o
  // eliminar, y el GERENTE de todos modos no puede usarla.
  it('🔴 con la casilla y sin «Ver configuración del venue», la «Zona de peligro» no sale', async () => {
    await abrir(['venues:edit-info'])
    expect(screen.queryByText('edit.dangerZone.title')).toBeNull()
    cleanup()
    await abrir(['venues:read', 'venues:edit-info'])
    expect(screen.getByText('edit.dangerZone.title')).toBeTruthy()
  })

  it('🔴 un GERENTE con la casilla guarda sólo el nombre que cambió (el SERVIDOR revisa lo que cambia)', async () => {
    h.put.mockClear()
    const nombre = await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Sucursal Norte')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    // Las coordenadas llegan como texto y no se reenvían: una pestaña vieja no regresa las de antes (Codex r2 #5).
    expect(h.put.mock.calls[0][1]).toEqual({ name: 'Sucursal Norte' })
  })

  // Codex r15 #4: si al ADMIN le quitan «Editar datos de la sucursal» con la ficha abierta, el nombre que dejó escrito ya no viaja (le daría
  // 403 a todo el guardado, también a la zona horaria que sí puede cambiar).
  it('🔴 si le quitan la casilla con la ficha abierta, el nombre escrito no viaja y la zona horaria sí se guarda', async () => {
    h.put.mockClear()
    const nombre = (await abrir(['venues:read', 'venues:edit-info', 'venues:manage'])) as HTMLInputElement
    await waitFor(() => expect(nombre.value).toBe('Smoke Shop'))
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Otro nombre')
    h.permisos = ['venues:read', 'venues:manage'] // el DUEÑO le quita la casilla
    await userEvent.click(screen.getByText('zona-tijuana'))
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(h.put.mock.calls[0][1]).toEqual({ timezone: 'America/Tijuana' })
  })

  // Codex r16 #3: si la zona no se mandó (le quitaron venues:manage con la ficha abierta), no sale «Guardaste otra zona horaria».
  it('🔴 la zona que ya no puede cambiar no viaja ni dispara el aviso de recargar', async () => {
    h.put.mockClear()
    h.toast.mockClear()
    const nombre = (await abrir(['venues:read', 'venues:edit-info', 'venues:manage'])) as HTMLInputElement
    await waitFor(() => expect(nombre.value).toBe('Smoke Shop'))
    await userEvent.click(screen.getByText('zona-tijuana'))
    h.permisos = ['venues:read', 'venues:edit-info'] // el DUEÑO le quita venues:manage
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Otro nombre')
    h.acciones!.onSave()
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    expect(h.put.mock.calls[0][1]).toEqual({ name: 'Otro nombre' })
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.updateSuccess' })))
    expect(h.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.timezoneReloadPending' }))
  })

  it('🔴 sin código postal guardado, el ADMIN sin la casilla igual cambia la zona horaria (Codex r3 #4)', async () => {
    h.put.mockClear()
    h.cp = ''
    try {
      await abrir(['venues:read', 'venues:manage'])
      await userEvent.click(screen.getByText('zona-tijuana'))
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(h.put.mock.calls[0][1]).toEqual({ timezone: 'America/Tijuana' })
    } finally {
      h.cp = '77500'
    }
  })

  // Codex r5 #4: el alta deja dirección y código postal opcionales; corregir el nombre no obliga a inventar un dato que nadie tocó.
  it('🔴 sin código postal guardado, el GERENTE con la casilla guarda el nombre', async () => {
    h.put.mockClear()
    h.cp = ''
    try {
      const nombre = await abrir(['venues:read', 'venues:edit-info'])
      await userEvent.clear(nombre)
      await userEvent.type(nombre, 'Sucursal Norte')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(h.put.mock.calls[0][1]).toEqual({ name: 'Sucursal Norte' })
    } finally {
      h.cp = '77500'
    }
  })

  // Codex r7 #2: el alta acepta nombres de dos letras; corregir otro dato no obliga a cambiar un nombre que nadie tocó.
  it('🔴 con un nombre de dos letras ya guardado, el GERENTE con la casilla guarda la ciudad', async () => {
    h.put.mockClear()
    h.nombre = 'MR'
    try {
      await abrir(['venues:read', 'venues:edit-info'])
      const ciudad = screen.getByPlaceholderText('edit.placeholders.city')
      await userEvent.clear(ciudad)
      await userEvent.type(ciudad, 'Mérida')
      h.acciones!.onSave()
      await waitFor(() => expect(h.put).toHaveBeenCalled())
      expect(h.put.mock.calls[0][1]).toEqual({ city: 'Mérida' })
    } finally {
      h.nombre = 'Smoke Shop'
    }
  })

  it('un nombre NUEVO de menos de 3 letras sí se rechaza y no se manda nada', async () => {
    h.put.mockClear()
    const nombre = await abrir(['venues:read', 'venues:edit-info'])
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'AB')
    h.acciones!.onSave()
    expect(await screen.findByText('edit.validation.nameMin')).toBeTruthy()
    expect(h.put).not.toHaveBeenCalled()
  })

  it('🔴 «Reenviar Documentos» del aviso de KYC rechazado sólo lo ve quien entra a Documentación (Codex r2 #7)', async () => {
    h.kyc = 'REJECTED'
    try {
      h.role = 'MANAGER'
      await abrir(['venues:read', 'venues:edit-info'])
      expect(screen.queryByText('edit.kycRejected.resubmitButton')).toBeNull()
      cleanup()
      h.role = 'ADMIN'
      await abrir(['venues:read', 'venues:edit-info', 'venues:manage'])
      expect(await screen.findByText('edit.kycRejected.resubmitButton')).toBeTruthy()
    } finally {
      h.kyc = null
      h.role = 'MANAGER'
    }
  })

  it('los ajustes operativos van fuera del formulario de la sucursal: un botón suyo («Agregar» un motivo) no la guarda también', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage'])
    expect(nombre.closest('form')).not.toBeNull()
    expect(screen.getByText('edit.operations.shiftsTitle').closest('form')).toBeNull()
    expect(screen.getByText('edit.dangerZone.title').closest('form')).toBeNull()
  })

  it('Enter en un campo de la sucursal no manda nada: no hay botón de envío escondido ni ajeno dentro del formulario (Codex r2 #2)', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage'])
    expect(nombre.closest('form')!.querySelector('button[type="submit"], button:not([type])')).toBeNull()
  })

  it('con todo (dueño y administrador de fábrica): todo se edita, como antes', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage', 'venues:edit-info'])
    expect(bloqueDe(nombre).disabled).toBe(false)
    expect(bloqueDe(screen.getByText('zona-tijuana')).disabled).toBe(false)
    expect(screen.queryByText('edit.onlyDataEditable')).toBeNull()
    expect(screen.queryByText('edit.needDataPermission')).toBeNull()
    expect(h.acciones!.canEdit).toBe(true)
    expect(bloqueDe(screen.getByText('edit.operations.shiftsTitle')).disabled).toBe(false)
  })
})
