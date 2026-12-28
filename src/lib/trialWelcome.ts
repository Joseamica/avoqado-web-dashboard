// Presentation only. Never use this tab's hint for billing or authorization.
export function trialWelcomeKey(userId?: string, venueId?: string | null) {
  return userId && venueId ? 'trial-welcome:' + userId + ':' + venueId : null
}

export function readTrialWelcome(key: string | null) {
  try {
    const value = key && sessionStorage.getItem(key)
    return value === 'new' || value === 'compact' ? value : null
  } catch {
    return null
  }
}

export function saveTrialWelcome(key: string, state: 'new' | 'compact') {
  try {
    sessionStorage.setItem(key, state)
  } catch {
    // Private browsing must never prevent a successful signup.
  }
}
