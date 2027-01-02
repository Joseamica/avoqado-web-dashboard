import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import commonEs from '@/locales/es/common.json'
import loyaltyEs from '@/locales/es/loyalty.json'
import type { LoyaltyConfig } from '@/types/customer'
import LoyaltySettings from '../LoyaltySettings'

/**
 * D29 (25-nov): la tarjeta pegajosa de la vista previa tapaba «Guardar Cambios» al bajar. El botón tiene que vivir DENTRO del mismo
 * bloque pegajoso que la vista previa en pantalla grande (se mueven juntos, nunca se enciman) y en una barra pegada abajo en pantalla
 * chica (siempre a la vista). jsdom no pinta, así que esto fija la estructura; la prueba visual va en el navegador.
 * D27: la sección de expiración dice cómo vence y desde cuándo cuentan los puntos que ya había.
 */
const h = vi.hoisted(() => ({
	config: null as unknown,
	guardados: [] as unknown[],
	espera: null as null | Promise<void>,
	lecturaFalla: false,
	/** Si se pone, el PUT contesta esto (una respuesta que el servidor armó ANTES de otro cambio). */
	respuestaDelGuardado: null as unknown,
	/** Si se pone, el PUT falla DESPUÉS de esperar (el servidor pudo guardar y la respuesta se perdió). */
	guardadoFalla: false,
	/** Si se pone, la lectura espera a que se suelte (una lectura que sigue en camino). */
	esperaLectura: null as null | Promise<void>,
}))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'cvenue000000000000000000', fullBasePath: '/venues/cafe' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PageTitleWithInfo', () => ({
	PageTitleWithInfo: ({ title, tooltip }: { title: string; tooltip?: string }) => <h1 title={tooltip}>{title}</h1>,
}))
const zona = vi.hoisted(() => ({ actual: 'America/Mexico_City' }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: zona.actual }) }))
vi.mock('@/services/loyalty.service', () => ({
	default: {
		getConfig: async () => {
			if (h.esperaLectura) await h.esperaLectura
			if (h.lecturaFalla) throw new Error('lectura caída')
			return h.config
		},
		// Como el SERVIDOR: guarda lo que llega y contesta la configuración ya guardada.
		updateConfig: async (_v: string, datos: Record<string, unknown>) => {
			h.guardados.push(datos)
			if (h.espera) await h.espera
			if (h.guardadoFalla) throw new Error('se perdió la respuesta')
			if (h.respuestaDelGuardado) return h.respuestaDelGuardado
			h.config = { ...(h.config as object), ...datos, updatedAt: new Date().toISOString() }
			return h.config
		},
	},
}))

const CONFIG: LoyaltyConfig = {
	id: 'ccfg0000000000000000000000',
	venueId: 'cvenue000000000000000000',
	pointsPerDollar: 1,
	pointsPerVisit: 0,
	redemptionRate: 0.01,
	minPointsRedeem: 100,
	pointsExpireDays: 365,
	pointsExpireSince: '2026-11-26T06:00:00.000Z',
	active: true,
	stampsEnabled: false,
	stampsRequired: 10,
	maxStampsPerDay: 1,
	stampRewardType: 'FREE_PRODUCT',
	stampRewardValue: null,
	stampRewardProductId: null,
	stampRewardLabel: 'Café gratis',
	createdAt: '2026-01-01T00:00:00.000Z',
	updatedAt: '2026-11-01T00:00:00.000Z',
}

const anchoOriginal = window.innerWidth
const ponerAncho = (ancho: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: ancho })

let cliente: QueryClient

let desmontar: () => void = () => undefined

/** `mismoCliente`: vuelve a abrir la pantalla con la memoria de TanStack de la vez anterior (salir y volver por el menú). */
async function pintar(mismoCliente = false) {
	const i18n = i18next.createInstance()
	await i18n.use(initReactI18next).init({
		lng: 'es',
		ns: ['loyalty', 'common'],
		defaultNS: 'loyalty',
		resources: { es: { loyalty: loyaltyEs, common: commonEs } },
		interpolation: { escapeValue: false },
	})
	if (!mismoCliente) cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
	;({ unmount: desmontar } = render(
		<I18nextProvider i18n={i18n}>
			<QueryClientProvider client={cliente}>
				<LoyaltySettings />
			</QueryClientProvider>
		</I18nextProvider>,
	))
	const boton = await screen.findByRole('button', { name: 'Guardar Cambios' })
	// El botón sale un instante antes que los valores guardados (los pone un efecto): sin esperarlos, con la máquina cargada el «365» aún no está.
	if ((h.config as LoyaltyConfig).pointsExpireDays) await screen.findByTestId('loyalty-expiration-rule')
	return boton
}

