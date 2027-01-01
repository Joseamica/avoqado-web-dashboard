// src/App.tsx
import React from 'react'
import { RouterProvider } from 'react-router-dom'

import { ReactQueryDevtools } from '@tanstack/react-query-devtools'

// import { EnvironmentIndicator } from './components/EnvironmentIndicator'
import { anotarPagina } from './lib/gtag'
import router from './routes/router'

// Google lee la dirección real si no se le da otra: en cada cambio de página se le da la limpia.
router.subscribe(anotarPagina)

const App: React.FC = () => {
  return (
    <>
      {/* <EnvironmentIndicator /> */}
      <RouterProvider router={router} />
      <ReactQueryDevtools initialIsOpen={false} position="bottom" buttonPosition="relative" i18nIsDynamicList={true} styleNonce="nonce" />
    </>
  )
}

export default App
