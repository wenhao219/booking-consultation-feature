# Booking Consultation Feature

**Stack:** NestJS + TypeORM + MySQL (backend), Next.js + React (frontend).

---

## Tech stack justification

**NestJS (backend framework).** I picked it over a plain Express app because
this task is explicitly graded on structure that "could reasonably grow to
handle more features, more load, and more developers." NestJS's module
boundaries, DI, and built-in pipes/guards give that structure for free
instead of something I'd have to hand-roll and then explain. The trade-off
is more boilerplate for a task this small - a plain Express+MySQL app would
have been faster to write - but I judged the scalability signal to be worth
it given what the brief is asking for.

**MySQL.** The core problem here - preventing double-booking - is fundamentally
a transactional-integrity problem, and this is squarely what a relational
database with real row locking and unique constraints is for. I didn't see
a strong reason to reach for Postgres specifically (both would work fine
here; Postgres arguably has nicer `SERIALIZABLE` isolation semantics, but
MySQL's `SELECT ... FOR UPDATE` under the default `REPEATABLE READ` /
`InnoDB` is sufficient and is what I've worked with most recently).

**TypeORM.** Gives me the Repository pattern and, more importantly for this
task, first-class support for pessimistic row locks inside a transaction
(`manager.getRepository(...).findOne({ lock: { mode: 'pessimistic_write' } })`),
which is the mechanism the whole solution leans on.

**Next.js + React (frontend).** Not much to justify here - it's a single
form. Next.js's App Router gives a sensible default project shape if this
were to grow into a real patient-facing site later.

**What I'd reconsider given more time:** a message queue (e.g. for sending
confirmation emails asynchronously rather than inline) and a proper caching
layer for slot availability reads once traffic grows - neither is needed at
this scale, so I left them out rather than add unused infrastructure.

---

## The double-booking problem, and how it's actually handled

This is the crux of the assessment, so here's the reasoning in full.

**The core design choice: slots are a first-class entity, not free-form
times.** Patients don't submit an arbitrary `{startTime, endTime}` - they
pick from a `Slot` row a consultant has already published. This matters
because it turns "do these two time ranges overlap?" (a fuzzy, hard-to-lock
comparison) into "has this specific row already been claimed?" (something a
database can arbitrate for you directly).

**Two layers of defense, not one:**

1. **Primary: pessimistic row lock inside a transaction.**
   `BookingService.bookSlot()` opens a DB transaction and does
   `SELECT * FROM slots WHERE id = ? FOR UPDATE` before checking the slot's
   status. If two requests hit the same slot within milliseconds, the
   second transaction's `SELECT ... FOR UPDATE` blocks until the first
   transaction commits or rolls back - InnoDB serializes them. By the time
   the second transaction gets the lock and re-reads the row, it sees
   `status = booked` and the service throws a `409 Conflict`. No two
   transactions can ever both observe `available` and proceed.

2. **Backstop: a unique constraint on `bookings.slot_id`.** Even if the
   locking discipline above were ever bypassed - a future refactor that
   forgets the lock, a raw query that skips the service layer, a bug - the
   database itself refuses a second booking row for the same slot. The
   service catches that specific duplicate-key error (`ER_DUP_ENTRY` /
   errno `1062`) and turns it into the same `409` response, so the
   backstop is invisible to callers; it just makes the guarantee hold even
   if the primary mechanism has a hole in it.

I considered **optimistic locking** (a version column, retry on conflict)
instead, but it's a worse fit here: a booking-slot claim isn't a "retry and
overwrite" situation, it's a "first one wins, everyone else is told no"
situation, which is exactly what a pessimistic lock models directly.

**Proof, not just an assertion:** `booking.concurrency.spec.ts` fires 25
concurrent `bookSlot()` calls at the same slot and asserts exactly one
succeeds and the other 24 get a `ConflictException`. I deliberately built
that test so it *isn't* trivially true just because Node is single-threaded
- there's a genuine `await` gap between the duplicate-check and the insert,
so a naive implementation without the lock really would let multiple
bookings through. I verified this directly: temporarily removing the
`lock: { mode: 'pessimistic_write' }` line and re-running the test produces
all 25 requests succeeding (i.e. 25 double-bookings) instead of 1 - so the
test is actually exercising the mechanism it claims to, not passing for the
wrong reason.

**Honest limitation:** this test runs against an in-memory fake that
faithfully reproduces MySQL's `FOR UPDATE` semantics (a queue per row,
released when the transaction ends), because I don't have a real MySQL
instance available in the environment I built this in. The natural next
step - and the single highest-value addition if I had more time - would be
an integration test that spins up a real MySQL container (e.g. via
Testcontainers) and fires actual concurrent HTTP requests at a running
instance of the API, to rule out anything the fake might be glossing over
(connection pool exhaustion, isolation-level surprises, etc.).

---

## Booking state machine

```
PENDING ──confirm──▶ CONFIRMED ──complete──▶ COMPLETED
   │                     │
   └──────cancel─────────┴──────cancel──────▶ CANCELLED
```

