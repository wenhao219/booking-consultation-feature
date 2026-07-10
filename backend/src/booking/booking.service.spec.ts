import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken, getDataSourceToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { BookingService } from './booking.service';
import { Booking, BookingStatus } from './entities/booking.entity';
import { Slot, SlotStatus } from './entities/slot.entity';

function makeSlot(overrides: Partial<Slot> = {}): Slot {
  return {
    id: 'slot-1',
    consultantId: 'consultant-1',
    startTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
    endTime: new Date(Date.now() + 25 * 60 * 60 * 1000),
    status: SlotStatus.AVAILABLE,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Slot;
}

function makeBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: 'booking-1',
    slotId: 'slot-1',
    slot: makeSlot(),
    clientName: 'Wen Hou',
    clientEmail: 'wen@example.com',
    clientPhone: '+65 8888 1234',
    status: BookingStatus.PENDING,
    notes: '',
    externalCalendarEventId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Booking;
}

describe('BookingService', () => {
  let service: BookingService;
  let bookingRepo: { find: jest.Mock; findOne: jest.Mock; createQueryBuilder: jest.Mock; save: jest.Mock };
  let dataSource: { transaction: jest.Mock };

  // These stand in for the per-transaction repos handed back by
  // `manager.getRepository(...)` inside `dataSource.transaction(cb)`.
  let txSlotRepo: { findOne: jest.Mock; save: jest.Mock; update: jest.Mock };
  let txBookingRepo: { create: jest.Mock; save: jest.Mock; findOne: jest.Mock };

  beforeEach(async () => {
    bookingRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
      save: jest.fn(),
    };

    txSlotRepo = {
      findOne: jest.fn(),
      save: jest.fn((s) => Promise.resolve(s)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    txBookingRepo = {
      create: jest.fn((data) => data),
      save: jest.fn((data) => Promise.resolve({ id: 'booking-1', ...data })),
      findOne: jest.fn(),
    };

    dataSource = {
      transaction: jest.fn(async (cb) => {
        const manager = {
          getRepository: (entity: any) => (entity === Slot ? txSlotRepo : txBookingRepo),
        };
        return cb(manager);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingService,
        { provide: getRepositoryToken(Booking), useValue: bookingRepo },
        { provide: getDataSourceToken(), useValue: dataSource },
      ],
    }).compile();

    service = module.get<BookingService>(BookingService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('bookSlot', () => {
    const dto = {
      slotId: 'slot-1',
      clientName: 'Wen Hou',
      clientEmail: 'wen@example.com',
      clientPhone: '+65 8888 1234',
      notes: 'First consultation',
    };

    it('books an available slot and marks it BOOKED', async () => {
      txSlotRepo.findOne.mockResolvedValue(makeSlot());

      const result = await service.bookSlot(dto);

      expect(txSlotRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: SlotStatus.BOOKED }),
      );
      expect(result.status).toBe(BookingStatus.PENDING);
    });

    it('throws NotFoundException when the slot does not exist', async () => {
      txSlotRepo.findOne.mockResolvedValue(null);
      await expect(service.bookSlot(dto)).rejects.toThrow(NotFoundException);
    });

    it('throws ConflictException when the slot is already booked', async () => {
      txSlotRepo.findOne.mockResolvedValue(makeSlot({ status: SlotStatus.BOOKED }));
      await expect(service.bookSlot(dto)).rejects.toThrow(ConflictException);
    });

    it('throws BadRequestException for a slot in the past', async () => {
      txSlotRepo.findOne.mockResolvedValue(
        makeSlot({ startTime: new Date(Date.now() - 60 * 60 * 1000) }),
      );
      await expect(service.bookSlot(dto)).rejects.toThrow(BadRequestException);
    });

    it('translates a DB duplicate-key error into a ConflictException', async () => {
      txSlotRepo.findOne.mockResolvedValue(makeSlot());
      txBookingRepo.save.mockRejectedValue({ code: 'ER_DUP_ENTRY', errno: 1062 });

      await expect(service.bookSlot(dto)).rejects.toThrow(ConflictException);
    });
  });

  describe('findOne', () => {
    it('returns the booking when found', async () => {
      const booking = makeBooking();
      bookingRepo.findOne.mockResolvedValue(booking);
      expect(await service.findOne('booking-1')).toEqual(booking);
    });

    it('throws NotFoundException when missing', async () => {
      bookingRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne('missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateStatus - state machine', () => {
    it.each([
      [BookingStatus.PENDING, BookingStatus.CONFIRMED, true],
      [BookingStatus.PENDING, BookingStatus.CANCELLED, true],
      [BookingStatus.CONFIRMED, BookingStatus.COMPLETED, true],
      [BookingStatus.CONFIRMED, BookingStatus.CANCELLED, true],
      [BookingStatus.CANCELLED, BookingStatus.CONFIRMED, false],
      [BookingStatus.COMPLETED, BookingStatus.CANCELLED, false],
      [BookingStatus.PENDING, BookingStatus.COMPLETED, false],
    ])('%s -> %s allowed: %s', async (from, to, shouldSucceed) => {
      bookingRepo.findOne.mockResolvedValue(makeBooking({ status: from }));
      bookingRepo.save.mockImplementation((b) => Promise.resolve(b));

      const attempt = service.updateStatus('booking-1', { status: to });

      if (shouldSucceed) {
        const result = await attempt;
        expect(result.status).toBe(to);
      } else {
        await expect(attempt).rejects.toThrow(ConflictException);
      }
    });
  });

  describe('cancel', () => {
    it('cancels a pending booking and frees the slot', async () => {
      txBookingRepo.findOne.mockResolvedValue(makeBooking({ status: BookingStatus.PENDING }));

      const result = await service.cancel('booking-1');

      expect(result.status).toBe(BookingStatus.CANCELLED);
      expect(txSlotRepo.save).not.toHaveBeenCalled(); // we use .update(), not .save() for the slot
    });

    it('refuses to cancel an already-completed booking', async () => {
      txBookingRepo.findOne.mockResolvedValue(makeBooking({ status: BookingStatus.COMPLETED }));
      await expect(service.cancel('booking-1')).rejects.toThrow(ConflictException);
    });
  });
});
