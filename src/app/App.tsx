import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Route, Routes } from 'react-router-dom'
import { supabase, supabaseConfigError } from '../lib/supabase'
import { HomePage } from '../pages/HomePage'

const Messenger = lazy(() => import('../pages/Messenger').then((module) => ({ default: module.Messenger })))

function Application() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [recovering, setRecovering] = useState(() => sessionStorage.getItem('password-recovery') === 'true')

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }
    let active = true
    const { data: subscription } = supabase.auth.onAuthStateChange((event, next) => {
      if (active) {
        if (event === 'PASSWORD_RECOVERY') {
          sessionStorage.setItem('password-recovery', 'true')
          setRecovering(true)
        }
        if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !next)) {
          sessionStorage.removeItem('password-recovery')
          setRecovering(false)
        }
        setSession(next)
        setLoading(false)
      }
    })
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setLoading(false)
    })
    return () => {
      active = false
      subscription.subscription.unsubscribe()
    }
  }, [])

  if (supabaseConfigError) return <HomePage />
  if (loading) return <main className="screen-message">Loading your session…</main>
  if (error) return <main className="screen-message" role="alert">{error}</main>
  if (session && recovering) return <RecoveryScreen onDone={() => { sessionStorage.removeItem('password-recovery'); setRecovering(false) }} />
  return session ? <Suspense fallback={<main className="screen-message">Loading conversations…</main>}><Messenger key={session.user.id} session={session} /></Suspense> : <AuthScreen />
}

function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (mode === 'forgot') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
        if (resetError) setError(resetError.message)
        else setNotice('If an account exists for this email, you’ll receive a password reset link.')
      } else {
        const result = mode === 'register'
          ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
          : await supabase.auth.signInWithPassword({ email, password })
        if (result.error) setError(result.error.message)
        else if (mode === 'register' && !result.data.session) setNotice('Check your email for a confirmation link, then sign in.')
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Authentication failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function changeMode(next: 'login' | 'register' | 'forgot') {
    setMode(next)
    setError('')
    setNotice('')
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="auth-mark">✳</div>
        <p className="eyebrow-text">A SPACE FOR CONVERSATION</p>
        <h1>{mode === 'register' ? 'Join the conversation.' : mode === 'forgot' ? 'Reset your password.' : 'Welcome back.'}</h1>
        <p className="muted">{mode === 'register' ? 'Create your account to get started.' : mode === 'forgot' ? 'We’ll email you a reset link.' : 'Sign in to pick up where you left off.'}</p>
        <form onSubmit={submit} className="form-stack">
          <label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {mode !== 'forgot' && <label>Password<input type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-notice" role="status">{notice}</p>}
          <button className="primary-button" disabled={busy}>{busy ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}</button>
        </form>
        {mode === 'login' && <button className="text-button auth-link" type="button" onClick={() => changeMode('forgot')}>Forgot password?</button>}
        <button className="text-button auth-link" type="button" onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'New here? Create an account' : 'Back to sign in'}
        </button>
        <p className="privacy-note">Messages are protected by access controls, but are not end-to-end encrypted.</p>
      </div>
    </main>
  )
}

function RecoveryScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!supabase) return
    if (password !== confirmation) { setError('Passwords do not match.'); return }
    setError('')
    setBusy(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) setError(updateError.message)
      else onDone()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Password update failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!supabase) return
    setError('')
    setBusy(true)
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
      if (signOutError) setError(signOutError.message)
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Sign-out failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="auth-page"><div className="auth-card">
    <div className="auth-mark">✳</div>
    <p className="eyebrow-text">ACCOUNT RECOVERY</p>
    <h1>Choose a new password.</h1>
    <form className="form-stack" onSubmit={(event) => { void submit(event) }}>
      <label>New password<input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>Confirm password<input type="password" autoComplete="new-password" minLength={6} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
    </form>
    <button className="text-button auth-link" disabled={busy} onClick={() => { void cancel() }}>Cancel and sign out</button>
  </div></main>
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Application />} />
      <Route path="*" element={<main className="screen-message"><h1>Page not found</h1><a href="/">Return home</a></main>} />
    </Routes>
  )
}