Enforced explicitly in `BookingService` via an allow-list of valid
transitions (`ALLOWED_TRANSITIONS` in `booking.service.ts`), not just
implied by the enum. Anything not listed - e.g. `CANCELLED → CONFIRMED`,
or `PENDING → COMPLETED` directly - is rejected with a `409`. Cancelling a
booking also flips its slot back to `available` inside the same
transaction, so the slot re-enters circulation immediately.

I left `PENDING → CONFIRMED` as a separate, explicit step (rather than
booking directly into `CONFIRMED`) on the assumption that a real clinic
workflow probably wants a human or a payment/insurance check to happen
between "patient requested a slot" and "this is locked in" - but for a
patient-facing MVP it'd be reasonable to auto-confirm on booking instead.
That's a product decision I didn't have enough context to make either way,
so I modeled both states and left the transition available.

---

## Assumptions & known limitations

- **No auth.** Anyone can hit any endpoint. In a real system, booking
  creation would be tied to an authenticated patient, and slot generation /
  cancellation-on-behalf-of-a-patient would require consultant or admin
  auth. Left out to keep scope focused on the booking/concurrency problem
  itself.
- **No email/calendar integration.** `externalCalendarEventId` on `Booking`
  is a placeholder (`[SPECIFIC_CALENDAR_INTEGRATION_API]`) for wiring in
  Google Calendar/Outlook later; no emails are actually sent on booking or
  cancellation.
- **Single hardcoded consultant in the frontend.** The API supports
  multiple consultants (`consultantId` on `Slot`), but the demo form
  doesn't yet have a consultant-picker UI - it books against one fixed
  consultant ID. Swapping in a real picker is a small, isolated change.
- **Slot generation is a raw admin utility, not a real feature.**
  `POST /slots/generate` exists so slots can be seeded without touching the
  DB by hand. It has no auth and no idea of "recurring weekly availability"
  - a real system would model a consultant's recurring schedule and
  generate/expire slots from that, rather than a one-off date-range call.
- **No `DELETE` endpoint on bookings.** Deliberate - `cancel` is the
  correct lifecycle action for a booking that exists; hard-deleting
  booking history didn't seem like something the product should allow.
- **Booking cancellation doesn't currently check who's cancelling.** Same
  root cause as "no auth" above - anyone with a booking ID can cancel it.

---

## Project structure

```
backend/
  src/
    app.module.ts
    main.ts
    booking/
      entities/
        slot.entity.ts       # the bookable unit - unique per (consultantId, startTime)
        booking.entity.ts    # references a slot via a UNIQUE FK
      dto/
      booking.service.ts     # bookSlot() - the locking/concurrency logic lives here
      booking.controller.ts
      slot.service.ts        # availability queries + slot generation
      slot.controller.ts
      booking.module.ts
      booking.service.spec.ts       # unit tests (mocked repos/transaction)
      booking.concurrency.spec.ts   # the race-condition proof
  sql/create_bookings_table.sql
frontend/
  src/
    app/booking/page.tsx
    components/BookingForm.tsx      # loads real availability, lets patient pick a slot
    lib/bookingApi.ts
    lib/validateBookingForm.ts
```

---

## Running it locally

### Backend

```bash
cd backend
npm install
cp .env.example .env   # point it at your MySQL instance
npm test               # 17 tests: unit + the concurrency proof
npm run build
node dist/main.js
```

Apply `sql/create_bookings_table.sql` to your database, or let
TypeORM's `synchronize` option handle it in dev (already on by default when
`NODE_ENV !== 'production'` - see `app.module.ts`).

API runs on `http://localhost:3001/api`.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local
npm test    # 9 tests: form validation + component behavior
npm run dev
```

Visit `http://localhost:3000/booking`.

### Seeding some availability to try it out

```bash
curl -X POST http://localhost:3001/api/slots/generate \
  -H "Content-Type: application/json" \
  -d '{
    "consultantId": "consultant-1",
    "rangeStart": "2026-08-01T01:00:00.000Z",
    "rangeEnd": "2026-08-01T09:00:00.000Z",
    "slotDurationMinutes": 30
  }'
```

---

## API overview

| Method | Route                    | Description                                             |
|--------|---------------------------|----------------------------------------------------------|
| GET    | `/api/slots?consultantId=&from=&to=` | List a consultant's available slots (optional date range) |
| POST   | `/api/slots/generate`    | Seed a batch of slots for a consultant (admin utility)   |
| POST   | `/api/bookings`          | Book a slot (`{ slotId, clientName, clientEmail, clientPhone?, notes? }`) - `409` if the slot's already taken |
| GET    | `/api/bookings?consultantId=` | List all bookings, or filter by consultant           |
| GET    | `/api/bookings/:id`      | Fetch a single booking                                   |
| PATCH  | `/api/bookings/:id/status` | Move a booking to a new status (`{ status }`) - validated against the state machine |
| PATCH  | `/api/bookings/:id/cancel` | Cancel a booking and free its slot                     |

---

