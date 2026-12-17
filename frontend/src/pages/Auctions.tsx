import { useEffect, useRef, useState, type FormEvent } from 'react'
import { io, type Socket } from 'socket.io-client'
import {
  createAuction,
  getDisplayAuctionStatus,
  getAuctions,
  getToken,
  SESSION_EXPIRED_EVENT,
  SOCKET_BASE_URL,
  type Auction,
  type CreateAuctionInput,
  type UserRole,
} from '../services/api'

interface AuctionsProps {
  onSelectAuction: (auction: Auction) => void
  userRole: UserRole
  showAdminTools: boolean
}

interface LiveBidEvent {
  auctionId: string
  auctionVersion: number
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

function toPaise(value: string): number {
  const amount = Number(value)
  return Math.round(amount * 100)
}

function toLocalDateTimeValue(date: Date): string {
  const timezoneOffset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - timezoneOffset).toISOString().slice(0, 16)
}

function Auctions({
  onSelectAuction,
  userRole,
  showAdminTools,
}: AuctionsProps) {
  const [auctions, setAuctions] = useState<Auction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [liveError, setLiveError] = useState('')
  const [socketConnected, setSocketConnected] = useState(false)
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const [reloadKey, setReloadKey] = useState(0)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [createMessage, setCreateMessage] = useState('')
  const [itemName, setItemName] = useState('')
  const [description, setDescription] = useState('')
  const [startingPrice, setStartingPrice] = useState('')
  const [minimumIncrement, setMinimumIncrement] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const socketRef = useRef<Socket | null>(null)
  const auctionsRef = useRef(auctions)
  const joinedAuctionIds = useRef(new Set<string>())

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    auctionsRef.current = auctions
  }, [auctions])

  useEffect(() => {
    let active = true

    async function loadAuctions() {
      setLoading(true)
      setError('')

      try {
        const data = await getAuctions()
        if (active) setAuctions(data)
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Could not load auctions.'
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadAuctions()
    return () => {
      active = false
    }
  }, [reloadKey])

  useEffect(() => {
    const token = getToken()
    if (!token) return

    const socket = io(SOCKET_BASE_URL, { auth: { token } })
    socketRef.current = socket

    function joinAuctions() {
      for (const auction of auctionsRef.current) {
        if (joinedAuctionIds.current.has(auction.id)) continue
        socket.emit('auction:join', auction.id)
        joinedAuctionIds.current.add(auction.id)
      }
    }

    function handleConnect() {
      setSocketConnected(true)
      setLiveError('')
      joinedAuctionIds.current.clear()
      joinAuctions()
    }

    function handleDisconnect() {
      setSocketConnected(false)
      joinedAuctionIds.current.clear()
    }

    function handleConnectError(err: Error) {
      setSocketConnected(false)
      setLiveError(err.message)
      if (/authentication|required|expired|invalid token/i.test(err.message)) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      }
    }

    function handleAuctionError(event: { message: string }) {
      setLiveError(event.message)
    }

    function handleBidAccepted(event: LiveBidEvent) {
      setAuctions((current) =>
        current.map((auction) => {
          if (
            auction.id !== event.auctionId ||
            event.auctionVersion <= auction.version
          ) {
            return auction
          }

          return {
            ...auction,
            current_price_paise: event.currentPricePaise,
            current_leader_id: event.bidderId,
            status:
              auction.status === 'SCHEDULED' ? 'OPEN' : auction.status,
            version: event.auctionVersion,
          }
        })
      )
    }

    function handleAuctionEnded(event: AuctionEndedEvent) {
      setAuctions((current) =>
        current.map((auction) => {
          if (
            auction.id !== event.auctionId ||
            event.auctionVersion < auction.version
          ) {
            return auction
          }

          return {
            ...auction,
            status: 'CLOSED',
            winner_id: event.winnerId,
            current_price_paise: event.finalPricePaise,
            version: event.auctionVersion,
          }
        })
      )
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleConnectError)
    socket.on('auction:error', handleAuctionError)
    socket.on('BID_ACCEPTED', handleBidAccepted)
    socket.on('AUCTION_ENDED', handleAuctionEnded)

    if (socket.connected) handleConnect()

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect_error', handleConnectError)
      socket.off('auction:error', handleAuctionError)
      socket.off('BID_ACCEPTED', handleBidAccepted)
      socket.off('AUCTION_ENDED', handleAuctionEnded)
      socket.disconnect()
      socketRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!socketConnected) return

    for (const auction of auctions) {
      if (joinedAuctionIds.current.has(auction.id)) continue
      socketRef.current?.emit('auction:join', auction.id)
      joinedAuctionIds.current.add(auction.id)
    }
  }, [auctions, socketConnected])

  async function handleCreateAuction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError('')
    setCreateMessage('')

    const startDate = new Date(startTime)
    const endDate = new Date(endTime)
    const startingPricePaise = toPaise(startingPrice)
    const minimumIncrementPaise = toPaise(minimumIncrement)

    if (
      !Number.isSafeInteger(startingPricePaise) ||
      startingPricePaise <= 0 ||
      !Number.isSafeInteger(minimumIncrementPaise) ||
      minimumIncrementPaise <= 0
    ) {
      setCreateError('Enter valid positive prices with up to two decimals.')
      return
    }

    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      startDate.getTime() <= Date.now() ||
      endDate.getTime() <= startDate.getTime()
    ) {
      setCreateError('Choose a future start time and a later end time.')
      return
    }

    const payload: CreateAuctionInput = {
      itemName: itemName.trim(),
      description: description.trim(),
      startingPricePaise,
      minimumIncrementPaise,
      startTime: startDate.toISOString(),
      endTime: endDate.toISOString(),
    }

    setCreating(true)
    try {
      const createdAuction = await createAuction(payload)
      setAuctions((current) =>
        [...current, createdAuction].sort(
          (left, right) =>
            new Date(left.start_time).getTime() -
            new Date(right.start_time).getTime()
        )
      )
      setCreateMessage('Auction created successfully.')
      setItemName('')
      setDescription('')
      setStartingPrice('')
      setMinimumIncrement('')
      setStartTime('')
      setEndTime('')
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Could not create auction.'
      )
    } finally {
      setCreating(false)
    }
  }

  const openCount = auctions.filter(
    (auction) => getDisplayAuctionStatus(auction, currentTime) === 'OPEN'
  ).length
  const scheduledCount = auctions.filter(
    (auction) => getDisplayAuctionStatus(auction, currentTime) === 'SCHEDULED'
  ).length
  const closedCount = auctions.filter(
    (auction) => getDisplayAuctionStatus(auction, currentTime) === 'CLOSED'
  ).length

  return (
    <main className="auctions-page">
      <section className="auctions-content">
        <div className="auctions-heading">
          <div>
            <p className="eyebrow">
              {showAdminTools ? 'AUCTION OPERATIONS' : 'DISCOVER & BID'}
            </p>
            <h1>{showAdminTools ? 'Admin dashboard' : 'Explore auctions'}</h1>
            <p className="subtitle">
              {showAdminTools
                ? 'Create auctions and monitor activity as it happens.'
                : 'Find something you love. Make your move. Win the auction.'}
            </p>
          </div>
          <div className="auction-count">
            {auctions.length} {auctions.length === 1 ? 'auction' : 'auctions'}
          </div>
        </div>

        {showAdminTools && userRole === 'ADMIN' && (
          <>
            <div className="admin-stats">
              <div><strong>{openCount}</strong><span>Open</span></div>
              <div><strong>{scheduledCount}</strong><span>Scheduled</span></div>
              <div><strong>{closedCount}</strong><span>Closed</span></div>
              <div className="admin-live-status">
                <span className={socketConnected ? 'connection-dot live' : 'connection-dot'} />
                <span>{socketConnected ? 'Live monitoring' : 'Reconnecting'}</span>
              </div>
            </div>

            <form className="auction-create-form" onSubmit={handleCreateAuction}>
              <div className="section-heading">
                <div>
                  <p className="eyebrow">ADMIN ONLY</p>
                  <h2>Create an auction</h2>
                </div>
              </div>

              <div className="auction-form-grid">
                <div className="form-field">
                  <label htmlFor="itemName">Item name</label>
                  <input
                    id="itemName"
                    value={itemName}
                    onChange={(event) => setItemName(event.target.value)}
                    minLength={2}
                    maxLength={150}
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="description">Description</label>
                  <input
                    id="description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    maxLength={2000}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="startingPrice">Starting price (₹)</label>
                  <input
                    id="startingPrice"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={startingPrice}
                    onChange={(event) => setStartingPrice(event.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="minimumIncrement">Minimum increment (₹)</label>
                  <input
                    id="minimumIncrement"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={minimumIncrement}
                    onChange={(event) => setMinimumIncrement(event.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="startTime">Starts</label>
                  <input
                    id="startTime"
                    type="datetime-local"
                    min={toLocalDateTimeValue(new Date())}
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="endTime">Ends</label>
                  <input
                    id="endTime"
                    type="datetime-local"
                    min={startTime || toLocalDateTimeValue(new Date())}
                    value={endTime}
                    onChange={(event) => setEndTime(event.target.value)}
                    required
                  />
                </div>
              </div>

              {createError && <p className="error-message">{createError}</p>}
              {createMessage && <p className="success-message">{createMessage}</p>}

              <button className="primary-button" type="submit" disabled={creating}>
                {creating ? 'Creating...' : 'Create auction'}
              </button>
            </form>
          </>
        )}

        <div className="auction-list-heading">
          <h2>{showAdminTools ? 'Monitor auctions' : 'All auctions'}</h2>
          <span>
            {socketConnected ? 'Live updates on' : liveError || 'Live updates reconnecting'}
          </span>
        </div>

        {loading && <p className="info-message">Loading auctions...</p>}

        {!loading && error && (
          <div className="empty-state">
            <p className="error-message">{error}</p>
            <button
              className="secondary-button"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && auctions.length === 0 && (
          <div className="empty-state">
            <h2>No auctions yet</h2>
            <p>
              {showAdminTools
                ? 'Create the first auction above.'
                : 'Check back soon for new items to bid on.'}
            </p>
          </div>
        )}

        {!loading && !error && auctions.length > 0 && (
          <div className="auction-grid">
            {auctions.map((auction) => {
              const status = getDisplayAuctionStatus(auction, currentTime)
              return (
              <article className="auction-card" key={auction.id}>
                <div className="auction-card-top">
                  <span className={`status status-${status.toLowerCase()}`}>
                    {status}
                  </span>
                  <span className="auction-version">#{auction.version}</span>
                </div>

                <h2>{auction.item_name}</h2>
                <p className="auction-description">
                  {auction.description || 'No description provided.'}
                </p>

                <div className="price-section">
                  <span className="field-label">CURRENT PRICE</span>
                  <strong>{formatPrice(auction.current_price_paise)}</strong>
                  <span className="starting-price">
                    Starting at {formatPrice(auction.starting_price_paise)}
                  </span>
                </div>

                <div className="auction-dates">
                  <div>
                    <span className="field-label">STARTS</span>
                    <span>{formatDate(auction.start_time)}</span>
                  </div>
                  <div>
                    <span className="field-label">ENDS</span>
                    <span>{formatDate(auction.end_time)}</span>
                  </div>
                </div>

                <button
                  className="view-auction-button"
                  onClick={() => onSelectAuction(auction)}
                >
                  {userRole === 'ADMIN' ? 'View auction' : 'View and bid'}
                  <span> →</span>
                </button>
              </article>
              )
            })}
          </div>
        )}
      </section>
    </main>
  )
}

export default Auctions
