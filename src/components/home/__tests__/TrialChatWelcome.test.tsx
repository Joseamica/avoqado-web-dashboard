import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { track } from '@/lib/posthog'
import { readTrialWelcome, saveTrialWelcome } from '@/lib/trialWelcome'
import { TrialChatWelcome } from '../TrialChatWelcome'

vi.mock('@/lib/posthog', () => ({ track: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const button = (name: string) => screen.getByRole('button', { name })
const key = 'trial-welcome:user:venue'
const mount = () =>
  render(
    <StrictMode>
      <TrialChatWelcome storageKey={key} initial="new" />
    </StrictMode>,
  )
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  sessionStorage.removeItem(key)
  vi.clearAllMocks()
})

describe('TrialChatWelcome', () => {
  it('retains the tour target and allows skipping straight to instructions', () => {
    const {container}=mount()
    expect(container.querySelector('[data-tour="home-chatbot-overview"]')).toBeVisible()
    fireEvent.click(button('trialChat.connect'))
    expect(screen.getByRole('link')).toBeVisible()
    expect(document.querySelector('video')).toBeNull()
  })

  it('does not preload or count a play on open, and separates views from outbound clicks', () => {
    mount()
    expect(track).toHaveBeenCalledTimes(1)
    expect(document.querySelector('video')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button('trialChat.watch'))
    const video = document.querySelector('video')!
    expect(video).toHaveAttribute('playsinline')
    expect(track).not.toHaveBeenCalledWith('trial_chat_video_started')
    fireEvent.playing(video)
    fireEvent.playing(video)
    expect(vi.mocked(track).mock.calls.filter(([e]) => e === 'trial_chat_video_started')).toHaveLength(1)
    fireEvent.ended(video)
    expect(track).toHaveBeenCalledWith('trial_chat_video_ended')
    fireEvent.click(button('trialChat.connect'))
    expect(document.querySelector('video')).toBeNull()
    expect(track).toHaveBeenCalledWith('trial_chat_guide_opened', { from: 'ended' })
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://chatgpt.com/apps/')
    fireEvent.click(button('Claude'))
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://claude.ai/directory/connectors/avoqado')
    const link = screen.getByRole('link')
    link.addEventListener('click', e => e.preventDefault())
    fireEvent.click(link)
    expect(track).toHaveBeenLastCalledWith('trial_chat_directory_opened', { provider: 'Claude' })
  })

  it('keeps instructions available after a video error and remembers dismissal', () => {
    mount()
    fireEvent.click(button('trialChat.watch'))
    fireEvent.error(document.querySelector('video')!)
    expect(screen.getByText('trialChat.error')).toBeVisible()
    fireEvent.click(button('trialChat.connect'))
    expect(button('ChatGPT')).toBeVisible()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(readTrialWelcome(key)).toBe('compact')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button('trialChat.connect'))
    expect(screen.getByRole('link')).toBeVisible()
    expect(document.querySelector('video')).toBeNull()
  })
  it('can be minimized without opening a dialog or loading the video', () => {
    mount()
    fireEvent.click(button('trialChat.hide'))
    expect(readTrialWelcome(key)).toBe('compact')
    expect(button('trialChat.connect')).toBeVisible()
    expect(button('trialChat.watch')).toBeVisible()
    expect(document.querySelector('video')).toBeNull()
  })
  it('cannot block signup or Home when session storage is unavailable', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('unavailable')
    })
    expect(() => saveTrialWelcome(key, 'new')).not.toThrow()
    expect(readTrialWelcome(key)).toBeNull()
  })
})
