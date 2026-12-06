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

async function pintar() {
	const i18n = i18next.createInstance()
	await i18n.use(initReactI18next).init({
		lng: 'es',
		ns: ['loyalty', 'common'],
		defaultNS: 'loyalty',
		resources: { es: { loyalty: loyaltyEs, common: commonEs } },
		interpolation: { escapeValue: false },
	})
	render(
		<I18nextProvider i18n={i18n}>
			<QueryClientProvider client={(cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
				<LoyaltySettings />
			</QueryClientProvider>
		</I18nextProvider>,
	)
	return screen.findByRole('button', { name: 'Guardar Cambios' })
}

beforeEach(() => {
	h.config = CONFIG
	h.guardados = []
	h.espera = null
	h.lecturaFalla = false
	h.respuestaDelGuardado = null
	h.guardadoFalla = false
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

// hz:77672fb6:D4 (Codex en la auditoría de D11): lo que el DUEÑO escribe mientras dice «Guardando…» se borraba al llegar la lectura.
describe('LoyaltySettings · lo que se escribe mientras dice «Guardando…» (D4)', () => {
	async function guardarDosYEscribirMientras(escribir: () => void) {
		ponerAncho(1440)
		const boton = await pintar()
		let terminar: () => void = () => undefined
		h.espera = new Promise<void>(resolver => {
			terminar = resolver
		})
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		escribir()
		h.espera = null
		await act(async () => terminar())
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		return boton
	}

	it('escribe 3 en el mismo campo mientras guarda 2: se queda el 3 y el botón sigue vivo para guardarlo', async () => {
		const boton = await guardarDosYEscribirMientras(() =>
			fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '3' } }),
		)
		// La lectura que sigue al guardado (invalidate) ya llegó: el 3 no se pisa.
		await waitFor(() => expect((h.config as LoyaltyConfig).pointsPerDollar).toBe(2))
		await act(async () => new Promise(r => setTimeout(r, 50)))
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(3)
		expect(boton).not.toBeDisabled()

		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(2))
		expect(h.guardados[1]).toEqual({ pointsPerDollar: 3 })
		await waitFor(() => expect(boton).toBeDisabled())
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(3)
	})

	it('cambia OTRO campo mientras guarda: lo guardado queda limpio y sólo el campo nuevo se manda después', async () => {
		const boton = await guardarDosYEscribirMientras(() =>
			fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '250' } }),
		)
		await act(async () => new Promise(r => setTimeout(r, 50)))
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(2)
		expect(screen.getByDisplayValue('250')).toBeInTheDocument()
		expect(boton).not.toBeDisabled()

		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(2))
		expect(h.guardados[1]).toEqual({ minPointsRedeem: 250 })
	})

	it('si la lectura después de guardar falla, el botón igual se apaga: lo guardado ya no cuenta como pendiente', async () => {
		const boton = await guardarDosYEscribirMientras(() => {
			h.lecturaFalla = true
		})
		await act(async () => new Promise(r => setTimeout(r, 50)))
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(2)
		expect(boton).toBeDisabled()
	})

	it('otro administrador cambió algo y llega en la lectura: se ve, sin pisar lo que este dueño está escribiendo', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '4' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		// Otro administrador guarda el mínimo de canje: llega una lectura nueva.
		h.config = { ...(h.config as LoyaltyConfig), minPointsRedeem: 500, updatedAt: '2026-12-06T00:00:00.000Z' }
		await act(async () => cliente.invalidateQueries({ queryKey: ['loyalty-config'] }))
		await waitFor(() => expect(screen.getByDisplayValue('500')).toBeInTheDocument())
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(4)
		expect(boton).not.toBeDisabled()
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 4 })
	})
})

