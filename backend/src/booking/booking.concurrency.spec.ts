import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken, getDataSourceToken } from '@nestjs/typeorm';
import { ConflictException } from '@nestjs/common';
import { BookingService } from './booking.service';
import { Booking } from './entities/booking.entity';
import { Slot, SlotStatus } from './entities/slot.entity';

/**
 * This test proves the double-booking guard actually works under
 * concurrency - it's the thing the assessment brief explicitly asks for.
 *
 * We can't spin up real MySQL in this environment, so instead of mocking
 * the lock away (which would prove nothing), we build a tiny in-memory
 * "database" that faithfully reproduces the one InnoDB behaviour our
 * correctness depends on: `SELECT ... FOR UPDATE` inside a transaction
 * blocks a second transaction from reading that same row until the first
 * one commits.
 *
 * If BookingService.bookSlot() didn't actually take that lock before
 * checking the slot's status, this test would fail - multiple concurrent
 * calls would all see the slot as AVAILABLE and all "succeed". The fact
 * that it passes is the evidence that the transaction + pessimistic lock
 * is doing real work, not just present in the code.
 *
 * (A full integration test against a real MySQL instance, hammering the
 * same endpoint with concurrent HTTP requests, would be the natural next
 * step and is called out as a limitation in the README.)
 */

class FakeRowLock {
  private queue: Promise<void> = Promise.resolve();

  /** Simulates SELECT ... FOR UPDATE: only one holder at a time per row. */
  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const wait = this.queue;
    this.queue = new Promise((resolve) => (release = resolve));
    await wait;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

function buildFakeDb() {
  const slots = new Map<string, Slot>();
  const bookings = new Map<string, Booking>();
  const bookedSlotIds = new Set<string>(); // models the UNIQUE constraint on bookings.slot_id
  const locks = new Map<string, FakeRowLock>();
  let nextBookingId = 1;

  function lockFor(slotId: string): FakeRowLock {
    if (!locks.has(slotId)) locks.set(slotId, new FakeRowLock());
    return locks.get(slotId)!;
  }

  const dataSource = {
    transaction: async (cb: (manager: any) => Promise<any>) => {
      // The transaction wrapper itself doesn't serialize anything - only
      // the FOR UPDATE lock (acquired inside bookSlot via slotRepo.findOne)
      // does. This mirrors real Postgres/MySQL semantics: opening a
      // transaction doesn't block anyone; taking a row lock does.
      let lockedSlotId: string | null = null;
      let releaseLock: (() => void) | null = null;

      const slotRepo = {
        findOne: async ({ where, lock }: any) => {
          const slot = slots.get(where.id);
          if (!slot) return null;
          if (lock?.mode === 'pessimistic_write') {
            const rowLock = lockFor(slot.id);
            // Acquire and hold until this transaction finishes.
            await new Promise<void>((resolve) => {
              rowLock.withLock(async () => {
                lockedSlotId = slot.id;
                await new Promise<void>((releaseInner) => {
                  releaseLock = releaseInner;
                  resolve();
                });
              });
            });
          }
          return { ...slot };
        },
        save: async (slot: Slot) => {
          slots.set(slot.id, { ...slot });
          return slot;
        },
      };

      const bookingRepo = {
        create: (data: any) => data,
        save: async (data: any) => {
          // A real INSERT does a network/disk round-trip. Without a
          // real gap here, JS's single-threaded scheduling would make
          // this check-then-add look atomic even with no lock at all,
          // which would make the test pass for the wrong reason. This
          // delay forces a genuine interleaving opportunity between the
          // "has" check and the "add" - so the test only passes if
          // something upstream (the pessimistic lock) is actually
          // serializing access to this slot.
          const alreadyBooked = bookedSlotIds.has(data.slotId);
          await new Promise((r) => setImmediate(r));
          if (alreadyBooked) {
            const err: any = new Error('Duplicate entry for slot_id');
            err.code = 'ER_DUP_ENTRY';
            err.errno = 1062;
            throw err;
          }
          bookedSlotIds.add(data.slotId);
          const booking = { id: `booking-${nextBookingId++}`, ...data };
          bookings.set(booking.id, booking);
          return booking;
        },
        findOne: async ({ where }: any) => bookings.get(where.id) ?? null,
        update: async (where: any, patch: any) => {
          const b = bookings.get(where.id);
          if (b) bookings.set(where.id, { ...b, ...patch });
        },
      };

      try {
        return await cb({ getRepository: (entity: any) => (entity === Slot ? slotRepo : bookingRepo) });
      } finally {
        if (lockedSlotId) releaseLock?.();
      }
    },
  };

  return { dataSource, slots, bookings, bookedSlotIds };
}

describe('BookingService concurrency', () => {
  it('allows exactly one booking to succeed when many concurrent requests target the same slot', async () => {
    const { dataSource, slots, bookedSlotIds } = buildFakeDb();

    const slotId = 'slot-contested';
    slots.set(slotId, {
      id: slotId,
      consultantId: 'consultant-1',
      startTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
      endTime: new Date(Date.now() + 25 * 60 * 60 * 1000),
      status: SlotStatus.AVAILABLE,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Slot);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingService,
        { provide: getRepositoryToken(Booking), useValue: { find: jest.fn() } },
        { provide: getDataSourceToken(), useValue: dataSource },
      ],
    }).compile();

    const service = module.get<BookingService>(BookingService);

    const CONCURRENT_REQUESTS = 25;
    const attempts = Array.from({ length: CONCURRENT_REQUESTS }, (_, i) =>
      service.bookSlot({
        slotId,
        clientName: `Patient ${i}`,
        clientEmail: `patient${i}@example.com`,
      }),
    );

    const results = await Promise.allSettled(attempts);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(CONCURRENT_REQUESTS - 1);

    // Every rejection should be the expected 409, not some other failure
    // mode (a crash, a hang, an unrelated error) - that would indicate the
    // guard is failing in an unsafe way even if the count happens to work out.
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(ConflictException);
    }

    // And the slot itself only ever ends up with one booking against it.
    expect(bookedSlotIds.size).toBe(1);
    expect(bookedSlotIds.has(slotId)).toBe(true);
  });
});
