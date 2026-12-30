import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

import { cn } from '@/lib/utils'
import { useTranslation } from 'react-i18next'
import { VisuallyHidden } from './visually-hidden'
import { useIsInsideFullScreenModal } from './full-screen-modal'
import { CerrarVentana, ContenidoDeVentana, RaizDeVentana } from './no-cerrar-mientras'

const Dialog = RaizDeVentana

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = CerrarVentana

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 z-50 bg-background/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      className,
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

interface DialogContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  hasTitle?: boolean
  defaultTitle?: string
  /** Custom className for the overlay (useful for z-index when opening dialog above FullScreenModal) */
  overlayClassName?: string
}

const DialogContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, DialogContentProps>(
  ({ className, children, hasTitle, defaultTitle: _defaultTitle = 'Dialog', overlayClassName, ...props }, ref) => {
    const { t } = useTranslation()

    // Auto-detect if we're inside a FullScreenModal and need higher z-index
    const isInsideFullScreenModal = useIsInsideFullScreenModal()
    const aboveModalZIndex = isInsideFullScreenModal ? 'z-[10000]' : ''

    // Check if any child is a DialogTitle
    const hasExplicitTitle = React.Children.toArray(children).some(
      (child) => React.isValidElement(child) && child.type === DialogTitle,
    )

    // Default focus behavior: if no custom handler prevents default, try focusing [data-autofocus]
    const handleOpenAutoFocus: React.ComponentPropsWithoutRef<
      typeof DialogPrimitive.Content
    >['onOpenAutoFocus'] = (event) => {
      props.onOpenAutoFocus?.(event)
      if (event.defaultPrevented) return
      const target = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-autofocus]')
      if (target) {
        event.preventDefault()
        target.focus()
      }
    }

    return (
      <DialogPortal>
        <DialogOverlay className={cn(aboveModalZIndex, overlayClassName)} />
        <ContenidoDeVentana
          ref={ref}
          // Nunca más alta que la pantalla: lo que no cabe se recorre adentro (en un teléfono el botón de guardar quedaba fuera, hz:fefe1a4f:D6).
          // Una lista flotante sin portal se recorta: esa ventana lleva `sm:max-h-none sm:overflow-visible`. Con `p-0`, `overflow-x-hidden`.
          className={cn(
            'fixed left-[50%] top-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full grid-cols-1 max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto border border-border bg-card p-6 text-card-foreground shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:rounded-2xl',
            aboveModalZIndex,
            className,
          )}
          onOpenAutoFocus={handleOpenAutoFocus}
          onCloseAutoFocus={props.onCloseAutoFocus}
        >
          {!hasExplicitTitle && !hasTitle && (
            <VisuallyHidden>
              <DialogTitle>{t('common:dialog_title_default')}</DialogTitle>
            </VisuallyHidden>
          )}
          {children}
          <DialogClose className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-30 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground">
            <X className="w-4 h-4" />
            <span className="sr-only">{t('common:close')}</span>
          </DialogClose>
        </ContenidoDeVentana>
      </DialogPortal>
    )
  },
)
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col space-y-1.5 text-center sm:text-left', className)} {...props} />
)
DialogHeader.displayName = 'DialogHeader'

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)} {...props} />
)
DialogFooter.displayName = 'DialogFooter'

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('text-lg font-semibold leading-none tracking-tight', className)} {...props} />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