// Codex r1 de hz:77672fb6:D4: lecturas que se cruzan con el guardado, y el guardado que espera a la red.
describe('LoyaltySettings · lecturas cruzadas con «Guardando…» (D4, Codex r1)', () => {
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
	/** La lectura llega y la pantalla la procesa MIENTRAS el guardado sigue en «Guardando…». */
	async function llegaLaLectura(updatedAt: string) {
		await leerOtraVez()
		await waitFor(() =>
			expect(cliente.getQueryData<LoyaltyConfig>(['loyalty-config', 'cvenue000000000000000000'])?.updatedAt).toBe(updatedAt),
		)
		await act(async () => new Promise(r => setTimeout(r, 30)))
	}

	it('#1 apaga la expiración mientras guarda y una lectura con la expiración ya guardada llega antes: se queda apagada', async () => {
		h.config = { ...CONFIG, pointsExpireDays: null, pointsExpireSince: null }
		ponerAncho(1440)
		const boton = await pintar()
		const interruptor = () => screen.getAllByRole('switch')[1]
		fireEvent.click(interruptor())
		await waitFor(() => expect(interruptor()).toHaveAttribute('aria-checked', 'true'))
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))

		fireEvent.click(interruptor())
		await waitFor(() => expect(interruptor()).toHaveAttribute('aria-checked', 'false'))
		// El SERVIDOR ya guardó los 365 días y una lectura (volver a la pestaña) lo trae antes que la respuesta del guardado.
		h.config = { ...(h.config as LoyaltyConfig), pointsExpireDays: 365, updatedAt: '2026-12-06T10:00:00.000Z' }
		await llegaLaLectura('2026-12-06T10:00:00.000Z')
		expect(boton).toHaveTextContent('Guardando')
		h.respuestaDelGuardado = h.config
		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))

		expect(interruptor()).toHaveAttribute('aria-checked', 'false')
		expect(boton).not.toBeDisabled()
		fireEvent.click(boton)
		await waitFor(() => expect(h.guardados).toHaveLength(2))
		expect(h.guardados[1]).toEqual({ pointsExpireDays: null })
	})

	it('#2 otro administrador cambia el mínimo mientras guardo y la respuesta del guardado es anterior: se ve su cambio, sin quedar pendiente mío', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))

		// Mi guardado entró primero (10:00); después el otro administrador subió el mínimo a 500 (10:05) y una lectura lo trae.
		const mio = { ...CONFIG, pointsPerDollar: 2, updatedAt: '2026-12-06T10:00:00.000Z' }
		h.config = { ...mio, minPointsRedeem: 500, updatedAt: '2026-12-06T10:05:00.000Z' }
		await llegaLaLectura('2026-12-06T10:05:00.000Z')
		expect(boton).toHaveTextContent('Guardando')
		h.respuestaDelGuardado = mio
		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		await leerOtraVez()

		expect(screen.getByDisplayValue('500')).toBeInTheDocument()
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(2)
		expect(boton).toBeDisabled()
		expect(h.guardados).toEqual([{ pointsPerDollar: 2 }])
	})

	it('#2b una lectura vieja que llega tarde no regresa lo ya guardado', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toBeDisabled())
		// Una lectura que salió antes del guardado contesta ahora con lo de antes.
		h.config = CONFIG
		await leerOtraVez()
		expect(screen.getByTestId('loyalty-points-per-dollar')).toHaveValue(2)
		expect(boton).toBeDisabled()
	})

	it('#3 sin red el guardado espera; lo que escribo mientras no se cuela en ese guardado', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		onlineManager.setOnline(false)
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '250' } })
		await act(async () => onlineManager.setOnline(true))
		await waitFor(() => expect(h.guardados).toHaveLength(1))
		expect(h.guardados[0]).toEqual({ pointsPerDollar: 2 })
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		expect(screen.getByDisplayValue('250')).toBeInTheDocument()
		expect(boton).not.toBeDisabled()
	})

	it('#4 acorto los días, guardo y la lectura de después falla: el aviso ya no dice «Al guardar…»', async () => {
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
})

