import type { GoogleSignupIntent } from '@/lib/googleSignupIntent'

export interface EmailCodeChallenge {
  email: string
  challengeId: string
  signupReceipt?: string
  reused?: boolean
  sentAt: number
  signup?: GoogleSignupIntent
}

const key = (scope: string) => 'avq_email_code_v1:' + scope

/** The code itself never leaves the current form except on submission. */
export function restoreEmailCodeChallenge(scope: string): EmailCodeChallenge | undefined {
  try {
    const raw = sessionStorage.getItem(key(scope))
    if (!raw) return
    const saved: EmailCodeChallenge = JSON.parse(raw)
    if (typeof saved?.email === 'string' && typeof saved.challengeId === 'string' && (saved.signupReceipt || Date.now() - saved.sentAt < 600000)) return saved
    saveEmailCodeChallenge(scope)
  } catch {
    // The flow also works without browser storage.
  }
}

export function saveEmailCodeChallenge(scope: string, challenge?: EmailCodeChallenge) {
  try {
    if (challenge) sessionStorage.setItem(key(scope), JSON.stringify(challenge))
    else sessionStorage.removeItem(key(scope))
  } catch {
    // The flow also works without browser storage.
  }
}
