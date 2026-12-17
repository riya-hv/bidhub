
import { useState, type FormEvent } from 'react'
import { login, register, type User } from '../services/api'

interface LoginProps {
  onLoginSuccess: (user: User) => void
  notice?: string
}

function Login({ onLoginSuccess, notice = '' }: LoginProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)

    try {
      if (mode === 'register') {
        await register(name, email, password)
        setMode('login')
        setName('')
        setPassword('')
        setSuccess('Account created. Sign in to continue.')
      } else {
        const result = await login(email, password)
        onLoginSuccess(result.user)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand">
          <div className="brand-icon">B</div>
          <span>Bid<span className="brand-highlight">Hub</span></span>
        </div>

        <div className="login-heading">
          <p className="eyebrow">
            {mode === 'login' ? 'WELCOME BACK' : 'JOIN BIDHUB'}
          </p>
          <h1>{mode === 'login' ? 'Sign in to BidHub' : 'Create your account'}</h1>
          <p className="subtitle">
            {mode === 'login'
              ? 'Enter your credentials to access your auction dashboard.'
              : 'Create a bidder account to start joining auctions.'}
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === 'register' && (
            <>
              <label htmlFor="name">Full name</label>
              <input
                id="name"
                type="text"
                autoComplete="name"
                minLength={2}
                maxLength={100}
                placeholder="Your name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </>
          )}

          <label htmlFor="email">Email address</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            maxLength={255}
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'register' ? 8 : undefined}
            maxLength={72}
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />

          {notice && <p className="auth-notice">{notice}</p>}
          {error && <div className="error-message">{error}</div>}
          {success && <p className="auth-success">{success}</p>}

          <button type="submit" disabled={loading}>
            {loading
              ? mode === 'login'
                ? 'Signing in...'
                : 'Creating account...'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
            {!loading && <span> →</span>}
          </button>
        </form>

        <button
          className="auth-mode-toggle"
          type="button"
          onClick={() => {
            setMode((current) => current === 'login' ? 'register' : 'login')
            setError('')
            setSuccess('')
          }}
        >
          {mode === 'login'
            ? 'New to BidHub? Create an account'
            : 'Already have an account? Sign in'}
        </button>

        <div className="login-footer">
          Secure access to your BidHub account
        </div>
      </section>

      <footer className="page-footer">
        BIDHUB <span>•</span> EVERY BID COUNTS
      </footer>
    </main>
  )
}

export default Login

