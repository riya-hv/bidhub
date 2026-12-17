const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3001/api'
export const SOCKET_BASE_URL =
  import.meta.env.VITE_SOCKET_URL ?? new URL(API_BASE_URL).origin

export const SESSION_EXPIRED_EVENT = 'bidhub:session-expired'

export type UserRole = 'ADMIN' | 'BIDDER'

export interface User {
  id: string
  name: string
  email: string
  role: UserRole
}

export interface LoginResponse {
  token: string
  user: User
}

export interface Auction {
  id: string
  item_name: string
  description: string | null
  starting_price_paise: number
  current_price_paise: number
  minimum_increment_paise: number
  current_leader_id: string | null
  winner_id: string | null
  start_time: string
  end_time: string
  status: AuctionStatus
  version: number
  created_at: string
}

export type AuctionStatus = 'SCHEDULED' | 'OPEN' | 'CLOSING' | 'CLOSED'

export function getDisplayAuctionStatus(
  auction: Pick<Auction, 'status' | 'start_time' | 'end_time'>,
  now = Date.now()
): AuctionStatus {
  if (auction.status === 'CLOSED') return 'CLOSED'

  const endTime = new Date(auction.end_time).getTime()
  if (
    (auction.status === 'OPEN' || auction.status === 'SCHEDULED') &&
    now >= endTime
  ) {
    return 'CLOSING'
  }

  if (
    auction.status === 'SCHEDULED' &&
    now >= new Date(auction.start_time).getTime()
  ) {
    return 'OPEN'
  }

  return auction.status
}

export interface CreateAuctionInput {
  itemName: string
  description?: string
  startingPricePaise: number
  minimumIncrementPaise: number
  startTime: string
  endTime: string
}

export interface AcceptedBid {
  id: string
  auctionId: string
  bidderId: string
  bidderName: string
  amountPaise: number
  acceptedSequence: number
  acceptedAt: string
}

export interface BidOutcome {
  accepted: boolean
  message: string
  bid?: {
    id: string
    auctionId: string
    bidderId: string
    amountPaise: number
    acceptedSequence: number
    acceptedAt: string
  }
  auction?: {
    currentPricePaise: number
    currentLeaderId: string | null
    version: number
  }
  minimumRequiredPaise?: number
  currentPricePaise?: number
}

export class ApiError extends Error {
  readonly status: number

  constructor(
    message: string,
    status: number
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface ApiEnvelope<T> {
  success: boolean
  message?: string
  data: T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  authenticated = false,
  acceptBidConflict = false
): Promise<T> {
  const headers = new Headers(init.headers)
  const token = authenticated ? getToken() : null

  if (authenticated) {
    if (!token) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      throw new ApiError('Your session has expired. Please sign in again.', 401)
    }
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  })

  let envelope: ApiEnvelope<T>
  try {
    envelope = (await response.json()) as ApiEnvelope<T>
  } catch {
    throw new Error('The server returned an invalid response.')
  }

  if (response.status === 401 && authenticated) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }

  if (!response.ok) {
    if (
      acceptBidConflict &&
      response.status === 409 &&
      envelope.data !== undefined
    ) {
      return envelope.data
    }

    throw new ApiError(
      envelope.message || `Request failed (${response.status})`,
      response.status
    )
  }

  return envelope.data
}

function jsonBody(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export async function login(
  email: string,
  password: string
): Promise<LoginResponse> {
  const result = await request<LoginResponse>(
    '/auth/login',
    jsonBody({ email, password })
  )

  localStorage.setItem('token', result.token)
  localStorage.setItem('user', JSON.stringify(result.user))
  return result
}

export async function register(
  name: string,
  email: string,
  password: string
): Promise<User> {
  const result = await request<{ user: User }>(
    '/auth/register',
    jsonBody({ name, email, password })
  )
  return result.user
}

export function getToken(): string | null {
  return localStorage.getItem('token')
}

export function getStoredUser(): User | null {
  const savedUser = localStorage.getItem('user')
  if (!savedUser) return null

  try {
    const parsed: unknown = JSON.parse(savedUser)
    if (
      !isRecord(parsed) ||
      typeof parsed.id !== 'string' ||
      typeof parsed.name !== 'string' ||
      typeof parsed.email !== 'string' ||
      (parsed.role !== 'ADMIN' && parsed.role !== 'BIDDER')
    ) {
      return null
    }

    return {
      id: parsed.id,
      name: parsed.name,
      email: parsed.email,
      role: parsed.role,
    }
  } catch {
    return null
  }
}

export async function verifySession(): Promise<{
  id: string
  role: UserRole
}> {
  const result = await request<{
    user: { id: string; role: UserRole }
  }>('/auth/me', {}, true)
  return result.user
}

export function logout(): void {
  localStorage.removeItem('token')
  localStorage.removeItem('user')
}

export async function getAuctions(): Promise<Auction[]> {
  const result = await request<{ auctions: Auction[] }>(
    '/auctions',
    {},
    true
  )
  return result.auctions
}

export async function createAuction(
  auction: CreateAuctionInput
): Promise<Auction> {
  const result = await request<{ auction: Auction }>(
    '/auctions',
    jsonBody(auction),
    true
  )
  return result.auction
}

export async function getAuctionById(id: string): Promise<Auction> {
  const result = await request<{ auction: Auction }>(
    `/auctions/${encodeURIComponent(id)}`,
    {},
    true
  )
  return result.auction
}

export async function getBidHistory(
  auctionId: string
): Promise<AcceptedBid[]> {
  const result = await request<{ bids: AcceptedBid[]; total: number }>(
    `/auctions/${encodeURIComponent(auctionId)}/bids`,
    {},
    true
  )
  return result.bids
}

export async function submitBid(
  auctionId: string,
  amountPaise: number
): Promise<BidOutcome> {
  return request<BidOutcome>(
    `/auctions/${encodeURIComponent(auctionId)}/bids`,
    {
      ...jsonBody({ amountPaise }),
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
    },
    true,
    true
  )
}