beforeEach(() => {
	h.config = CONFIG
	h.guardados = []
	h.espera = null
	h.lecturaFalla = false
	h.respuestaDelGuardado = null
	h.guardadoFalla = false
	h.esperaLectura = null
	onlineManager.setOnline(true)
	zona.actual = 'America/Mexico_City'
})
afterEach(() => ponerAncho(anchoOriginal))

describe('LoyaltySettings · «Guardar Cambios» siempre a la vista (D29)', () => {
	it.each([1440, 390])('a %ipx, el botón va en una barra pegada abajo y fuera de la vista previa pegajosa', async ancho => {
		ponerAncho(ancho)
		const boton = await pintar()
		const barra = screen.getByTestId('loyalty-save-bar')
		expect(barra).toContainElement(boton)
		expect(barra.className).toMatch(/(^|\s)sticky(\s|$)/)
		expect(barra.className).toMatch(/(^|\s)bottom-0(\s|$)/)
		// La tarjeta pegajosa de la vista previa ya no lo contiene ni lo tiene debajo en la misma columna.
		const tarjeta = screen.getByTestId('loyalty-preview-card')
		expect(tarjeta).not.toContainElement(boton)
		expect(tarjeta.parentElement).not.toContainElement(boton)
		expect(screen.getAllByRole('button', { name: 'Guardar Cambios' })).toHaveLength(1)
	})
})

// hz:be99f328:D42: este interruptor apaga sólo los PUNTOS; los sellos tienen el suyo en la tarjeta digital.
describe('LoyaltySettings · el interruptor es de los puntos (D42)', () => {
	it('dice «Programa de Puntos» y que la tarjeta de sellos se prende aparte', async () => {
		ponerAncho(1440)
		await pintar()
		expect(screen.getByText('Programa de Puntos')).toBeInTheDocument()
		expect(screen.getByText(/La tarjeta de sellos tiene su propio interruptor en Tarjeta digital/)).toBeInTheDocument()
		expect(screen.queryByText('Estado del Programa')).not.toBeInTheDocument()
	})
})

describe('LoyaltySettings · cómo vencen los puntos (D27)', () => {
	it('con la expiración prendida, explica la regla (por inactividad) y desde cuándo cuentan los días', async () => {
		ponerAncho(1440)
		await pintar()
		expect(screen.getByText(/pasa 365 días sin movimientos en sus puntos \(ganar, canjear o un ajuste\), vencen todos sus puntos/i)).toBeInTheDocument()
		expect(screen.getByText(/cuentan, a lo más, desde el 26 de noviembre de 2026/i)).toBeInTheDocument()
	})

	it('una zona vieja del negocio («GMT-6») no tumba la pantalla: la fecha sale en la zona de México', async () => {
		zona.actual = 'GMT-6'
		ponerAncho(1440)
		await pintar()
		expect(screen.getByText(/cuentan, a lo más, desde el 26 de noviembre de 2026/i)).toBeInTheDocument()
	})

	it('sin fecha de arranque (negocio nuevo), no inventa una', async () => {
		h.config = { ...CONFIG, pointsExpireSince: null }
		ponerAncho(1440)
		await pintar()
		expect(screen.getByText(/pasa 365 días sin movimientos en sus puntos/i)).toBeInTheDocument()
		expect(screen.queryByText(/a lo más, desde el/i)).not.toBeInTheDocument()
	})
})

describe('LoyaltySettings · guardar sólo lo que se cambió (D27)', () => {
	it('cambiar los puntos por peso NO vuelve a mandar la expiración (otro administrador pudo apagarla)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 2 })
	})
})

