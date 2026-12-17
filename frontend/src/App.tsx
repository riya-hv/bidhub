import { useEffect, useState } from 'react'
import Login from './pages/Login'
import Auctions from './pages/Auctions'
import AuctionDetail from './pages/AuctionDetail'
import {
  ApiError,
  getStoredUser,
  getToken,
  logout,
  SESSION_EXPIRED_EVENT,
  verifySession,
  type Auction,
  type User,
} from './services/api'
import './App.css'

type DashboardSection = 'auctions' | 'admin'

function App() {
  const [user, setUser] = useState<User | null>(() =>
    getToken() ? getStoredUser() : null
  )
  const [selectedAuction, setSelectedAuction] = useState<Auction | null>(null)
  const [activeSection, setActiveSection] = useState<DashboardSection>('auctions')
  const [authReady, setAuthReady] = useState(
    () => !getToken() || !getStoredUser()
  )
  const [authNotice, setAuthNotice] = useState('')

  useEffect(() => {
    let active = true
    const token = getToken()
    const storedUser = getStoredUser()

    if (!token || !storedUser) {
      if (token && !storedUser) logout()
      return
    }

    verifySession()
      .then((session) => {
        if (active) {
          setUser({ ...storedUser, id: session.id, role: session.role })
        }
      })
      .catch((err: unknown) => {
        if (!active) return

        const sessionExpired = err instanceof ApiError && err.status === 401
        if (sessionExpired) {
          logout()
        }
        setUser(null)
        setAuthNotice(
          sessionExpired
            ? 'Your session expired. Please sign in again.'
            : err instanceof Error
              ? `Could not restore your session. ${err.message}`
              : 'Could not restore your session. Please sign in again.'
        )
      })
      .finally(() => {
        if (active) setAuthReady(true)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    function handleSessionExpired() {
      logout()
      setUser(null)
      setSelectedAuction(null)
      setActiveSection('auctions')
      setAuthNotice('Your session expired. Please sign in again.')
      setAuthReady(true)
    }

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
    }
  }, [])

  function handleLoginSuccess(authenticatedUser: User) {
    setUser(authenticatedUser)
    setAuthNotice('')
    setActiveSection('auctions')
  }

  function handleLogout() {
    logout()
    setUser(null)
    setSelectedAuction(null)
    setActiveSection('auctions')
    setAuthNotice('')
  }

  if (!authReady) {
    return <main className="session-loading">Restoring your BidHub session...</main>
  }

  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} notice={authNotice} />
  }

  const showAdminDashboard =
    user.role === 'ADMIN' && activeSection === 'admin'

  return (
    <div className="app-shell">
      <header className="app-header">
        <button
          className="brand app-brand"
          type="button"
          onClick={() => {
            setSelectedAuction(null)
            setActiveSection('auctions')
          }}
          aria-label="BidHub home"
        >
          <span className="brand-icon">B</span>
          <span>Bid<span className="brand-highlight">Hub</span></span>
        </button>

        <nav className="app-nav" aria-label="Main navigation">
          <button
            className={activeSection === 'auctions' ? 'active' : ''}
            type="button"
            onClick={() => {
              setSelectedAuction(null)
              setActiveSection('auctions')
            }}
          >
            Auctions
          </button>
          {user.role === 'ADMIN' && (
            <button
              className={activeSection === 'admin' ? 'active' : ''}
              type="button"
              onClick={() => {
                setSelectedAuction(null)
                setActiveSection('admin')
              }}
            >
              Admin dashboard
            </button>
          )}
        </nav>

        <div className="app-user">
          <span>
            {user.name} <strong>{user.role}</strong>
          </span>
          <button className="logout-button" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      {selectedAuction ? (
        <AuctionDetail
          auctionId={selectedAuction.id}
          userRole={user.role}
          onBack={() => setSelectedAuction(null)}
        />
      ) : (
        <Auctions
          key={activeSection}
          onSelectAuction={setSelectedAuction}
          userRole={user.role}
          showAdminTools={showAdminDashboard}
        />
      )}
    </div>
  )
}

export default App
