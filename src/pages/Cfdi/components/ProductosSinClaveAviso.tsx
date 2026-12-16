import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import type { ProductosSinClaveSat } from '@/services/cfdi.service'

/**
 * hz:0f68e878:D1 (opción C): productos del menú que salen con la clave genérica 01010101 en la factura de un cliente «No existe en el catálogo». Sólo avisa:
 * ninguna clave se pone sola. Ámbar y sólo si hay alguno.
 * - Los que la HEREDAN van por categoría (una clave arregla todos). Los que la tienen escrita en su propia ficha van aparte, por nombre:
 *   ponerla en la categoría no los cambia (Codex r5 #1).
 * - Las ligas sólo para quien puede abrir y guardar el menú (Codex r4 #3); llevan `from` para que la flecha de la ficha regrese aquí.
 */
export function ProductosSinClaveAviso({
  datos,
  puedeEditarMenu,
  basePath,
}: {
  datos: ProductosSinClaveSat
  puedeEditarMenu: boolean
  basePath: string
}) {
  const { t } = useTranslation('cfdi')
  const location = useLocation()
  if (!(datos.total > 0)) return null

  const liga = (to: string, etiqueta: string): ReactNode =>
    puedeEditarMenu ? (
      <Link to={to} state={{ from: location.pathname }} className="font-medium underline underline-offset-2">
        {etiqueta}
      </Link>
    ) : (
      <span className="font-medium">{etiqueta}</span>
    )
  const lista = (items: Array<{ key: string; nodo: ReactNode }>, hayMas: boolean) => (
    <>
      {items.map((it, i) => (
        <Fragment key={it.key}>
          {i > 0 && ', '}
          {it.nodo}
        </Fragment>
      ))}
      {hayMas ? ` ${t('list.productosSinClave.yOtros')}` : '.'}
    </>
  )

  const enCategorias = datos.categorias.reduce((n, c) => n + c.productos, 0)
  const ficha = datos.enSuFicha

  return (
    <div
      role="status"
      data-testid="aviso-productos-sin-clave"
      className="mb-4 flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        <p>{t('list.productosSinClave.aviso', { count: datos.total })}</p>
        {datos.categorias.length > 0 && (
          <p>
            {t('list.productosSinClave.categorias')}{' '}
            {lista(
              datos.categorias.map(c => ({
                key: c.id,
                nodo: liga(
                  `${basePath}/menumaker/categories/${c.id}`,
                  t('list.productosSinClave.categoria', { nombre: c.nombre, count: c.productos }),
                ),
              })),
              datos.total - ficha.total > enCategorias,
            )}
          </p>
        )}
        {ficha.total > 0 && (
          <p data-testid="aviso-productos-sin-clave-en-ficha">
            {t('list.productosSinClave.enSuFicha', { count: ficha.total })}{' '}
            {lista(
              ficha.productos.map(p => ({ key: p.id, nodo: liga(`${basePath}/menumaker/products/${p.id}`, p.nombre) })),
              ficha.total > ficha.productos.length,
            )}
          </p>
        )}
        {datos.sugerencia && (
          <p>{t('list.productosSinClave.sugerencia', { clave: datos.sugerencia.clave, descripcion: datos.sugerencia.descripcion })}</p>
        )}
        {!puedeEditarMenu && <p>{t('list.productosSinClave.sinPermiso')}</p>}
      </div>
    </div>
  )
}
