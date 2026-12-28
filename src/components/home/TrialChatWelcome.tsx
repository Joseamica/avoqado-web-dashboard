import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ArrowUpRight, Play, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { track } from '@/lib/posthog'
import { saveTrialWelcome } from '@/lib/trialWelcome'

const directories = {
  ChatGPT: 'https://chatgpt.com/apps/',
  Claude: 'https://claude.ai/directory/connectors/avoqado',
}

function ConnectSteps() {
  const { t } = useTranslation('home')
  const [provider, setProvider] = useState<keyof typeof directories>('ChatGPT')
  return (
    <>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="group" aria-label={t('trialChat.choose')}>
        {(['ChatGPT', 'Claude'] as const).map(name => (
          <button
            type="button"
            key={name}
            data-tour={name === 'ChatGPT' ? 'trial-chat-chatgpt' : 'trial-chat-claude'}
            aria-pressed={provider === name}
            className="min-h-11 rounded-lg text-sm font-semibold text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
            onClick={() => setProvider(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <ol aria-live="polite" className="space-y-3 text-sm leading-snug sm:space-y-4 sm:leading-relaxed">
        {[provider === 'ChatGPT' ? t('trialChat.chatgpt') : t('trialChat.claude'), t('trialChat.authorize'), t('trialChat.ask')].map(
          (step, index) => (
            <li className="flex gap-3" key={index}>
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-muted font-medium">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ),
        )}
      </ol>
      <Button asChild className="min-h-11 rounded-xl">
        <a
          data-tour="trial-chat-directory"
          href={directories[provider]}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('trial_chat_directory_opened', { provider })}
        >
          {t('trialChat.open', { provider })}
          <ArrowUpRight aria-hidden className="size-4" />
        </a>
      </Button>
      <p className="text-xs leading-relaxed text-muted-foreground">{t('trialChat.help')}</p>
    </>
  )
}

export function TrialChatWelcome({ storageKey, initial }: { storageKey: string; initial: 'new' | 'compact' }) {
  const { t } = useTranslation('home')
  const [compact, setCompact] = useState(initial === 'compact')
  const [screen, setScreen] = useState<'video' | 'guide' | null>(null)
  const [playback, setPlayback] = useState<'loading' | 'ready' | 'playing' | 'ended' | 'error'>('loading')
  const seen = useRef(false)
  const started = useRef(false)
  const opener = useRef<HTMLButtonElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!compact && !seen.current) {
      seen.current = true
      track('trial_chat_invitation_viewed')
    }
  }, [compact])

  function play() {
    started.current = false
    setPlayback('loading')
    setScreen('video')
  }
  function guide() {
    track('trial_chat_guide_opened', { from: screen === 'video' ? playback : 'invitation' })
    setScreen('guide')
    heading.current?.focus()
  }
  function minimize() {
    saveTrialWelcome(storageKey, 'compact')
    setCompact(true)
  }

  return (
    <>
      <section
        aria-label={t('trialChat.title')}
        className={
          compact
            ? 'mb-2'
            : 'relative isolate mb-4 overflow-hidden rounded-2xl bg-chat-cover px-5 pb-2 pt-5 text-chat-cover-foreground max-[360px]:px-4 sm:px-7 sm:py-5'
        }
      >
        {!compact && (
          <div className="flex items-center justify-between gap-3">
            <span className="relative flex flex-col items-start gap-2 sm:pr-4">
              <span className="text-xs font-semibold tracking-normal text-chat-accent sm:text-sm">{t('trialChat.title')}</span>
              <span className="max-w-[16em] text-balance text-[21px] font-semibold leading-[1.12] tracking-tight sm:text-3xl">
                {t('trialChat.question')}
              </span>
            </span>
            <span aria-hidden className="relative mr-1 mt-4 flex w-[23%] shrink-0 items-center justify-center sm:mr-[7%] sm:mt-0">
              <span className="absolute -z-10 flex h-24 w-[160%] items-end justify-center gap-[4%] opacity-60 sm:h-44">
                {[20, 40, 31, 66, 48, 79, 100, 62, 70, 45, 24].map((height, i) => (
                  <span
                    key={i}
                    className="h-full w-[6%] rounded-t-full bg-linear-to-t from-transparent to-chat-chart"
                    style={{ height: height + '%' }}
                  />
                ))}
              </span>
              <span className="relative grid size-14 shrink-0 place-items-center rounded-full bg-chat-accent text-chat-cover shadow-lg ring-8 ring-emerald-50/10 sm:size-[72px]">
                <Play className="ml-1 size-6 fill-current sm:size-7" />
              </span>
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm max-[360px]:text-xs">
          <button
            type="button"
            data-tour="trial-chat-watch"
            aria-haspopup="dialog"
            className={
              'flex min-h-11 items-center gap-2 font-medium hover:underline ' +
              (compact ? '' : 'after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-inset')
            }
            onClick={event => {
              opener.current = event.currentTarget
              play()
            }}
          >
            {compact && <Play aria-hidden className="size-4 fill-current" />}
            {t('trialChat.watch')}
          </button>
          <button
            type="button"
            data-tour="home-chatbot-overview"
            aria-haspopup="dialog"
            className={'relative flex min-h-11 items-center gap-1 font-semibold hover:underline ' + (compact ? '' : 'text-chat-accent')}
            onClick={event => {
              opener.current = event.currentTarget
              guide()
            }}
          >
            {t('trialChat.connect')}
            <ArrowRight aria-hidden className="size-4" />
          </button>
        </div>
        {!compact && (
          <button
            type="button"
            aria-label={t('trialChat.hide')}
            className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-full text-chat-cover-foreground/90 hover:text-lime-200"
            onClick={() => {
              minimize()
              track('trial_chat_invitation_dismissed')
            }}
          >
            <X aria-hidden className="size-5" />
          </button>
        )}
      </section>
      <Dialog
        open={screen !== null}
        onOpenChange={open => {
          if (open) return
          track('trial_chat_closed', { screen })
          setScreen(null)
          minimize()
        }}
      >
        <DialogContent
          className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg gap-4 overflow-y-auto rounded-2xl p-4 sm:p-6"
          onCloseAutoFocus={event => {
            event.preventDefault()
            opener.current?.focus()
          }}
        >
          <DialogTitle tabIndex={-1} ref={heading} className="pr-7 text-base leading-snug outline-none sm:text-lg">
            {screen === 'guide' ? t('trialChat.connectTitle') : t('trialChat.title')}
          </DialogTitle>
          <DialogDescription className={screen === 'guide' ? '' : 'sr-only'}>
            {screen === 'guide' ? t('trialChat.choose') : t('trialChat.transcript')}
          </DialogDescription>
          {screen === 'guide' && <ConnectSteps />}
          {screen === 'video' && (
            <>
              {playback === 'error' ? (
                <p role="status" className="rounded-xl bg-muted p-4 text-sm">
                  {t('trialChat.error')}
                </p>
              ) : (
                <div className="relative overflow-hidden rounded-xl bg-chat-cover">
                  <video
                    controls
                    muted
                    autoPlay
                    playsInline
                    preload="none"
                    aria-label={t('trialChat.transcript')}
                    className="aspect-[6/5] max-h-[52dvh] w-full"
                    src="/videos/avoqado-chat-v1.mp4"
                    onLoadedData={() => setPlayback(current => (current === 'loading' ? 'ready' : current))}
                    onPlaying={() => {
                      setPlayback('playing')
                      if (!started.current) {
                        started.current = true
                        track('trial_chat_video_started')
                      }
                    }}
                    onEnded={() => {
                      started.current = false
                      setPlayback('ended')
                      track('trial_chat_video_ended')
                    }}
                    onError={() => {
                      setPlayback('error')
                      track('trial_chat_video_error')
                    }}
                  />
                  {playback === 'loading' && (
                    <span
                      role="status"
                      className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-chat-cover-foreground"
                    >
                      {t('trialChat.loading')}
                    </span>
                  )}
                </div>
              )}
              <Button
                type="button"
                className={
                  'min-h-12 w-full rounded-xl text-base ' +
                  (playback === 'ended' ? 'bg-chat-accent text-chat-cover hover:bg-chat-accent/90' : '')
                }
                data-tour="trial-chat-connect"
                onClick={guide}
              >
                {t('trialChat.connect')}
                <ArrowRight aria-hidden className="size-4" />
              </Button>
              {playback === 'error' && (
                <Button type="button" variant="ghost" data-tour="trial-chat-retry" onClick={play}>
                  <RotateCcw aria-hidden className="size-4" />
                  {t('trialChat.retry')}
                </Button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
