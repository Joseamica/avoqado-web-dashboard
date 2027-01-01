import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'
import accionesDelServidor from './accionesDelServidor.json'

type Bitacora = { activityLog: { actions: Record<string, string>; detailKeys: Record<string, string> } }

/**
 * Todas las acciones que el SERVIDOR escribe en la bitácora (ActivityLog) tienen su texto en español y en inglés.
 *
 * Sin texto, la fila sale con el código traducido a medias («Table opened» en una pantalla en español), como pasó
 * con TABLE_OPENED (hz:8024bc1c:D31). La lista (1,103 acciones; la primera, de 1,068) se sacó del código de `avoqado-server` en `develop`
 * (12-nov-2026; otra vez el 20-nov, 864b43072) con `docs/audit/2026-11-12-bitacora-etiquetas-y-organizacion/acciones-del-servidor.cjs` del workspace:
 * lee el AST y junta las acciones de `logAction`, `auditMcpWrite`, `activityLog.create` y sus envoltorios; las que se
 * arman con plantilla (`KITCHEN_${…}`, `SIM_CUSTODY_${…}`, …) están en `acciones-a-mano.txt`, al lado. Al agregar
 * acciones en el servidor, vuelve a correrlo y pon aquí su salida: esta prueba falla hasta que cada una tenga texto.
 */
const ACCIONES = accionesDelServidor as string[]

