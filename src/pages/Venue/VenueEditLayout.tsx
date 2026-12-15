import { createContext, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { NavTabs, type NavTabItem } from '@/components/ui/nav-tabs'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAccess } from '@/hooks/use-access'
import { StaffRole } from '@/types'

// Context para controlar los botones de acción desde las páginas hijas
interface VenueEditContextType {
  setActions: (actions: {
    // Legacy interface (for backwards compatibility)
    onSave?: () => void
    onCancel?: () => void
    isDirty?: boolean
    isLoading?: boolean
    isBusy?: boolean // apaga «Guardar» y «Cancelar» sin decir «Guardando…» (p. ej. mientras sube una imagen)
    canEdit?: boolean
    // New interface (for batch operations like Documents)
    primary?: {
      label: string
      onClick: () => void
      loading?: boolean
      disabled?: boolean
    }
    secondary?: {
      label: string
      onClick: () => void
      disabled?: boolean
    }
  }) => void
}

const VenueEditContext = createContext<VenueEditContextType | undefined>(undefined)

export const useVenueEditActions = () => {
  const context = useContext(VenueEditContext)
  if (!context) {
    throw new Error('useVenueEditActions must be used within VenueEditLayout')
  }
  return context
}

export default function VenueEditLayout() {
  const { fullBasePath } = useCurrentVenue()
  const { t } = useTranslation('venue')
  const { role, can } = useAccess()
  // Pestaña de datos fiscales: gate más estricto que el resto de "local" (ADMIN) — sólo
  // OWNER captura el RFC/razón social con el que Avoqado factura al venue. La ruta ya lo
  // exige vía su propio <AdminProtectedRoute requiredRole={OWNER}>; esto sólo evita mostrar
  // un tab a quien de todas formas rebotaría al entrar.
  const isOwner = role === StaffRole.OWNER || role === StaffRole.SUPERADMIN
  // hz:a3cf9914:D31: un GERENTE con «Editar datos de la sucursal» ya entra aquí; «Documentación» (KYC) sigue siendo de ADMIN o DUEÑO,
  // como su ruta.
  const isAdmin = isOwner || role === StaffRole.ADMIN

  const [actions, setActions] = useState<{
    // Legacy interface
    onSave?: () => void
    onCancel?: () => void
    isDirty?: boolean
    isLoading?: boolean
    isBusy?: boolean // apaga «Guardar» y «Cancelar» sin decir «Guardando…» (p. ej. mientras sube una imagen)
    canEdit?: boolean
    // New interface
    primary?: {
      label: string
      onClick: () => void
      loading?: boolean
      disabled?: boolean
    }
    secondary?: {
      label: string
      onClick: () => void
      disabled?: boolean
    }
  }>({})

  return (
    <VenueEditContext.Provider value={{ setActions }}>
      <div className="flex flex-col min-h-screen bg-background">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex flex-row justify-between w-full px-4 py-3 bg-background/95 backdrop-blur-sm">
          <div className="space-x-3 flex items-center">
            <PageTitleWithInfo
              title={t('edit.title', { defaultValue: 'Información del local' })}
              className="text-xl font-semibold text-foreground"
              tooltip={t('info.edit', {
                defaultValue: 'Actualiza datos de la sucursal, documentos e integraciones.',
              })}
            />
          </div>

          {/* Action Buttons - Support both legacy and new interface */}
          {(actions.onSave || actions.onCancel || actions.primary || actions.secondary) && (
            <div className="space-x-2 flex items-center">
              {/* Legacy interface */}
              {actions.isDirty && actions.onCancel && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={actions.onCancel}
                  disabled={actions.isLoading || actions.isBusy}
                >
                  {t('edit.cancel', { defaultValue: 'Cancel' })}
                </Button>
              )}
              {actions.onSave && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={actions.onSave}
                  disabled={!actions.canEdit || !actions.isDirty || actions.isLoading || actions.isBusy}
                >
                  {actions.isLoading ? t('edit.saving', { defaultValue: 'Saving...' }) : t('edit.save', { defaultValue: 'Save' })}
                </Button>
              )}

              {/* New interface */}
              {actions.secondary && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={actions.secondary.onClick}
                  disabled={actions.secondary.disabled}
                >
                  {actions.secondary.label}
                </Button>
              )}
              {actions.primary && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={actions.primary.onClick}
                  disabled={actions.primary.disabled || actions.primary.loading}
                >
                  {actions.primary.loading ? t('edit.saving', { defaultValue: 'Saving...' }) : actions.primary.label}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Horizontal Navigation */}
        <NavTabs
          className="sticky top-14 bg-background h-14 z-10"
          items={[
            { to: `${fullBasePath}/settings/local/basic-info`, label: t('edit.nav.basicInfo', { defaultValue: 'Información Básica' }) },
            { to: `${fullBasePath}/settings/local/contact-images`, label: t('edit.nav.contactImages', { defaultValue: 'Contacto e Imágenes' }) },
            ...(isAdmin
              ? [
                  {
                    to: `${fullBasePath}/settings/local/documents`,
                    label: t('edit.nav.documents', { defaultValue: 'Documentación' }),
                  } satisfies NavTabItem,
                ]
              : []),
            // El aviso de privacidad del negocio: mismo permiso con el que se edita en Clientes (la ruta también lo exige). D31 (Codex r19 #4):
            // también el de leerlo, que es con el que la página lo carga.
            ...(can('marketing:manage') && can('marketing:read')
              ? [
                  {
                    to: `${fullBasePath}/settings/local/privacy`,
                    label: t('edit.nav.privacy', { defaultValue: 'Aviso de privacidad' }),
                  } satisfies NavTabItem,
                ]
              : []),
            ...(isOwner
              ? [
                  {
                    to: `${fullBasePath}/settings/local/fiscal`,
                    label: t('edit.nav.fiscal', { defaultValue: 'Datos de facturación' }),
                  } satisfies NavTabItem,
                ]
              : []),
          ]}
        />

        {/* Content */}
        <Outlet />
      </div>
    </VenueEditContext.Provider>
  )
}
