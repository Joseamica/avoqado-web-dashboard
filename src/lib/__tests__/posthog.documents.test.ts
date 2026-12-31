import { beforeEach, describe, expect, it, vi } from 'vitest'
const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  startSessionRecording: vi.fn(),
  stopSessionRecording: vi.fn(),
  set_config: vi.fn(),
  get_property: vi.fn(),
  register: vi.fn(),
}))
vi.mock('posthog-js', () => ({ default: sdk }))
beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  vi.stubEnv('VITE_POSTHOG_KEY', 'test-key')
  history.replaceState({}, '', '/login')
})
describe('analytics guard for private document navigation', () => {
  it('does not initialize PostHog on a document route', async () => {
    history.replaceState({}, '', '/documentos/request#token=' + 'a'.repeat(64))
    const analytics = await import('../posthog')
    analytics.initPostHog()
    analytics.track('should-not-send')
    analytics.startSessionReplay()
    expect(sdk.init).not.toHaveBeenCalled()
    expect(sdk.capture).not.toHaveBeenCalled()
    expect(sdk.startSessionRecording).not.toHaveBeenCalled()
  })
  it('removes auth parameters from event and initial URLs without losing the ad', async () => {
    const analytics = await import('../posthog')
    analytics.initPostHog()
    const signup = '/signup?utm_content=cafe'
    const event = sdk.init.mock.calls[0][1].before_send({
      event: '$pageview',
      properties: {
        $current_url: 'https://dashboard.example/auth/verify-email?email=demo%40example.com',
        $referrer: signup,
        $set_once: { $initial_current_url: '/auth/google/callback?code=secret&state=state' },
      },
    })
    expect(event.properties.$current_url).toBe('https://dashboard.example/auth/verify-email')
    expect(event.properties.$referrer).toBe(signup)
    expect(event.properties.$set_once.$initial_current_url).toBe('/auth/google/callback')
  })
  it('cleans the first page PostHog keeps, which it also sends outside before_send', async () => {
    const analytics = await import('../posthog')
    analytics.initPostHog()
    sdk.get_property.mockReturnValueOnce({ r: '$direct', u: 'https://d.example/auth/reset-password/llave?utm_source=meta&email=a%40b.c' })
    sdk.init.mock.calls[0][1].before_send({ event: '$pageview', properties: {} })
    expect(sdk.register).toHaveBeenCalledExactlyOnceWith({
      $initial_person_info: { r: '$direct', u: 'https://d.example/auth/reset-password/[oculto]?utm_source=meta' },
    })
  })
  it('cleans the stored first page at init: a background tab asks for flags before any event', async () => {
    sdk.get_property.mockReturnValueOnce({ r: '$direct', u: 'https://d.example/receipts/public/llave' })
    const analytics = await import('../posthog')
    analytics.initPostHog()
    expect(sdk.register).toHaveBeenCalledExactlyOnceWith({
      $initial_person_info: { r: '$direct', u: 'https://d.example/receipts/public/[oculto]' },
    })
  })
  it('keeps off, from here, what PostHog could switch on remotely and before_send does not clean', async () => {
    const analytics = await import('../posthog')
    analytics.initPostHog()
    const config = sdk.init.mock.calls[0][1]
    expect(config.capture_heatmaps).toBe(false)
    expect(config.capture_performance).toEqual({ web_vitals: false })
    expect(config.logs.beforeSend({ body: 'x' })).toBeNull()
  })
  it('drops SDK pageviews/autocapture and wrapper events when navigating from an initialized app', async () => {
    const analytics = await import('../posthog')
    analytics.initPostHog()
    expect(sdk.init).toHaveBeenCalledOnce()
    const config = sdk.init.mock.calls[0][1]
    const event = { event: '$autocapture', properties: { $current_url: '/login' } }
    expect(config.before_send(event)).toBe(event)
    history.replaceState({}, '', '/documentos/request#token=' + 'a'.repeat(64))
    window.dispatchEvent(new Event('avoqado:private-documents'))
    expect(sdk.stopSessionRecording).toHaveBeenCalled()
    expect(sdk.set_config).toHaveBeenCalledWith({
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
    })
    analytics.track('should-not-send')
    analytics.startSessionReplay()
    expect(config.before_send(event)).toBeNull()
    expect(sdk.capture).not.toHaveBeenCalled()
    expect(sdk.startSessionRecording).not.toHaveBeenCalled()
  })
  it('does not emit Google or OpenAI Ads conversions on a document route', async () => {
    const gtag = vi.fn()
    const oaiq = vi.fn()
    Object.assign(window, { gtag, oaiq })
    history.replaceState({}, '', '/documentos/request')
    const analytics = await import('../gtag')
    analytics.trackSignup()
    analytics.trackPurchase(22)
    expect(gtag).not.toHaveBeenCalled()
    expect(oaiq).not.toHaveBeenCalled()
  })
})