describe('LoyaltySettings · 0 días guardados (D27)', () => {
	it('se muestran como expiración apagada y no frenan guardar otra cosa', async () => {
		h.config = { ...CONFIG, pointsExpireDays: 0 }
		ponerAncho(1440)
		const boton = await pintar()
		expect(screen.getByText('Los puntos nunca expiran')).toBeInTheDocument()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '3' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 3 })
	})
})

describe('LoyaltySettings · tasa de canje con 4 decimales (Codex r7 #1)', () => {
	it('una tasa válida del SERVIDOR (0.0125) no frena guardar otra cosa', async () => {
		h.config = { ...CONFIG, redemptionRate: 0.0125 }
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 2 })
	})
})

describe('LoyaltySettings · el texto dice lo que el servidor hará al guardar (Codex r8 #2)', () => {
	const regla = () => screen.getByTestId('loyalty-expiration-rule')

	it('programa apagado con días guardados: «no vence nada» y sin fecha', async () => {
		h.config = { ...CONFIG, active: false, pointsExpireDays: 30 }
		ponerAncho(1440)
		await pintar()
		expect(regla()).toHaveTextContent('Con el programa apagado, no vence nada.')
		expect(regla()).not.toHaveTextContent(/vencen todos/)
		expect(regla()).not.toHaveTextContent(/a lo más, desde el/)
	})

	it('prender el programa con días guardados: los días empiezan a contar al guardar, sin la fecha vieja', async () => {
		h.config = { ...CONFIG, active: false, pointsExpireDays: 30 }
		ponerAncho(1440)
		await pintar()
		fireEvent.click(screen.getAllByRole('switch')[0])
		await waitFor(() => expect(regla()).toHaveTextContent(/vencen todos sus puntos/))
		expect(regla()).toHaveTextContent('Al guardar, los días sin movimientos empiezan a contar desde hoy')
		expect(regla()).not.toHaveTextContent(/a lo más, desde el/)
	})

	it('acortar los días: avisa que empiezan a contar al guardar y quita la fecha vieja', async () => {
		ponerAncho(1440)
		await pintar()
		expect(regla()).toHaveTextContent(/a lo más, desde el 26 de noviembre de 2026/)
		fireEvent.change(screen.getByDisplayValue('365'), { target: { value: '30' } })
		await waitFor(() => expect(regla()).toHaveTextContent('Al guardar, los días sin movimientos empiezan a contar desde hoy'))
		expect(regla()).not.toHaveTextContent(/a lo más, desde el/)
	})

	it('alargar los días: sigue contando desde la fecha guardada', async () => {
		ponerAncho(1440)
		await pintar()
		fireEvent.change(screen.getByDisplayValue('365'), { target: { value: '400' } })
		await waitFor(() => expect(regla()).toHaveTextContent(/pasa 400 días/))
		expect(regla()).toHaveTextContent(/a lo más, desde el 26 de noviembre de 2026/)
		expect(regla()).not.toHaveTextContent('Al guardar')
	})
})

describe('LoyaltySettings · una configuración migrada (vencimiento apagado, D27)', () => {
	it('abre APAGADA y, al prenderla, avisa que los días cuentan desde hoy y manda sólo los días', async () => {
		h.config = { ...CONFIG, pointsExpireDays: null, pointsExpireSince: null }
		ponerAncho(1440)
		const boton = await pintar()
		expect(screen.getByText('Los puntos nunca expiran')).toBeInTheDocument()
		const [, interruptorDeExpiracion] = screen.getAllByRole('switch')
		expect(interruptorDeExpiracion).toHaveAttribute('aria-checked', 'false')

		fireEvent.click(interruptorDeExpiracion)
		const regla = await screen.findByTestId('loyalty-expiration-rule')
		expect(regla).toHaveTextContent(/pasa 365 días sin movimientos en sus puntos/)
		expect(regla).toHaveTextContent('Al guardar, los días sin movimientos empiezan a contar desde hoy')
		expect(regla).not.toHaveTextContent(/a lo más, desde el/)

		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsExpireDays: 365 })
	})
})