describe('bitácora: cada acción del servidor tiene su texto', () => {
  for (const [lng, bundle] of [
    ['es', es],
    ['en', en],
  ] as const) {
    it(`${lng}: ninguna acción del servidor se queda sin texto`, () => {
      const acciones = (bundle as unknown as Bitacora).activityLog.actions
      const sinTexto = ACCIONES.filter(a => !/\S/.test(acciones[a] ?? ''))
      expect(sinTexto).toEqual([])
    })
  }

  it('español e inglés tienen las mismas acciones', () => {
    const llaves = (b: unknown) => Object.keys((b as Bitacora).activityLog.actions).sort()
    expect(llaves(es)).toEqual(llaves(en))
  })

  it('lo que el negocio absorbe de un paquete y el aviso de la terminal se leen en español y en inglés', () => {
    const [b, e] = [es, en].map(x => (x as unknown as Bitacora).activityLog)
    expect(b.actions.CREDIT_PACK_SHORTFALL_ABSORBED).toBe('El negocio absorbió el faltante de un paquete')
    expect(b.actions.CREDIT_PACK_NOTICE_DISMISSED).toBe('Aviso de devolución con paquete, marcado como visto')
    expect(e.actions.CREDIT_PACK_SHORTFALL_ABSORBED).toEqual(expect.stringMatching(/\S/))
    // `data: { absorbed, shortfallSeen, absorbedTotal }` (pesos) y `{ orderId, refundPaymentId, amount }`.
    for (const k of ['absorbed', 'shortfallSeen', 'absorbedTotal', 'refundPaymentId']) {
      expect(b.detailKeys[k]).toEqual(expect.stringMatching(/\S/))
      expect(e.detailKeys[k]).toEqual(expect.stringMatching(/\S/))
    }
  })

  it('los cambios de grupo y el descuento que se movió al cambiar de cliente se leen en español y en inglés', () => {
    // `automaticosDelGrupoTx.ts` guarda `{ customerId, puestos, quitados }`, con renglones `{ itemId, discountId, name, pesos }`; `customerGroup.dashboard.service.ts`,
    // `{ name, total, customerIds }`; `updateCustomer`, `customerGroup: { antes, despues }` (hz:2eb4740a:D14).
    for (const b of [es, en] as unknown as Bitacora[]) {
      const { detailKeys } = b.activityLog
      for (const k of ['puestos_Order', 'quitados_Order', 'pesos', 'customerIds', 'total_CustomerGroup', 'customerGroup', 'antes', 'despues']) {
        expect(detailKeys[k], k).toEqual(expect.stringMatching(/\S/))
      }
      // Al reembolsar, `quitados` son puntos del cliente (`puntosAlReembolsar.ts`), no descuentos.
      expect(detailKeys.quitados).toBeUndefined()
    }
  })

  it('la checada guardada sin internet que no se pudo registrar dice cuál era y por qué, en español y en inglés', () => {
    // `checadorDelPos.service.ts` guarda `{ tipo, razon, hora, llave, aparato }` (hz:45c542ef:D4).
    for (const b of [es, en]) {
      const { detailKeys, detailValues } = b.activityLog
      for (const texto of [
        ...['tipo', 'razon', 'hora', 'llave', 'aparato'].map(k => (detailKeys as Record<string, string>)[k]),
        ...['ENTRADA', 'SALIDA', 'FIN_DESCANSO'].map(v => (detailValues.tipo_TimeEntry as Record<string, string>)[v]),
        ...[
          'DESCANSO_POR_REVISAR',
          'YA_TIENE_SALIDA',
          'SALIDA_SE_ENCIMA',
          'SALIDA_ANTES_DE_ENTRADA',
          'HORA_FUERA_DE_RANGO',
          'PERSONA_DADA_DE_BAJA',
          'ATTENDANCE_DISABLED',
          'LLAVE_REUSADA',
        ].map(v => (detailValues.razon_TimeEntry as Record<string, string>)[v]),
      ]) {
        expect(texto).toEqual(expect.stringMatching(/\S/))
      }
    }
  })

  it('el dinero que siguió a sus productos y la cuenta que se juntó sola se leen en español y en inglés', () => {
    // `cuentaUnida.ts` guarda `{ cuentaPedida, paymentId, importe }` (pesos); `mergeOrders`, `{ sourceOrderNumber, deshacerSeparacion, motivo }` (hz:14c40593:D4).
    for (const b of [es, en]) {
      const { actions, detailKeys, detailValues } = b.activityLog
      for (const texto of [
        actions.COBRO_EN_CUENTA_JUNTADA,
        detailKeys.cuentaPedida,
        detailKeys.importe,
        detailKeys.sourceOrderNumber,
        detailKeys.deshacerSeparacion,
        detailValues.motivo.COBRARON_LA_CUENTA_COMPLETA,
      ]) {
        expect(texto).toEqual(expect.stringMatching(/\S/))
      }
    }
  })

  it('un paquete que vendió una persona y subió con la sesión de otra dice quién lo vendió', () => {
    // `creditPack.mobile.service.ts` (hz:1f4cd856:D1) guarda `data: { vendio, vendioId, quedoASuNombre }`.
    for (const b of [es, en]) {
      const { actions, detailKeys } = (b as unknown as Bitacora).activityLog
      for (const texto of [
        actions.CREDIT_PACK_SALE_DELIVERED_BY_OTHER,
        detailKeys.vendio,
        detailKeys.vendioId,
        detailKeys.quedoASuNombre,
      ]) {
        expect(texto).toEqual(expect.stringMatching(/\S/))
      }
    }
  })

  it('lo que alguien hizo sin internet y subió con la sesión de otra persona dice quién y qué hizo', () => {
    // `sync.mobile.service.ts` (hz:14c40593:D7) guarda `data: { hizo, hizoId, quedoASuNombre, intentType, deviceId }`.
    for (const b of [es, en]) {
      const { actions, detailKeys, detailValues } = (
        b as unknown as { activityLog: Bitacora['activityLog'] & { detailValues: Record<string, Record<string, string>> } }
      ).activityLog
      for (const texto of [
        actions.POS_SYNC_DELIVERED_BY_OTHER,
        ...['hizo', 'hizoId', 'quedoASuNombre', 'intentType', 'deviceId'].map(k => detailKeys[k]),
        ...['OPEN_TABLE', 'ADD_ITEMS', 'PAY_CASH', 'COMP_ORDER', 'CLEAR_TABLE'].map(k => detailValues.intentType[k]),
      ]) {
        expect(texto).toEqual(expect.stringMatching(/\S/))
      }
    }
  })

  it('TABLE_OPENED («Mesa abierta») y sus datos se leen en español', () => {
    const b = (es as unknown as Bitacora).activityLog
    expect(b.actions.TABLE_OPENED).toBe('Mesa abierta')
    // `table.tpv.service.ts` guarda `data: { orderId, covers }`.
    expect(b.detailKeys.orderId).toEqual(expect.stringMatching(/\S/))
    expect(b.detailKeys.covers).toBe('Comensales')
    expect((en as unknown as Bitacora).activityLog.detailKeys.covers).toEqual(expect.stringMatching(/\S/))
  })

  it('hz:ca1aa9d3:D1: las órdenes a terminales se leen en llano (orden, programado, geovalla)', () => {
    type ConValores = {
      activityLog: Bitacora['activityLog'] & { detailValues: Record<string, Record<string, string>>; entities: Record<string, string> }
    }
    for (const bundle of [es, en]) {
      const b = (bundle as unknown as ConValores).activityLog
      // `COMMAND_SENT` guarda `data: { command }` (y `bulk` en un lote); el alta de una geovalla, `triggerType`.
      for (const k of ['command', 'bulk', 'radiusMeters', 'triggerType', 'reason', 'name'])
        expect(b.detailKeys[k]).toEqual(expect.stringMatching(/\S/))
      // hz:cf054374:D3: cancelar un lote queda sobre la operación; cancelar guarda `reason` y editar/borrar, `name`.
      for (const e of ['ScheduledCommand', 'GeofenceRule', 'BulkCommandOperation'])
        expect(b.entities[e]).toEqual(expect.stringMatching(/\S/))
      for (const c of ['LOCK', 'UNLOCK', 'RESTART', 'FACTORY_RESET']) expect(b.detailValues.command[c]).toEqual(expect.stringMatching(/\S/))
      // Todos los valores que acepta el SERVIDOR (TpvCommandType y GeofenceTriggerType).
      for (const c of [
        'MAINTENANCE_MODE',
        'EXIT_MAINTENANCE',
        'REACTIVATE',
        'REMOTE_ACTIVATE',
        'SHUTDOWN',
        'CLEAR_CACHE',
        'FORCE_UPDATE',
        'REQUEST_UPDATE',
        'INSTALL_VERSION',
        'SYNC_DATA',
        'EXPORT_LOGS',
        'UPDATE_CONFIG',
        'REFRESH_MENU',
        'UPDATE_MERCHANT',
        'FETCH_ANGELPAY_MERCHANTS',
        'SCHEDULE',
        'GEOFENCE_TRIGGER',
        'TIME_RULE',
      ])
        expect(b.detailValues.command[c]).toEqual(expect.stringMatching(/\S/))
      for (const t of ['ENTER', 'EXIT', 'DWELL']) expect(b.detailValues.triggerType[t]).toEqual(expect.stringMatching(/\S/))
    }
    expect((es as unknown as ConValores).activityLog.detailValues.command.LOCK).toBe('Bloquear')
  })

  it('Encargos: acciones, entidades y datos se leen en los dos idiomas, y nunca «orden de trabajo»', () => {
    // `anotarPaso` (`services/workOrders/candado.ts`) recibe la acción por posición: el script sólo ve la de los ajustes; las otras 23 salen de
    // `git grep WORK_ORDER_` y, las del dinero, de la tabla del plan 1a-3a.
    for (const b of [es, en]) {
      const { actions, entities, detailKeys, detailValues } = b.activityLog as unknown as {
        actions: Record<string, string>
        entities: Record<string, string>
        detailKeys: Record<string, string>
        detailValues: Record<string, Record<string, string> | undefined>
      }
      const suyas = Object.entries(actions).filter(([accion]) => accion.startsWith('WORK_ORDER_'))
      expect(suyas).toHaveLength(24)
      const textos = [
        ...suyas.map(([, texto]) => texto),
        ...['WorkOrder', 'WorkOrderSettings'].map(k => entities[k]),
        ...[
          'quoteNumber',
          'draftNumber',
          'piece',
          'photoId',
          'promisedOn',
          'promisedTime',
          'register_WorkOrder',
          'dueOn_WorkOrder',
          'keep_WorkOrder',
        ].map(k => detailKeys[k]),
        ...['LINK', 'STAFF'].map(k => detailValues.via?.[k]),
        // `loQueCambio` (`ajustes.service.ts`) guarda los nombres de los campos que cambiaron.
        ...(
          'enabled preset itemNoun depositPercent markupPercent validityDays ivaTratamiento terms howToPay contactPhone ' +
          'satProductKey satUnitKey fields stages'
        )
          .split(' ')
          .map(k => detailValues.cambios_WorkOrderSettings?.[k]),
      ]
      for (const texto of textos) {
        expect(texto).toEqual(expect.stringMatching(/\S/))
        expect(texto).not.toMatch(/work order|orden de trabajo/i)
      }
    }
  })
})
