/**
 * D15 (grabando los tutoriales, 5-nov-2026): dar de alta un cliente sólo con teléfono fallaba con «Invalid email format»
 * y un aviso titulado «common.error». El formulario mandaba el correo vacío ("") y el SERVIDOR lo leía como un correo mal
 * escrito. Lo mismo al editar a un cliente que sólo tiene teléfono. Un campo vacío no se manda.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import CustomerForm from './CustomerForm'
import type { Customer } from '@/types/customer'

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}))

const mockToast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({
	useToast: () => ({ toast: mockToast }),
}))

const m = vi.hoisted(() => ({ puede: [] as string[] }))
vi.mock('@/hooks/use-access', () => {
	const can = (p: string) => m.puede.includes(p)
	return { useAccess: () => ({ can, canAny: (ps: string[]) => ps.some(can), canAll: (ps: string[]) => ps.every(can) }) }
})

vi.mock('./PrivacyNoticeModal', () => ({
	PrivacyNoticeModal: () => null,
}))

const mockCreate = vi.fn()
const mockUpdate = vi.fn()
const mockCreateGroup = vi.fn()
vi.mock('@/services/customer.service', () => ({
	default: {
		createCustomer: (...a: unknown[]) => mockCreate(...a),
		updateCustomer: (...a: unknown[]) => mockUpdate(...a),
		createCustomerGroup: (...a: unknown[]) => mockCreateGroup(...a),
	},
}))

const aviso = vi.hoisted(() => ({ publicado: null as unknown }))
vi.mock('@/services/marketing.service', () => ({
	default: { getPrivacyNotice: () => Promise.resolve({ notice: aviso.publicado }), updatePrivacyNotice: vi.fn() },
}))

function pintar(customer?: Customer) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
	const ficha = (c?: Customer) => (
		<QueryClientProvider client={client}>
			<CustomerForm venueId="v1" customer={c} groups={[]} onSuccess={vi.fn()} />
		</QueryClientProvider>
	)
	const { rerender } = render(ficha(customer))
	return { llega: (c: Customer) => rerender(ficha(c)) }
}

const escribir = (id: string, valor: string) => {
	const input = document.getElementById(id) as HTMLInputElement
	fireEvent.change(input, { target: { value: valor } })
	fireEvent.blur(input)
}
const enviar = () => fireEvent.submit(document.querySelector('form')!)

const clienteSoloTelefono = {
	id: 'c1',
	firstName: 'Rosa',
	lastName: 'Lirio',
	email: null,
	phone: '5544102263',
	marketingConsent: false,
} as unknown as Customer

describe('D15 · cliente con un dato de contacto vacío', () => {
	beforeEach(() => {
		mockCreate.mockReset().mockResolvedValue({ customer: { id: 'nuevo' } })
		mockUpdate.mockReset().mockResolvedValue({ customer: { id: 'c1' } })
		mockToast.mockReset()
	})

	it('🔴 alta sólo con teléfono: NO manda el correo vacío', async () => {
		pintar()
		escribir('firstName', 'Rosa')
		escribir('lastName', 'Lirio')
		escribir('phone', '5544102263')
		enviar()

		await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
		const enviado = mockCreate.mock.calls[0][1]
		expect('email' in enviado && enviado.email !== undefined).toBe(false)
		expect(enviado.phone).toBe('5544102263')
	})

	it('alta sólo con correo: NO manda el teléfono vacío', async () => {
		pintar()
		escribir('firstName', 'Rosa')
		escribir('lastName', 'Lirio')
		escribir('email', 'rosa@ejemplo.mx')
		enviar()

		await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
		expect(mockCreate.mock.calls[0][1].phone).toBeUndefined()
	})

	describe('editar sin tocar un dato no lo cambia (hz:2d85d6fc:D15)', () => {
		it.each([
			['la lista no dice si aceptó correos', undefined],
			['sí aceptó', true],
		])('🔴 %s: el consentimiento no viaja; antes la daba de baja', async (_, marketingConsent) => {
			pintar({ ...clienteSoloTelefono, marketingConsent } as Customer)
			escribir('lastName', 'Lirio Pérez')
			enviar()

			await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
			expect(mockUpdate.mock.calls[0][2].marketingConsent).toBeUndefined()
		})

		it('🔴 con fecha de nacimiento guardada se lee su fecha y se puede guardar', async () => {
			pintar({ ...clienteSoloTelefono, birthDate: '1990-05-10T00:00:00.000Z' } as Customer)
			expect(document.getElementById('birthDate')).toHaveValue('1990-05-10')
			await waitFor(() => expect(screen.getByRole('button', { name: 'form.buttons.save' })).toBeEnabled())
			escribir('lastName', 'Lirio Pérez')
			enviar()
			await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
			expect(mockUpdate.mock.calls[0][2].birthDate).toBeUndefined()
		})

		it('quitar la fecha la borra; quitar la casilla sí la da de baja', async () => {
			aviso.publicado = { id: 'n1', content: 'texto', contentHash: 'h', language: 'es', createdAt: '2026-01-01' }
			pintar({ ...clienteSoloTelefono, birthDate: '1990-05-10T00:00:00.000Z', marketingConsent: true } as Customer)
			const casilla = screen.getByRole('checkbox', { name: 'form.fields.marketingConsent' })
			await waitFor(() => expect(casilla).toBeEnabled())
			aviso.publicado = null
			escribir('birthDate', '')
			fireEvent.click(casilla)
			enviar()
			await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
			expect(mockUpdate.mock.calls[0][2]).toMatchObject({ birthDate: null, marketingConsent: false })
		})
	})

	it('🔴 editar a una clienta que sólo tiene teléfono: NO manda el correo vacío', async () => {
		pintar(clienteSoloTelefono)
		escribir('lastName', 'Lirio Pérez')
		enviar()

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		const enviado = mockUpdate.mock.calls[0][2]
		expect(enviado.email).toBeUndefined()
		expect(enviado.lastName).toBe('Lirio Pérez')
	})

	it('editar: borrar el correo que el cliente SÍ tenía no se guarda en silencio — se explica en el campo', async () => {
		pintar({ ...clienteSoloTelefono, email: 'rosa@ejemplo.mx' } as Customer)
		escribir('email', '')
		enviar()

		expect(await screen.findByText('form.validation.emailCannotBeCleared')).toBeInTheDocument()
		expect(mockUpdate).not.toHaveBeenCalled()
	})

	it('editar: borrar el teléfono que el cliente SÍ tenía, igual', async () => {
		pintar({ ...clienteSoloTelefono, email: 'rosa@ejemplo.mx' } as Customer)
		escribir('phone', '')
		enviar()

		expect(await screen.findByText('form.validation.phoneCannotBeCleared')).toBeInTheDocument()
		expect(mockUpdate).not.toHaveBeenCalled()
	})

	it('🔴 editar: vaciar el ÚNICO contacto (el teléfono) explica junto al teléfono que no se borra (Codex D15 r1 #1)', async () => {
		pintar(clienteSoloTelefono)
		escribir('phone', '')
		enviar()

		expect(await screen.findByText('form.validation.phoneCannotBeCleared')).toBeInTheDocument()
		expect(mockUpdate).not.toHaveBeenCalled()
	})
})

describe('hz:2d85d6fc:D15 · el primer clic en «Crear Cliente»', () => {
	const teclear = (id: string, value: string) => fireEvent.input(document.getElementById(id)!, { target: { value } })
	beforeEach(() => mockCreate.mockReset().mockResolvedValue({ customer: { id: 'nuevo' } }))

	it('🔴 el botón se prende al escribir el último dato, sin salir del campo', async () => {
		pintar()
		teclear('firstName', 'Rosa')
		teclear('lastName', 'Lirio')
		teclear('phone', '5544102263')

		await waitFor(() => expect(screen.getByRole('button', { name: 'form.buttons.create' })).toBeEnabled())
	})

	it('🔴 al pasar por el correo vacío y escribir el teléfono, ya no pide «un correo o un teléfono»', async () => {
		pintar()
		teclear('firstName', 'Rosa')
		teclear('lastName', 'Lirio')
		fireEvent.blur(document.getElementById('email')!)
		expect(await screen.findByText('form.validation.emailOrPhoneRequired')).toBeInTheDocument()
		teclear('phone', '5544102263')
		await waitFor(() => expect(screen.queryByText('form.validation.emailOrPhoneRequired')).toBeNull())
	})

	it('un correo a medio escribir no se marca mal hasta salir del campo', async () => {
		pintar()
		teclear('email', 'rosa@')
		await new Promise(r => setTimeout(r, 50))
		expect(document.querySelector('.text-destructive')).toBeNull()
		fireEvent.blur(document.getElementById('email')!)
		await waitFor(() => expect(document.querySelector('.text-destructive')).not.toBeNull())
	})
})

it('mientras se guarda el cliente no se abre otra captura encima: su respuesta cerraba las dos (hz:fefe1a4f:D4)', async () => {
	m.puede = ['customer-groups:update']
	mockUpdate.mockReset().mockReturnValue(new Promise(() => {}))
	pintar(clienteSoloTelefono)
	const grupo = screen.getByRole('combobox')
	expect(grupo).toBeEnabled()
	escribir('firstName', 'Rosita')
	enviar()
	await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
	await waitFor(() => expect(grupo).toBeDisabled())
})

describe('editar a un cliente con contacto oculto (hz:e255fb63:D1)', () => {
	const oculto = {
		...clienteSoloTelefono,
		phone: null,
		contactoOculto: { telefono: true, correo: false },
	} as unknown as Customer
	beforeEach(() => {
		mockUpdate.mockReset().mockResolvedValue({ customer: { id: 'c1' } })
		mockToast.mockReset()
	})

	it('🔴 guarda el apellido sin pedir ni mandar el teléfono oculto', async () => {
		pintar(oculto)
		expect(screen.getByLabelText('form.fields.phone')).toBeDisabled()
		expect(screen.getByLabelText('form.fields.phone')).toHaveAccessibleDescription('contactoOculto.telefonoAyuda')
		escribir('lastName', 'Lirio Pérez')
		enviar()

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		expect(mockUpdate.mock.calls[0][2]).toMatchObject({ lastName: 'Lirio Pérez', email: undefined, phone: undefined })
	})

	it('el correo que de verdad falta sí se puede escribir', async () => {
		pintar(oculto)
		expect(screen.getByLabelText('form.fields.email')).toBeEnabled()
		escribir('email', 'rosa@ejemplo.mx')
		enviar()

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		expect(mockUpdate.mock.calls[0][2]).toMatchObject({ email: 'rosa@ejemplo.mx', phone: undefined })
	})

	it('si el SERVIDOR contesta CONTACTO_OCULTO, sale su mensaje', async () => {
		const message = 'Este cliente ya tiene un correo guardado. Pídele a un gerente que lo cambie.'
		mockUpdate.mockRejectedValue({ response: { status: 403, data: { code: 'CONTACTO_OCULTO', message } } })
		pintar(oculto)
		escribir('email', 'rosa@ejemplo.mx')
		enviar()

		await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ description: message })))
	})

	it('sin campos nuevos se ve igual que hoy: los dos campos editables y sin explicación', () => {
		pintar(clienteSoloTelefono)
		expect(screen.getByLabelText('form.fields.phone')).toBeEnabled()
		expect(screen.getByLabelText('form.fields.email')).toBeEnabled()
		expect(screen.queryByText(/contactoOculto/)).not.toBeInTheDocument()
	})
})

describe('el grupo del cliente da rebaja: moverlo pide su permiso (hz:2eb4740a:D14)', () => {
	const empleada = { ...clienteSoloTelefono, customerGroupId: 'g1', customerGroup: { id: 'g1', name: 'Empleados', color: '#22c55e' } } as unknown as Customer
	beforeEach(() => {
		m.puede = ['customer-groups:update']
		mockUpdate.mockReset().mockResolvedValue({ customer: { id: 'c1' } })
	})

	it('🔴 corregir el apellido no manda el grupo: una ficha abierta vieja no regresa a nadie al que ya no está', async () => {
		pintar(empleada)
		escribir('lastName', 'Lirio Pérez')
		enviar()

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		expect(mockUpdate.mock.calls[0][2].customerGroupId).toBeUndefined()
	})

	it('🔴 si la ficha se recarga sola con la edición abierta, el grupo de antes tampoco viaja', async () => {
		const { llega } = pintar(empleada)
		llega({ ...empleada, customerGroupId: null, customerGroup: null } as unknown as Customer) // un gerente lo sacó mientras tanto
		escribir('lastName', 'Lirio Pérez')
		enviar()

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		expect(mockUpdate.mock.calls[0][2].customerGroupId).toBeUndefined()
	})

	it('🔴 sacarlo de su grupo sí viaja', async () => {
		pintar(empleada)
		// La lista de Radix no se abre en jsdom: se elige en el <select> que la acompaña dentro del formulario.
		fireEvent.change(document.querySelector('form select')!, { target: { value: 'none' } })
		enviar()

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		expect(mockUpdate.mock.calls[0][2].customerGroupId).toBeNull()
	})

	it('🔴 sin el permiso se lee su grupo, apagado y con el porqué, aunque no vea la lista de grupos', () => {
		m.puede = []
		pintar(empleada)

		const grupo = screen.getByRole('combobox')
		expect(grupo).toBeDisabled()
		expect(grupo).toHaveTextContent('Empleados')
		expect(grupo).toHaveAccessibleDescription('form.groupNeedsManager')
	})

	it('sin el permiso y sin grupo dice «Sin grupo», no que elija uno', () => {
		m.puede = []
		pintar(clienteSoloTelefono)
		expect(screen.getByRole('combobox')).toHaveTextContent('list.filters.noGroup')
	})

	it('🔴 el grupo que se crea desde la ficha se lee y se guarda sin esperar a que llegue la lista', async () => {
		m.puede = ['customer-groups:update', 'customer-groups:create']
		mockCreateGroup.mockReset().mockResolvedValue({ id: 'g9', name: 'Vecinos', color: '#22c55e' })
		pintar(empleada)
		fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' })
		fireEvent.click(await screen.findByText('groups.form.createTitle'))
		fireEvent.change(await screen.findByPlaceholderText('groups.form.placeholders.name'), { target: { value: 'Vecinos' } })
		fireEvent.click(screen.getByRole('button', { name: 'groups.form.buttons.create' }))

		await waitFor(() => expect(document.getElementById('customerGroupId')).toHaveTextContent('Vecinos'))
		enviar()
		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
		expect(mockUpdate.mock.calls[0][2].customerGroupId).toBe('g9')
	})

	it('🔴 al abrir «Crear grupo» la lista se cierra: quedaba encima de «Guardar» (hz:2d85d6fc:D15)', async () => {
		m.puede = ['customer-groups:update', 'customer-groups:create']
		pintar(empleada)
		fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' })
		expect(await screen.findByRole('listbox')).toBeInTheDocument()
		fireEvent.click(screen.getByText('groups.form.createTitle'))

		expect(await screen.findByPlaceholderText('groups.form.placeholders.name')).toBeInTheDocument()
		// `hidden`: la ventana del grupo esconde lo de atrás, y sin esto una lista abierta pasaba por cerrada.
		expect(screen.queryByRole('listbox', { hidden: true })).toBeNull()
	})

	it('con el permiso no sale la explicación', () => {
		pintar(empleada)
		expect(screen.getByRole('combobox')).toBeEnabled()
		expect(screen.queryByText('form.groupNeedsManager')).toBeNull()
	})
})