// hz:nube0000:na8af7da: con un número borrado, «Guardar» no guardaba y los días no decían por qué; los demás lo decían en inglés.
describe('LoyaltySettings · un número borrado dice por qué no se guarda', () => {
	it.each([
		['los días de expiración', '365', 'Escribe cuántos días, 1 o más. Si no quieres que venzan, apaga la expiración.'],
		['los puntos por visita', '0', 'Escribe un número.'],
		['el valor del punto', '0.01', 'Escribe un número.'],
		['el mínimo para canjear', '100', 'Escribe un número.'],
	])('%s', async (_campo, valor, aviso) => {
		ponerAncho(1440)
		const boton = await pintar()
		const campo = screen.getByDisplayValue(valor)
		fireEvent.change(campo, { target: { value: '' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		expect(await screen.findByText(aviso)).toBeInTheDocument()
		expect(screen.getByTestId('loyalty-preview-card')).not.toHaveTextContent('NaN')
		expect(h.guardados).toHaveLength(0)

		// Al corregirlo, el aviso se va y sí guarda.
		fireEvent.change(campo, { target: { value: '90' } })
		await waitFor(() => expect(screen.queryByText(aviso)).not.toBeInTheDocument())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
	})

	it('los puntos por cada $1', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		expect(await screen.findByText('Escribe un número.')).toBeInTheDocument()
	})
})

describe('LoyaltySettings · textos (D32)', () => {
	it('la tarjeta de la derecha se llama «Vista previa» y la ayuda del título sale de su llave (no del texto sin acentos)', async () => {
		ponerAncho(1440)
		await pintar()
		expect(screen.getByTestId('loyalty-preview-card').querySelector('h3')).toHaveTextContent('Vista previa')
		expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('title', loyaltyEs.info.loyalty)
		expect(loyaltyEs.info.loyalty).toMatch(/cómo se ganan/)
	})
})

// hz:ca384958:D11: `isPending` de TanStack Query llega un redibujo tarde y el botón sigue vivo: un doble clic mandaba dos PUT.
describe('LoyaltySettings · «Guardar Cambios» con doble clic (D11)', () => {
	it('dos y tres clics en el MISMO act mandan UN solo guardado; ya terminado, otro cambio sí guarda', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		let terminar: () => void = () => undefined
		h.espera = new Promise<void>(resolver => {
			terminar = resolver
		})
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())

		act(() => {
			boton.click()
			boton.click()
			boton.click()
		})
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		await act(async () => terminar())
		// Ya guardado y sin más cambios: el formulario queda limpio (botón apagado) con lo que se guardó (hz:77672fb6:D4).
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		expect(boton).toBeDisabled()
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(2)
		expect(h.guardados).toHaveLength(1)

		// Ya guardado y con el candado suelto, otro cambio vuelve a guardar.
		h.espera = null
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '3' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(2))
		expect(h.guardados[1]).toEqual({ pointsPerDollar: 3 })
	})

	it('si el guardado falla, el candado se suelta y el siguiente clic vuelve a intentar', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		let fallar: (e: Error) => void = () => undefined
		h.espera = new Promise<void>((_, rechazar) => {
			fallar = rechazar
		})
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		act(() => {
			boton.click()
			boton.click()
		})
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		await act(async () => fallar(new Error('boom')))

		h.espera = null
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(2))
	})
})

