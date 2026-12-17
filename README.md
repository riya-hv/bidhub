# BidHub

BidHub is an auction application with a React/TypeScript frontend and an
Express/TypeScript backend. PostgreSQL stores users, auctions, accepted bids,
idempotency records, and unpublished outbox events. Socket.IO delivers auction
updates to connected clients.

## Run locally

The backend and frontend have separate package manifests and commands. Run each
process from its own directory.

### Backend

The backend loads `.env` from its current working directory. It requires:

```text
DATABASE_URL=postgresql://...
JWT_SECRET=...
PORT=3001
```

`PORT` is optional and defaults to `3001`. Apply `backend/database/schema.sql`
to the PostgreSQL database referenced by `DATABASE_URL` before starting the
server.

```bash
cd backend
npm install
npm run dev
```

`npm run dev` runs `tsx watch src/server.ts`. `npm run build` runs `tsc`;
`npm start` runs `dist/server.js` after a build.

`GET http://localhost:3001/health` runs `SELECT NOW()` and returns the database
connection status and query time.

Express enables CORS and JSON request parsing, mounts auction and auth routes,
and registers the error middleware after the routes. Async route failures are
passed to that middleware. Zod body validation failures return HTTP `400`;
`AppError` responses use their status code and message; other errors are logged
and return HTTP `500` with `Internal server error`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Vite serves the frontend using its default development server settings.
`npm run build` runs `tsc -b` and then `vite build`; `npm run lint` runs ESLint;
`npm run preview` serves the production build.

The frontend API base defaults to `http://localhost:3001/api`. Set
`VITE_API_BASE_URL` to override it. The Socket.IO URL defaults to the origin of
that API URL; set `VITE_SOCKET_URL` to override the socket URL separately.

## Authentication and roles

### Registration

1. The frontend submits `name`, `email`, and `password` to
   `POST /api/auth/register`.
2. `registerSchema` trims the name and email, requires a name of 2-100
   characters, a valid email of at most 255 characters, and a password of
   8-72 characters. `validateBody` returns HTTP `400` if validation fails.
3. `authService.register` trims the name, trims and lowercases the email, and
   checks for an existing account.
4. It hashes the password and asks `authRepository` to insert the user. The
   repository writes the role as `BIDDER`; there is no role field in the
   registration input.
5. The controller returns HTTP `201` with the public user, which excludes
   `password_hash`. Registration does not return a token. The frontend changes
   back to the sign-in form.

The `bcryptjs` password operation in `backend/src/modules/auth/auth.service.ts`
is:

```ts
const passwordHash = await bcrypt.hash(
  input.password,
  SALT_ROUNDS
);
```

`SALT_ROUNDS` is `12`.

### Login and authenticated requests

1. The frontend submits email and password to `POST /api/auth/login`.
   `loginSchema` requires a valid email of at most 255 characters and a
   password of 1-72 characters.
2. The service trims and lowercases the email, looks up the user, and compares
   the submitted password with the stored bcrypt hash using
   `bcrypt.compare`.
3. On success, the service signs a JWT with the user's role, user ID as the
   subject, and a one-hour expiration:

   ```ts
   const token = jwt.sign(
     { role: user.role },
     env.JWT_SECRET,
     {
       subject: user.id,
       expiresIn: "1h",
     }
   );
   ```

4. The login controller returns the token and public user data. The frontend
   stores both in `localStorage`.
5. On startup, the frontend calls `GET /api/auth/me` if it finds both a token
   and stored user data. The server verifies the token and returns the user ID
   and role.
6. For authenticated REST requests, the frontend sends
   `Authorization: Bearer <token>`. `authenticate` calls `jwt.verify` with
   `JWT_SECRET`, validates the subject and role, and assigns `{ id, role }` to
   `req.user`.
7. `requireRole` checks a route's required role. Missing/invalid credentials
   return `401`; a valid user with the wrong role returns `403`.
8. The frontend responds to an authenticated `401` by clearing the stored
   token and user and showing the sign-in form.

