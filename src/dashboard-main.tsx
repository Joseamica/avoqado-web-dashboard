// src/main.tsx
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { LoadingScreen } from './components/spinner'
import { textosListos } from './i18n'
import './index.css'
import './theme.css'
import { capturarBoletoDeAlta } from './lib/boleto-de-alta-capture'
import { captureDemoTourParams } from './lib/demo-tour-capture'
import { capturarLigaDelPlan } from './lib/ligaDelPlan'
import { bajandoTextos } from './lib/idioma'
import { reloadForChunkError } from './lib/lazyWithRetry'
import { initPostHog } from './lib/posthog'
import { avisarDeGuardados } from './lib/avisosDeGuardado'
import { vigilarCostos } from './lib/costosAlDia'
import { crearQueryClient } from './lib/queryClient'

// Avoqado Tour handoff (?demoTour=...): stash + strip BEFORE the router mounts —
// the auth/venue redirects would drop the query string before any hook sees it.
captureDemoTourParams()

// Planes libres D2: la liga de un plan oculto (/setup?plan=… o /signup?plan=…), ANTES del router: sin sesión, `/setup` manda a
// `/login?returnTo=…` y la cuenta nueva vuelve por una URL limpia.
capturarLigaDelPlan()

// Boleto del alta con código (/auth/entrar#boleto=...): guardarlo y borrarlo de la URL ANTES de PostHog,
// que captura la URL. Es una credencial de un solo uso.
capturarBoletoDeAlta()

// PostHog product analytics — no-op unless VITE_POSTHOG_KEY is set
initPostHog()

// Handle Vite preload errors (CSS/JS chunks missing after deploy)
// Vite emits this event when a dynamic import's preloaded dependency fails to load
// Si lo que falló son los textos de otro idioma, no: recargar borraría lo que la persona llevaba escrito.
window.addEventListener('vite:preloadError', () => {
  if (!bajandoTextos()) reloadForChunkError()
})

const queryClient = crearQueryClient()
vigilarCostos(queryClient)
avisarDeGuardados()
const showLoaderPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).get('loaderPreview') === '1'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Failed to find the root element')

const root = ReactDOM.createRoot(rootElement)

// Mientras bajan los textos se queda la espera de `index.html`.
void textosListos.then(() =>
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>{showLoaderPreview ? <LoadingScreen /> : <App />}</QueryClientProvider>
      </ErrorBoundary>
    </React.StrictMode>,
  ),
)
