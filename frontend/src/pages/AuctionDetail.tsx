import { useEffect, useRef, useState, type FormEvent } from 'react'
import { io, type Socket } from 'socket.io-client'
import {
  getDisplayAuctionStatus,
  getAuctionById,
  getBidHistory,
  getToken,
  SESSION_EXPIRED_EVENT,
  SOCKET_BASE_URL,
  submitBid,
  type AcceptedBid,
  type Auction,
  type UserRole,
} from '../services/api'

interface AuctionDetailProps {
  auctionId: string
  userRole: UserRole
  onBack: () => void
}

interface LiveBidEvent {
  eventId: string
  auctionId: string
  auctionVersion: number
  bidId: string
  acceptedSequence: number
  amountPaise: number
  currentPricePaise: number
  bidderId: string
}

interface AuctionEndedEvent {
  auctionId: string
  auctionVersion: number
  winnerId: string | null
  finalPricePaise: number
}

function formatPrice(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  })
}

function formatDate(date: string): string {
  return new Date(date).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function AuctionDetail({
  auctionId,
  userRole,
  onBack,
}: AuctionDetailProps) {
  const [auction, setAuction] = useState<Auction | null>(null)
  const [bidHistory, setBidHistory] = useState<AcceptedBid[]>([])
  const [bidAmount, setBidAmount] = useState('')
  const [loading, setLoading] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [liveError, setLiveError] = useState('')
  const [message, setMessage] = useState('')
  const [socketState, setSocketState] = useState<
    'connecting' | 'connected' | 'disconnected'
  >(() => getToken() ? 'connecting' : 'disconnected')
  const [reloadKey, setReloadKey] = useState(0)
  const historyRequestId = useRef(0)

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true

    async function loadAuction() {
      try {
        const data = await getAuctionById(auctionId)
        if (active) setAuction(data)
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Could not load auction.'
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    async function loadHistory() {
      const requestId = ++historyRequestId.current
      setHistoryError('')

      try {
        const bids = await getBidHistory(auctionId)
        if (active && requestId === historyRequestId.current) {
          setBidHistory(bids)
        }
      } catch (err) {
        if (active && requestId === historyRequestId.current) {
          setHistoryError(
            err instanceof Error
              ? err.message
              : 'Could not load bid history.'
          )
        }
      } finally {
        if (active && requestId === historyRequestId.current) {
          setHistoryLoading(false)
        }
      }
    }

    void loadAuction()
    void loadHistory()

    return () => {
      active = false
    }
  }, [auctionId, reloadKey])

  useEffect(() => {
    const token = getToken()
    if (!token) return

    let active = true
    const socket: Socket = io(SOCKET_BASE_URL, { auth: { token } })

    function handleConnect() {
      setSocketState('connected')
      setLiveError('')
      socket.emit('auction:join', auctionId)
    }

    function handleDisconnect() {
      setSocketState('disconnected')
    }

    function handleConnectError(err: Error) {
      setSocketState('disconnected')
      setLiveError(err.message)
      if (/authentication|required|expired|invalid token/i.test(err.message)) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      }
    }

    function handleAuctionError(event: { message: string }) {
      setLiveError(event.message)
    }

    async function refreshHistory() {
      const requestId = ++historyRequestId.current
      try {
        const bids = await getBidHistory(auctionId)
        if (active && requestId === historyRequestId.current) {
          setBidHistory(bids)
          setHistoryError('')
        }
      } catch (err) {
        if (active && requestId === historyRequestId.current) {
          setHistoryError(
            err instanceof Error
              ? err.message
              : 'Could not refresh bid history.'
          )
        }
      }
    }

    function handleBidAccepted(event: LiveBidEvent) {
      if (event.auctionId !== auctionId) return

      setAuction((previous) => {
        if (!previous || event.auctionVersion <= previous.version) {
          return previous
        }

        return {
          ...previous,
          current_price_paise: event.currentPricePaise,
          current_leader_id: event.bidderId,
          status: previous.status === 'SCHEDULED' ? 'OPEN' : previous.status,
          version: event.auctionVersion,
        }
      })
      setMessage(`Bid #${event.acceptedSequence} accepted.`)
      void refreshHistory()
    }

    function handleAuctionEnded(event: AuctionEndedEvent) {
      if (event.auctionId !== auctionId) return

      setAuction((previous) => {
        if (!previous || event.auctionVersion < previous.version) {
          return previous
        }

        return {
          ...previous,
          status: 'CLOSED',
          winner_id: event.winnerId,
          current_price_paise: event.finalPricePaise,
          version: event.auctionVersion,
        }
      })
      setMessage('This auction has ended.')
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleConnectError)
    socket.on('auction:error', handleAuctionError)
    socket.on('BID_ACCEPTED', handleBidAccepted)
    socket.on('AUCTION_ENDED', handleAuctionEnded)

    return () => {
      active = false
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect_error', handleConnectError)
      socket.off('auction:error', handleAuctionError)
      socket.off('BID_ACCEPTED', handleBidAccepted)
      socket.off('AUCTION_ENDED', handleAuctionEnded)
      socket.disconnect()
    }
  }, [auctionId])

  async function handleBid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')

    const amount = Number(bidAmount)
    const amountPaise = Math.round(amount * 100)

    if (!Number.isFinite(amount) || amountPaise <= 0) {
      setError('Enter a valid bid amount.')
      return
    }

    if (!Number.isSafeInteger(amountPaise)) {
      setError('Bid amount is too large.')
      return
    }

    if (auction && amountPaise < auction.current_price_paise + auction.minimum_increment_paise) {
      setError(
        `Your bid must be at least ${formatPrice(
          auction.current_price_paise + auction.minimum_increment_paise
        )}.`
      )
      return
    }

    setSubmitting(true)
    try {
      const outcome = await submitBid(auctionId, amountPaise)

      if (!outcome.accepted) {
        setError(outcome.message)
        return
      }

      setMessage('Your bid was accepted!')
      setBidAmount('')

      const updatedAuction = outcome.auction
      if (updatedAuction) {
        setAuction((previous) => {
          if (!previous || updatedAuction.version < previous.version) {
            return previous
          }

          return {
            ...previous,
            current_price_paise: updatedAuction.currentPricePaise,
            current_leader_id: updatedAuction.currentLeaderId,
            version: updatedAuction.version,
            status: previous.status === 'SCHEDULED' ? 'OPEN' : previous.status,
          }
        })
      }

      try {
        const requestId = ++historyRequestId.current
        const bids = await getBidHistory(auctionId)
        if (requestId === historyRequestId.current) {
          setBidHistory(bids)
          setHistoryError('')
        }
      } catch (err) {
        setHistoryError(
          err instanceof Error
            ? err.message
            : 'Your bid was accepted, but history could not be refreshed.'
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit bid.')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return <main className="detail-page"><p className="info-message">Loading auction...</p></main>
  }

  if (!auction) {
    return (
      <main className="detail-page">
        <section className="detail-content">
          <p className="error-message">{error || 'Auction not found.'}</p>
          <button
            className="secondary-button"
            onClick={() => {
              setLoading(true)
              setReloadKey((key) => key + 1)
            }}
          >
            Try again
          </button>
          <button className="back-button detail-back-fallback" onClick={onBack}>
            Back to auctions
          </button>
        </section>
      </main>
    )
  }

  const minimumBid =
    auction.current_price_paise + auction.minimum_increment_paise
  const displayStatus = getDisplayAuctionStatus(auction, currentTime)
  const canBid = userRole === 'BIDDER' && displayStatus === 'OPEN'
  const winner = auction.winner_id
    ? bidHistory.find((bid) => bid.bidderId === auction.winner_id)
    : undefined

  return (
    <main className="detail-page">
      <header className="detail-header">
        <button className="back-button" onClick={onBack}>
          ← Back to auctions
        </button>

        <div className="connection-status" aria-live="polite">
          <span
            className={
              socketState === 'connected'
                ? 'connection-dot live'
                : 'connection-dot'
            }
          />
          {socketState === 'connected'
            ? 'Live'
            : socketState === 'connecting'
              ? 'Connecting...'
              : 'Offline'}
        </div>
      </header>

      <section className="detail-content">
        <div className="detail-title-row">
          <div>
            <p className="eyebrow">AUCTION DETAILS</p>
            <h1>{auction.item_name}</h1>
            <p className="subtitle">
              {auction.description || 'No description provided.'}
            </p>
          </div>

          <span className={`status status-${displayStatus.toLowerCase()}`}>
            {displayStatus}
          </span>
        </div>

        <div className="detail-price-card">
          <span className="field-label">CURRENT PRICE</span>
          <strong aria-live="polite">{formatPrice(auction.current_price_paise)}</strong>

          <div className="detail-price-info">
            <span>Starting price: {formatPrice(auction.starting_price_paise)}</span>
            <span>
              Minimum increment: {formatPrice(auction.minimum_increment_paise)}
            </span>
          </div>
        </div>

        <div className="detail-information">
          <div>
            <span className="field-label">STARTS</span>
            <p>{formatDate(auction.start_time)}</p>
          </div>
          <div>
            <span className="field-label">ENDS</span>
            <p>{formatDate(auction.end_time)}</p>
          </div>
          <div>
            <span className="field-label">BIDS ACCEPTED</span>
            <p>{bidHistory.length}</p>
          </div>
        </div>

        {canBid && (
          <form className="bid-form" onSubmit={handleBid}>
            <div>
              <p className="eyebrow">MAKE YOUR MOVE</p>
              <h2>Place your bid</h2>
            </div>

            <p className="minimum-bid">
              Minimum next bid: <strong>{formatPrice(minimumBid)}</strong>
            </p>

            <label htmlFor="bidAmount">Your bid amount (₹)</label>
            <input
              id="bidAmount"
              type="number"
              min={(minimumBid / 100).toFixed(2)}
              step="0.01"
              placeholder="Enter your bid"
              value={bidAmount}
              onChange={(event) => setBidAmount(event.target.value)}
              required
            />

            <button type="submit" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit bid →'}
            </button>
            <p className="bid-hint">
              Bids are final once accepted. The minimum increment is{' '}
              {formatPrice(auction.minimum_increment_paise)}.
            </p>
          </form>
        )}

        {userRole === 'ADMIN' && displayStatus === 'OPEN' && (
          <p className="info-message">
            Admin accounts can monitor this auction but cannot place bids.
          </p>
        )}

        {displayStatus === 'SCHEDULED' && (
          <p className="info-message">This auction has not started yet.</p>
        )}

        {displayStatus === 'CLOSING' && (
          <p className="info-message">
            The auction is closing. Please wait for the final result.
          </p>
        )}

        {displayStatus === 'CLOSED' && (
          <div className="result-card">
            <p className="eyebrow">AUCTION RESULT</p>
            <h2>Auction ended</h2>
            <p>
              Final price: <strong>{formatPrice(auction.current_price_paise)}</strong>
            </p>
            <p>
              Winner:{' '}
              <strong>
                {auction.winner_id
                  ? winner?.bidderName || `Bidder ${auction.winner_id.slice(0, 8)}`
                  : 'No bids were placed'}
              </strong>
            </p>
          </div>
        )}

        <section className="bid-history" aria-labelledby="bid-history-title">
          <div className="bid-history-heading">
            <div>
              <p className="eyebrow">AUCTION ACTIVITY</p>
              <h2 id="bid-history-title">Accepted bid history</h2>
            </div>
            <span>{bidHistory.length} bids</span>
          </div>

          {historyLoading && (
            <p className="info-message">Loading accepted bids...</p>
          )}
          {historyError && <p className="error-message">{historyError}</p>}
          {!historyLoading && !historyError && bidHistory.length === 0 && (
            <p className="bid-history-empty">No accepted bids yet.</p>
          )}
          {!historyLoading && bidHistory.length > 0 && (
            <ol className="bid-history-list">
              {bidHistory.map((bid) => (
                <li key={bid.id}>
                  <span className="bid-sequence">#{bid.acceptedSequence}</span>
                  <span className="bidder-name">{bid.bidderName}</span>
                  <strong>{formatPrice(bid.amountPaise)}</strong>
                  <time dateTime={bid.acceptedAt}>
                    {formatDate(bid.acceptedAt)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </section>

        {liveError && (
          <p className="live-error">
            Live updates unavailable: {liveError}
          </p>
        )}
        {error && <p className="error-message">{error}</p>}
        {message && <p className="success-message" aria-live="polite">{message}</p>}
      </section>
    </main>
  )
}

export default AuctionDetail