After `jwt.verify` and the subject/role checks, the middleware attaches:

```ts
req.user = {
  id: decoded.sub,
  role: decoded.role,
};
```

Passwords are **hashed with bcrypt**, not encrypted; the application does not
decrypt passwords. JWTs are **signed**, not encrypted, so their payload is not
hidden by this code. The backend creates its server with Node's `http` module;
HTTPS/TLS termination is not configured in this project. The frontend's
default API and Socket.IO URLs use `http://localhost:3001`; the frontend URLs
can be overridden with Vite environment variables.

The JWT call does not set an `algorithm` option. The schema enables PostgreSQL
`pgcrypto` for `gen_random_uuid()` defaults; it does not call encryption or
decryption functions. No application-level encryption for database fields or
HTTPS/TLS setup appears in the project source.

Registration always creates `BIDDER`; there is no role-change route. Auction
creation requires `ADMIN`. Bid submission requires `BIDDER`. Auction listing,
auction details, and bid history require authentication but accept either
role.

`backend/database/seed.sql` inserts one admin and six bidders with the literal
password hash value `TEMP_HASH`; those rows do not contain usable bcrypt
password hashes.

## Auction creation and status

`POST /api/auctions` accepts:

```json
{
  "itemName": "Item name",
  "description": "Optional description",
  "startingPricePaise": 10000,
  "minimumIncrementPaise": 500,
  "startTime": "<ISO-8601 datetime with offset>",
  "endTime": "<later ISO-8601 datetime with offset>"
}
```

Prices are integer paise. The API trims an item name of 2-150 characters,
accepts an optional trimmed description up to 2,000 characters, and requires
positive integer price values no greater than `100000000000` paise. The time
strings must include an offset, and the end time must follow the start time.
The service also requires the end time to be in the future.

The repository initializes `current_price_paise` to the starting price. It
sets status to `SCHEDULED` when the start time is in the future; otherwise it
sets status to `OPEN`. A scheduled auction is changed to `OPEN` by the bid
processor when its first eligible bid is processed after its start time. The
closing worker moves expired `OPEN` or `SCHEDULED` auctions to `CLOSING`, then
to `CLOSED`.

The create request passes through these steps:

1. The admin form converts rupee amounts to integer paise and converts local
   date/time input values to ISO strings.
2. The form requires the item and price fields. The browser checks that
   converted prices are positive safe integers and that the start time is in
   the future and the end time is later. The server validates the trimmed
   item name.
3. `POST /api/auctions` verifies the JWT, requires the `ADMIN` role, validates
   the request body, and calls the controller.
4. The service checks that the end time is in the future and after the start
   time.
5. The repository inserts the auction. The returned auction is appended to the
   frontend list.

The backend schema does not require the start time to be in the future; that
check is in the frontend form. The frontend status helper recalculates its
display once per second: a `SCHEDULED` auction displays as `OPEN` after its
start time, and an `OPEN` or `SCHEDULED` auction displays as `CLOSING` after
its end time. This display calculation does not itself update the database.

## Bid processing

`POST /api/auctions/:id/bids` accepts a positive safe-integer `amountPaise`
body and requires a UUID `Idempotency-Key` header. Bids are admitted into an
in-memory queue per auction.

The frontend bidding sequence is:

1. The detail page shows the form only for a `BIDDER` while its displayed
   status is `OPEN`.
2. The browser converts the rupee input to paise and checks it against the
   currently displayed price plus the minimum increment.
3. `submitBid` sends `{ amountPaise }`, the bearer token, and a new UUID from
   `crypto.randomUUID()` as `Idempotency-Key`.
4. If the server accepts the bid, the frontend applies the returned auction
   version and requests the accepted-bid history again. If the server rejects
   the bid, the UI displays the returned message.

### In-memory queue

`bids.queue.ts` stores pending bids in `Map<string, QueuedBid[]>`, keyed by
auction ID. `processingAuctions` prevents starting a second queue processor
for an auction that is already being processed. `closedAdmissions` rejects
new bids for auction IDs that the closing worker has stopped. `drainWaiters`
stores callbacks waiting for a queue to become empty.