// Codex r2 de hz:77672fb6:D4.
describe('LoyaltySettings · lecturas cruzadas, ronda 2 (D4, Codex r2)', () => {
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
	const enMemoria = () => cliente.getQueryData<LoyaltyConfig>(['loyalty-config', 'cvenue000000000000000000'])
	async function llegaLaLectura(updatedAt: string) {
		await leerOtraVez()
		await waitFor(() => expect(enMemoria()?.updatedAt).toBe(updatedAt))
		await act(async () => new Promise(r => setTimeout(r, 30)))
	}

	it('#1 el campo donde escribe no se reescribe si su número no cambió (no se pierde «2.0» → el punto)', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		const campo = () => screen.getByTestId('loyalty-points-per-dollar') as HTMLInputElement
		fireEvent.change(campo(), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		// A media escritura de «2.05»: el campo vale 2, igual que lo guardado.
		fireEvent.change(campo(), { target: { value: '2.0' } })
		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		expect(campo().value).toBe('2.0')
	})

	it('#2 el servidor guardó pero la respuesta se perdió: lo apagado mientras guardaba se queda apagado y pendiente', async () => {
		h.config = { ...CONFIG, pointsExpireDays: null, pointsExpireSince: null }
		ponerAncho(1440)
		const boton = await pintar()
		const interruptor = () => screen.getAllByRole('switch')[1]
		fireEvent.click(interruptor())
		await waitFor(() => expect(interruptor()).toHaveAttribute('aria-checked', 'true'))
		const terminar = guardadoEnEspera()
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toHaveTextContent('Guardando'))
		fireEvent.click(interruptor())
		await waitFor(() => expect(interruptor()).toHaveAttribute('aria-checked', 'false'))
		h.config = { ...(h.config as LoyaltyConfig), pointsExpireDays: 365, updatedAt: '2026-12-06T10:00:00.000Z' }
		await llegaLaLectura('2026-12-06T10:00:00.000Z')
		h.guardadoFalla = true
		await terminar()
		await waitFor(() => expect(boton).toHaveTextContent('Guardar Cambios'))
		await act(async () => new Promise(r => setTimeout(r, 30)))
		expect(interruptor()).toHaveAttribute('aria-checked', 'false')
		expect(boton).not.toBeDisabled()
	})

	it('#3 una lectura con la MISMA hora que lo guardado pero con otro cambio sí se aplica', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByTestId('loyalty-points-per-dollar'), { target: { value: '2' } })
		await waitFor(() => expect(boton).not.toBeDisabled())
		const mismaHora = '2026-12-06T10:00:00.000Z'
		h.respuestaDelGuardado = { ...CONFIG, pointsPerDollar: 2, updatedAt: mismaHora }
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toBeDisabled())
		// Otro administrador apagó la expiración en el mismo milisegundo.
		h.config = { ...CONFIG, pointsPerDollar: 2, pointsExpireDays: null, updatedAt: mismaHora }
		await leerOtraVez()
		await waitFor(() => expect(screen.getAllByRole('switch')[1]).toHaveAttribute('aria-checked', 'false'))
		expect(boton).toBeDisabled()
	})

	it('#3b una lectura vieja en memoria no hace reaparecer «Al guardar…» después de guardar 30 días', async () => {
		ponerAncho(1440)
		const boton = await pintar()
		fireEvent.change(screen.getByDisplayValue('365'), { target: { value: '30' } })
		const regla = () => screen.getByTestId('loyalty-expiration-rule')
		await waitFor(() => expect(regla()).toHaveTextContent('Al guardar'))
		fireEvent.click(boton)
		await waitFor(() => expect(boton).toBeDisabled())
		// Una lectura que salió antes del guardado contesta ahora con los 365 días de antes.
		h.config = CONFIG
		await llegaLaLectura(CONFIG.updatedAt)
		expect(screen.getByDisplayValue('30')).toBeInTheDocument()
		expect(regla()).not.toHaveTextContent('Al guardar')
	})
})