// hz:77672fb6:D4 (Codex en la auditoría de D11; founder 6-dic → B): mientras dice «Guardando…» los campos están quietos; al terminar
// el formulario toma lo guardado, aunque la lectura de después falle, y las lecturas nunca pisan lo que el DUEÑO tiene sin guardar.
describe('LoyaltySettings · «Guardando…» con los campos quietos (D4)', () => {
	function guardadoEnEspera() {
		let terminar: () => void = () => undefined
		h.espera = new Promise<void>(resolver => {
			terminar = resolver
		})
		return async () => {
			h.espera = null
			await act(async () => terminar())
		}
	}
	const leerOtraVez = () => act(async () => cliente.invalidateQueries({ queryKey: ['loyalty-config'] }))
	const enMemoria = () => cliente.getQueryData<LoyaltyConfig>(['loyalty-config', 'cvenue000000000000000000', 'ajustes', true])
	/** La lectura llega y la pantalla la procesa (también mientras sigue «Guardando…»). */
	async function llegaLaLectura(updatedAt: string) {
		await leerOtraVez()
		await waitFor(() => expect(enMemoria()?.updatedAt).toBe(updatedAt))
		await act(async () => new Promise(r => setTimeout(r, 30)))
	}
	const campo = () => screen.getByTestId('loyalty-points-per-dollar')

	it('mientras guarda, campos e interruptores en gris; al terminar se prenden con lo guardado y el botón apagado', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		expect(screen.getByTestId('loyalty-fields')).toBeDisabled()
		expect(campo()).toBeDisabled()
		for (const interruptor of screen.getAllByRole('switch')) expect(interruptor).toBeDisabled()

		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		expect(campo()).not.toBeDisabled()
		expect(campo()).toHaveValue(2)
		expect(boton).toBeDisabled()
		// Ya guardado, otro cambio guarda sólo ese campo.
		fireEvent.change(campo(), { target: { value: '3' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(2))
		expect(h.guardados[1]).toEqual({ pointsPerDollar: 3 })
	})

	it('si la lectura después de guardar falla, el botón igual se apaga: lo guardado ya no cuenta como pendiente', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		h.lecturaFalla = true
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		await waitFor(() => expect(boton).toBeDisabled())
		await act(async () => new Promise(r => setTimeout(r, 50)))
		expect(campo()).toHaveValue(2)
		expect(boton).toBeDisabled()
	})

	it('si el guardado falla, lo escrito se queda y el botón sigue vivo para intentar otra vez', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		h.guardadoFalla = true
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		expect(campo()).not.toBeDisabled()
		expect(campo()).toHaveValue(2)
		expect(boton).not.toBeDisabled()
	})

	it('el servidor guardó pero la respuesta se perdió: una lectura con lo guardado no pisa lo que el dueño tiene en pantalla', async () => {
		h.config = { ...CONFIG, pointsExpireDays: null, pointsExpireSince: null }
		ponerAncho(1440)
		const boton = await pintar()
		const interruptor = () => screen.getAllByRole('switch')[1]
		fireEvent.click(interruptor())
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		h.config = { ...(h.config as LoyaltyConfig), pointsPerDollar: 2, pointsExpireDays: 365, updatedAt: '2026-12-06T10:00:00.000Z' }
		await llegaLaLectura('2026-12-06T10:00:00.000Z')
		h.guardadoFalla = true
		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		await act(async () => new Promise(r => setTimeout(r, 30)))
		expect(interruptor()).toHaveAttribute('aria-checked', 'true')
		expect(campo()).toHaveValue(2)
	})

	it('otro administrador cambió algo y llega en una lectura mientras el dueño tiene cambios: no los pisa; al guardar se ve todo', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '4' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		h.config = { ...(h.config as LoyaltyConfig), minPointsRedeem: 500, updatedAt: '2026-12-01T09:00:00.000Z' }
		await llegaLaLectura('2026-12-01T09:00:00.000Z')
		expect(campo()).toHaveValue(4)
		expect(boton).not.toBeDisabled()

		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		// Sólo viaja su campo: el 500 del otro administrador no se pisa con el 100 viejo.
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 4 })
		await waitFor(() => expect(screen.getByDisplayValue('500')).toBeInTheDocument())
		expect(campo()).toHaveValue(4)
		expect(boton).toBeDisabled()
	})

	it('sin nada pendiente, una lectura de fondo más nueva se ve sola; al guardar otra cosa sólo viaja lo mío (Codex D4-mac r2)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		const interruptor = () => screen.getAllByRole('switch')[1]
		expect(interruptor()).toHaveAttribute('aria-checked', 'true')
		// Otro administrador apagó la expiración y una lectura (volver a la pestaña) lo trae: el DUEÑO no tenía nada pendiente.
		h.config = { ...CONFIG, pointsExpireDays: null, updatedAt: '2026-12-01T10:00:00.000Z' }
		await llegaLaLectura('2026-12-01T10:00:00.000Z')
		await waitFor(() => expect(interruptor()).toHaveAttribute('aria-checked', 'false'))
		expect(boton).toBeDisabled()
		// El dueño guarda otra cosa: sólo viaja su campo, y la respuesta trae el apagado del otro administrador.
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 2 })
		await waitFor(() => expect(interruptor()).toHaveAttribute('aria-checked', 'false'))
		expect(boton).toBeDisabled()
	})

	it('una lectura que llega mientras escribe «1.05» no corta el decimal cuando el campo vuelve a valer lo guardado (Codex r4 #1)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		const input = () => campo() as HTMLInputElement
		fireEvent.change(input(), { target: { value: '1.2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		h.config = { ...CONFIG, pointsPerDollar: 2, updatedAt: '2026-12-01T10:00:00.000Z' }
		await llegaLaLectura('2026-12-01T10:00:00.000Z')
		fireEvent.change(input(), { target: { value: '1.0' } })
		await act(async () => new Promise(r => setTimeout(r, 30)))
		expect(input().value).toBe('1.0')
		fireEvent.change(input(), { target: { value: '1.05' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 1.05 })
	})

	it('otro administrador guardó DESPUÉS que yo y su lectura llegó mientras guardaba: gana la versión más nueva, sin pendiente mío', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		const mio = { ...CONFIG, pointsPerDollar: 2, updatedAt: '2026-12-06T10:00:00.000Z' }
		h.config = { ...mio, minPointsRedeem: 500, updatedAt: '2026-12-06T10:05:00.000Z' }
		await llegaLaLectura('2026-12-06T10:05:00.000Z')
		h.respuestaDelGuardado = mio
		// La lectura de después falla: lo que se ve sale SÓLO de elegir entre la respuesta y la versión en memoria (Codex r3 #3).
		h.lecturaFalla = true
		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		await act(async () => new Promise(r => setTimeout(r, 30)))
		expect(screen.getByDisplayValue('500')).toBeInTheDocument()
		expect(campo()).toHaveValue(2)
		expect(boton).toBeDisabled()
		expect(h.guardados).toEqual([{ pointsPerDollar: 2 }])
	})

	it('una lectura vieja que llega tarde no regresa lo ya guardado', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toBeDisabled())
		h.config = CONFIG
		await leerOtraVez()
		expect(campo()).toHaveValue(2)
		expect(boton).toBeDisabled()
	})

	it('sin red el guardado espera con los campos quietos y manda lo que había al tocar «Guardar»', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		onlineManager.setOnline(false)
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		expect(campo()).toBeDisabled()
		await act(async () => onlineManager.setOnline(true))
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 2 })
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		expect(campo()).not.toBeDisabled()
	})

	it('acorto los días, guardo y la lectura de después falla: el aviso ya no dice «Al guardar…»', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByDisplayValue('365'), { target: { value: '30' } })
		const regla = () => screen.getByTestId('loyalty-expiration-rule')
		await waitFor(() => expect(regla()).toHaveTextContent('Al guardar'))
		h.lecturaFalla = true
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		await waitFor(() => expect(boton).toBeDisabled())
		await act(async () => new Promise(r => setTimeout(r, 50)))
		expect(regla()).toHaveTextContent(/pasa 30 días/)
		expect(regla()).not.toHaveTextContent('Al guardar')
	})

	it('una lectura vieja en memoria no hace reaparecer «Al guardar…» después de guardar 30 días', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByDisplayValue('365'), { target: { value: '30' } })
		const regla = () => screen.getByTestId('loyalty-expiration-rule')
		await waitFor(() => expect(regla()).toHaveTextContent('Al guardar'))
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toBeDisabled())
		h.config = CONFIG
		await llegaLaLectura(CONFIG.updatedAt)
		expect(screen.getByDisplayValue('30')).toBeInTheDocument()
		expect(regla()).not.toHaveTextContent('Al guardar')
	})

	it('a media escritura de «1.05» el campo vuelve a valer lo guardado («1.0»): no se reescribe (Codex r3 #1)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		const input = () => campo() as HTMLInputElement
		fireEvent.change(input(), { target: { value: '1.2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.change(input(), { target: { value: '1.0' } })
		await act(async () => new Promise(r => setTimeout(r, 30)))
		expect(input().value).toBe('1.0')
	})

	it('sale de la pantalla, otro administrador cambia el mínimo y vuelve por el menú: ve el cambio (Codex r5 #1)', async () => {
		ponerAncho(1440)
		await pintar()
		expect(screen.getByDisplayValue('100')).toBeInTheDocument()
		desmontar()
		// Ir a otra pantalla y volver por el menú toma más que un instante.
		await act(async () => new Promise(r => setTimeout(r, 20)))
		h.config = { ...CONFIG, minPointsRedeem: 500, updatedAt: '2026-12-01T10:00:00.000Z' }
		const boton = await pintar(true)
		await waitFor(() => expect(screen.getByDisplayValue('500')).toBeInTheDocument())
		expect(boton).toBeDisabled()
	})

	it('vuelve por el menú con una lectura todavía en camino: ve lo que esa lectura trae, no la copia de antes (Codex D4-mac r1 #1)', async () => {
		ponerAncho(1440)
		await pintar()
		expect(screen.getByDisplayValue('100')).toBeInTheDocument()
		// Otro administrador cambió el mínimo; una lectura de fondo sale y tarda.
		let soltar: () => void = () => undefined
		h.esperaLectura = new Promise<void>(r => {
			soltar = r
		})
		h.config = { ...CONFIG, minPointsRedeem: 500, updatedAt: '2026-12-01T10:00:00.000Z' }
		await act(async () => {
			void cliente.invalidateQueries({ queryKey: ['loyalty-config'] })
		})
		desmontar()
		const abierta = pintar(true)
		h.esperaLectura = null
		await act(async () => soltar())
		const boton = await abierta
		await waitFor(() => expect(screen.getByDisplayValue('500')).toBeInTheDocument())
		expect(boton).toBeDisabled()
	})

	it('sale a media «Guardando…», otro administrador cambia el mínimo y vuelve: ve el cambio (Codex D4-mac r1 #1)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		h.respuestaDelGuardado = { ...CONFIG, pointsPerDollar: 2, updatedAt: '2026-12-01T10:00:00.000Z' }
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		desmontar()
		await terminar()
		h.config = { ...CONFIG, pointsPerDollar: 2, minPointsRedeem: 500, updatedAt: '2026-12-01T10:05:00.000Z' }
		const otra = await pintar(true)
		await waitFor(() => expect(screen.getByDisplayValue('500')).toBeInTheDocument())
		expect(screen.getByDisplayValue('2')).toBeInTheDocument()
		expect(otra).toBeDisabled()
	})

	it('otro administrador alargó los días y una lectura lo trajo: al escribir menos días, el aviso dice que empiezan a contar al guardar (Codex D4-mac r1 #2)', async () => {
		ponerAncho(1440)
		h.config = { ...CONFIG, pointsExpireDays: 30 }
		await pintar()
		h.config = { ...CONFIG, pointsExpireDays: 365, updatedAt: '2026-12-01T10:00:00.000Z' }
		await llegaLaLectura('2026-12-01T10:00:00.000Z')
		// Sin nada pendiente, la lectura se ve sola: el campo ya dice 365.
		await waitFor(() => expect(screen.getByDisplayValue('365')).toBeInTheDocument())
		fireEvent.change(screen.getByDisplayValue('365'), { target: { value: '60' } })
		const regla = () => screen.getByTestId('loyalty-expiration-rule')
		await waitFor(() => expect(regla()).toHaveTextContent(/pasa 60 días/))
		expect(regla()).toHaveTextContent('Al guardar, los días sin movimientos empiezan a contar desde hoy')
		expect(regla()).not.toHaveTextContent(/a lo más, desde el/)
	})

	it('sale a media «Guardando…» y vuelve antes de que termine: al terminar se ve lo guardado, sin pendiente (Codex D4-mac r2 #1)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		desmontar()
		const otra = await pintar(true)
		expect((campo() as HTMLInputElement).value).toBe('1')
		await terminar()
		await waitFor(() => expect((campo() as HTMLInputElement).value).toBe('2'))
		expect(otra).toBeDisabled()
	})

	it('mientras guarda, un aviso para lectores de pantalla dice «Guardando…» (Codex r5 #2)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(screen.getByTestId('loyalty-saving-status')).toHaveTextContent('Guardando'))
		expect(screen.getByTestId('loyalty-saving-status')).toHaveAttribute('role', 'status')
		await terminar()
		await waitFor(() => expect(screen.getByTestId('loyalty-saving-status')).toHaveTextContent(''))
	})
})