The queue settings and admission metadata are:

```ts
const MAX_BATCH_SIZE = 50;
const BATCH_WAIT_MS = 10;

const command: BidCommand = {
  auctionId,
  bidderId,
  amountPaise,
  idempotencyKey,
  admittedAt: new Date(),
  admissionSequence: ++globalAdmissionSequence,
};
```

This is a process-local in-memory queue implemented with JavaScript `Map` and
arrays; it is not Redis, BullMQ, or a PostgreSQL queue table. Pending commands
are not persisted by the queue. The enqueue operation pushes the command onto
its auction's array and starts a processor only when one is not already
active:

```ts
const queue = queues.get(auctionId) ?? [];
queue.push({ command, resolve, reject });
queues.set(auctionId, queue);

if (!processingAuctions.has(auctionId)) {
  processingAuctions.add(auctionId);
  void processQueue(auctionId);
}
```

The processor waits, takes up to 50 commands from the front of the queue, then
passes the commands to `processBidBatch`:

```ts
await sleep(BATCH_WAIT_MS);
const batch = currentQueue.splice(0, MAX_BATCH_SIZE);
const commands = batch.map((item) => item.command);
const outcomes = await processBidBatch(auctionId, commands);
```

It resolves each original HTTP request with the corresponding outcome. It
repeats while commands remain. A batch failure rejects each request in that
batch.

`admissionSequence` increments across this Node process, but the queue
processor does not use it to sort bids. The array order is the evaluation
order. Accepted `acceptedSequence` is set from the auction version in
PostgreSQL. Each Node process has its own queue and admission-stop set; the
queue and `stopAuctionAdmissions` state are not shared across processes.

### PostgreSQL transaction for a batch

`processBidBatch` gets a PostgreSQL client, starts a transaction, and selects
the auction row with `FOR UPDATE`. It evaluates commands in array order
against the same in-memory auction state, updating that state after each
accepted bid. It commits the whole batch together; if an error is thrown, it
rolls back; it releases the client in `finally`.

The transaction boundary and row-locking query are:

```ts
await client.query("BEGIN");
const auctionResult = await client.query(
  `SELECT
     id,
     current_price_paise,
     minimum_increment_paise,
     current_leader_id,
     start_time,
     end_time,
     status,
     version
   FROM auctions
   WHERE id = $1
   FOR UPDATE`,
  [auctionId]
);
// Process commands in array order.
await client.query("COMMIT");
```

For each command, `processOneBid` does the following:

1. It looks up `idempotency_records` by auction, bidder, and key. If a
   response exists, it returns the stored response without processing the bid
   again.
2. It checks the admission time against `start_time` and `end_time`, then
   checks that the status is `OPEN`, `SCHEDULED`, or `CLOSING`. If an eligible
   bid finds the auction `SCHEDULED`, it changes the database status to
   `OPEN`.
3. It computes `minimumRequired = currentPrice + minimumIncrement`. An
   ineligible bid is saved as `REJECTED` in `idempotency_records`; it is not
   inserted into `bids`.
4. An accepted bid increments the version, updates the price and leader, and
   uses the returned version as `acceptedSequence`.
5. It inserts the accepted bid, saves the accepted response in
   `idempotency_records`, and inserts a `BID_ACCEPTED` row into
   `outbox_events`.
6. The batch transaction commits before the controller returns its
   `200`/`409` outcome.

The processor rejects an admission time strictly earlier than `start_time`
and strictly later than `end_time`; its comparisons do not reject a timestamp
exactly equal to either boundary. The closing worker independently claims
auctions whose `end_time <= NOW()`.

