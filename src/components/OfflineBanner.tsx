import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff, ServerCrash, RefreshCw, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getConnectionStatus, subscribeToConnection } from '@/api'

/**
 * Simple offline/server-down banner (Slack/Figma pattern)
 * Shows at top of page when:
 * - Browser is offline (no internet)
 * - Server is unreachable (API calls failing)
 * - Un guardado lleva más de lo normal (hz:dffff673:D9): neutra, sin botones. Si no hay conexión y queda uno por confirmar, dice qué va a
 *   pasar y no ofrece «Reintentar», que recarga la página.
 * Auto-hides when connection is restored
 * Sets --offline-banner-height CSS variable for layout adjustment
 *
 * Capa `z-40` (E6a-fix4 C-n1): ENCIMA del contenido de la página (la barra lateral y las cabeceras fijas son `z-10`, y el layout
 * deja su espacio con `--offline-banner-height`) y DEBAJO de toda capa de diálogo (Dialog, AlertDialog, Sheet y FullScreenModal
 * son `z-50`). Con `z-[100]` tapaba la cabecera de las ventanas de pantalla completa: la X y el botón de confirmar.
 */
export function OfflineBanner() {
  const { t } = useTranslation()
  const [status, setStatus] = useState(getConnectionStatus)
  const bannerRef = useRef<HTMLDivElement>(null)
  const visible = !status.isConnected || status.tarda

  useEffect(() => {
    // Subscribe to connection changes
    const unsubscribe = subscribeToConnection(() => {
      setStatus(getConnectionStatus())
    })
    return () => {
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const updateHeight = () => {
      const height = bannerRef.current?.offsetHeight || 0
      document.documentElement.style.setProperty('--offline-banner-height', `${height}px`)
    }

    if (visible) {
      // Wait for render
      requestAnimationFrame(() => {
        updateHeight()
      })

      const observer = new ResizeObserver(updateHeight)
      if (bannerRef.current) {
        observer.observe(bannerRef.current)
      }
      window.addEventListener('resize', updateHeight)

      return () => {
        observer.disconnect()
        window.removeEventListener('resize', updateHeight)
        document.documentElement.style.removeProperty('--offline-banner-height')
      }
    } else {
      document.documentElement.style.removeProperty('--offline-banner-height')
    }
  }, [visible])

  if (!visible) return null

  if (status.isConnected) {
    return (
      <div
        ref={bannerRef}
        role="status"
        className="bg-muted text-foreground border-b px-4 py-2 fixed top-0 left-0 right-0 z-40 flex items-center justify-center gap-2 text-sm"
      >
        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
        {t('guardado.tarda')}
      </div>
    )
  }

  const isOffline = !status.isOnline

  return (
    <div
      ref={bannerRef}
      className="bg-destructive text-destructive-foreground border-b border-destructive/20 px-4 py-2 fixed top-0 left-0 right-0 z-40"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm">
          {isOffline ? (
            <WifiOff className="h-4 w-4 text-destructive-foreground" />
          ) : (
            <ServerCrash className="h-4 w-4 text-destructive-foreground" />
          )}
          <span className="font-medium">{isOffline ? t('errors.offline') : t('errors.serverUnavailable')}</span>
          {status.pendiente ? (
            <span>{t('guardado.pendiente')}</span>
          ) : (
            <span className="opacity-90 hidden sm:inline">
              {isOffline ? t('errors.offlineDescription') : t('errors.serverUnavailableDescription')}
            </span>
          )}
        </div>
        {/* Reloading the signup page loses the password and consent; reloading an invitation that was just accepted says it was
            already used. Retry from the form itself. */}
        {!status.pendiente && !/^\/(signup|invite\/[^/]+)\/?$/.test(window.location.pathname) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.location.reload()}
            className="text-destructive-foreground hover:text-destructive-foreground hover:bg-destructive-foreground/10"
          >
            <RefreshCw className="h-4 w-4 mr-1" />
            {t('errors.retry')}
          </Button>
        )}
      </div>
    </div>
  )
}