Accepted bids return HTTP `200`. A bid rejected by the bidding rules returns
HTTP `409` with the outcome in `data`. A bid rejected because admissions have
already been stopped returns the error middleware's `{ success: false,
message }` response.

## Auction closing and realtime events

The server starts the closing worker and outbox worker alongside Express and
Socket.IO. The closing worker polls every second and claims up to 25 auctions
at a time. The outbox worker polls every 500 ms and handles up to 100 events
per batch.

In order, closing does this:

1. `claimExpiredAuctions` selects expired `OPEN`/`SCHEDULED` auctions and
   existing `CLOSING` auctions, ordered by end time, with `FOR UPDATE
   SKIP LOCKED`.
2. It changes newly expired `OPEN`/`SCHEDULED` rows to `CLOSING` and commits.
3. For each returned ID, the worker calls `stopAuctionAdmissions` and waits
   for that process's in-memory queue to drain.
4. `finalizeAuction` locks the auction row. If it is still `CLOSING`, it sets
   `winner_id` to `current_leader_id`, advances the version, changes status
   to `CLOSED`, and inserts an `AUCTION_ENDED` outbox row in the same
   transaction.
5. The outbox worker later emits the event and marks the row published.

On the server, Socket.IO middleware verifies the handshake token with
`JWT_SECRET` and attaches the decoded ID and role to the socket. When
`auction:join` arrives, the handler validates the UUID, queries the auction,
joins its room, and responds with `auction:joined`.

The outbox worker opens a database transaction, selects unpublished events
ordered by `created_at` and `id` using `FOR UPDATE SKIP LOCKED`, and processes
up to 100 rows. For each event, it emits to `auction:<auction_id>`, updates
`published_at`, and commits the transaction after the batch. On an error, it
rolls back and logs the error.

The Socket.IO emission in `outbox.worker.ts` is:

```ts
io.to(`auction:${event.auction_id}`).emit(
  event.event_type,
  {
    eventId: event.id,
    auctionId: event.auction_id,
    auctionVersion: Number(event.auction_version),
    ...event.payload,
  }
);
```

Events emitted to an auction room:

- `BID_ACCEPTED`: the outbox worker adds `eventId`, `auctionId`, and
  `auctionVersion`; the payload contains `bidId`, `bidderId`, `amountPaise`,
  `currentPricePaise`, and `acceptedSequence`.
- `AUCTION_ENDED`: the outbox worker adds `eventId`, `auctionId`, and
  `auctionVersion`; the payload contains `auctionId`, `winnerId`,
  `finalPricePaise`, and `auctionVersion`.

The frontend joins the rooms for listed auctions on the dashboard and the
selected auction on its detail page. It uses `BID_ACCEPTED` to update prices
and refreshes the accepted-bid history from the API. It uses `AUCTION_ENDED`
to update the result.

An authenticated socket can join any existing auction room; the join handler
checks the auction UUID and existence but does not apply an auction-specific
role or ownership check. Invalid UUIDs, missing auctions, and join exceptions
emit `auction:error`.

The worker marks an outbox row published after calling Socket.IO `emit`.
Socket.IO emits to clients currently in the room; the code does not wait for
client acknowledgements or replay events to clients that were disconnected.
If the worker fails before the transaction commits, the row remains
unpublished and can be selected again.

On a Socket.IO reconnect, the frontend rejoins its rooms but does not
automatically reload auctions or bid history. A client disconnected during an
event may therefore remain stale until the page is reloaded or a later event
causes the relevant history to refresh.

## HTTP API

All API paths are under `/api`.

| Method and path | Access | Behavior |
| --- | --- | --- |
| `POST /auth/register` | Public | Creates a bidder account. Returns `data.user`. |
| `POST /auth/login` | Public | Authenticates credentials. Returns `data.token` and `data.user`. |
| `GET /auth/me` | Authenticated | Returns `data.user` with ID and role. |
| `POST /auctions` | Admin | Creates an auction. Returns `data.auction`. |
| `GET /auctions` | Authenticated | Returns `data.auctions`, ordered by `start_time` ascending and `created_at` descending. |
| `GET /auctions/:id` | Authenticated | Returns `data.auction`. |
| `GET /auctions/:id/bids` | Authenticated | Returns accepted bid records in descending accepted-sequence order as `data.bids`, plus `data.total`. Each bid includes bidder name, amount, sequence, and accepted time. |
| `POST /auctions/:id/bids` | Bidder | Submits a bid; requires `Idempotency-Key`. Returns the bid outcome. |

Validation and application errors use `{ "success": false, "message": "..." }`.
Successful controller responses use `{ "success": true, "data": ... }`, except
bid-rule rejections, which use HTTP `409` and include the rejection outcome in
`data`.

## Frontend screens

- **Sign in / registration:** The registration form calls `/auth/register`,
  then switches back to sign-in. Registration does not return a JWT.
- **Auctions:** Lists auctions and updates current price, leader, status,
  version, and winner from Socket.IO events.
- **Admin dashboard:** Shows auction status counts, a live-monitoring
  connection indicator, open/scheduled/closed counts, the auction creation
  form, and the auction list. Creation converts rupees to paise and sends ISO
  date-times.
- **Auction detail:** Loads the auction and accepted bid history, displays the
  current price and result, and shows bids only to `BIDDER` users while the
  displayed status is `OPEN`. Bid amounts are converted from rupees to paise.
  Accepted history shows bidder names, amounts, sequence numbers, and
  timestamps; it loads when the page opens and refreshes after accepted bids
  are received over Socket.IO. The winner name is looked up in that history;
  when it is unavailable, the page displays the first eight characters of the
  winner ID.

The frontend navigation is component state; the application does not define
URL routes in `App.tsx`. The interface uses the dark navy and gold styles in
`frontend/src/App.css` and `frontend/src/index.css`.

On an auction detail page, the frontend:

1. Requests the auction and accepted-bid history.
2. Connects to Socket.IO using the stored JWT and emits `auction:join` after
   connecting.
3. On `BID_ACCEPTED` for that auction, ignores versions that are not newer,
   updates the displayed price/leader/version, and fetches the full history
   again. The event itself does not contain a bidder name or accepted time;
   those are loaded from `GET /api/auctions/:id/bids`.
4. On `AUCTION_ENDED`, updates status, winner ID, final price, and version.
5. Removes its registered listeners and disconnects the socket on unmount.

The auction list also opens a Socket.IO connection and joins each listed
auction. It updates auction cards from `BID_ACCEPTED` and `AUCTION_ENDED`
events. The socket event listeners are removed and the connection is closed
when the list page unmounts.

## Database tables

`backend/database/schema.sql` creates:

- `users`: name, unique email, password hash, and `ADMIN`/`BIDDER` role.
- `auctions`: item, prices, times, status, leader, winner, and version.
- `bids`: accepted bids, accepted time, and a unique
  `(auction_id, accepted_sequence)`.
- `idempotency_records`: stored accepted or rejected responses by auction,
  bidder, and idempotency key; the auction/bidder/key tuple is unique.
- `outbox_events`: transactional events waiting to be published; the
  auction/version tuple is unique.

The schema also creates the `pgcrypto` extension, table constraints, and
indexes defined in that SQL file. There is no migration command in the package
scripts.

The accepted-history repository first checks that the auction exists. It then
joins `bids` to `users` on `bidder_id`, selects the bidder name and accepted
bid fields for that auction, and orders the result by
`accepted_sequence DESC`. The controller returns that array and its length.

The repository query is:

```sql
SELECT
  b.id,
  b.auction_id,
  b.bidder_id,
  u.name AS bidder_name,
  b.amount_paise,
  b.accepted_sequence,
  b.accepted_at
FROM bids b
INNER JOIN users u ON u.id = b.bidder_id
WHERE b.auction_id = $1
ORDER BY b.accepted_sequence DESC
```

## Existing checks and socket test

```bash
(cd frontend && npm run build)
(cd backend && npm run build)
(cd frontend && npm run lint)
```

The backend `npm test` script is currently a placeholder that exits with
`Error: no test specified`.

`frontend/scripts/socket-test.mjs` connects to `http://localhost:3001`, joins
the auction ID defined in that file, and logs join, accepted-bid, auction
error, and connection error events. It currently has a hard-coded JWT and
auction ID.
