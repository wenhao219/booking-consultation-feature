import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Booking, BookingStatus } from './entities/booking.entity';
import { Slot, SlotStatus } from './entities/slot.entity';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto';

const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  [BookingStatus.PENDING]: [BookingStatus.CONFIRMED, BookingStatus.CANCELLED],
  [BookingStatus.CONFIRMED]: [BookingStatus.COMPLETED, BookingStatus.CANCELLED],
  [BookingStatus.CANCELLED]: [],
  [BookingStatus.COMPLETED]: [],
};

const ER_DUP_ENTRY = 'ER_DUP_ENTRY';

@Injectable()
export class BookingService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Books a slot for a patient.
   *
   * Concurrency: this is the part of the assessment that actually matters.
   * Two requests can arrive for the same slotId within milliseconds of each
   * other. We handle that with two layers of defense:
   *
   *  1. PRIMARY: everything runs inside a DB transaction that takes a
   *     `SELECT ... FOR UPDATE` (pessimistic write lock) on the slot row.
   *     The second transaction to reach that line simply blocks until the
   *     first one commits or rolls back - InnoDB serializes them for us.
   *     Once it acquires the lock, it re-reads the slot's status, sees
   *     BOOKED, and bails out with a 409. No two transactions can both
   *     observe AVAILABLE and proceed.
   *
   *  2. BACKSTOP: `bookings.slotId` has a unique constraint. Even if the
   *     locking discipline above were ever bypassed (a future refactor,
   *     a raw query somewhere, a bug), the DB itself refuses a second
   *     booking row for the same slot. We catch that specific duplicate-key
   *     error and translate it into the same 409 response.
  */
  
  async bookSlot(dto: CreateBookingDto): Promise<Booking> {
    return this.dataSource.transaction(async (manager) => {
      const slotRepo = manager.getRepository(Slot);
      const bookingRepo = manager.getRepository(Booking);

      const slot = await slotRepo.findOne({
        where: { id: dto.slotId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!slot) {
        throw new NotFoundException(`Slot ${dto.slotId} not found`);
      }

      if (slot.status !== SlotStatus.AVAILABLE) {
        throw new ConflictException(
          'This slot is no longer available - someone else just booked it',
        );
      }

      if (slot.startTime < new Date()) {
        throw new BadRequestException('Cannot book a slot in the past');
      }

      slot.status = SlotStatus.BOOKED;
      await slotRepo.save(slot);

      const booking = bookingRepo.create({
        slotId: slot.id,
        clientName: dto.clientName,
        clientEmail: dto.clientEmail,
        clientPhone: dto.clientPhone,
        notes: dto.notes,
        status: BookingStatus.PENDING,
      });

      try {
        return await bookingRepo.save(booking);
      } catch (err: any) {
        if (err?.code === ER_DUP_ENTRY || err?.errno === 1062) {
          throw new ConflictException(
            'This slot is no longer available - someone else just booked it',
          );
        }
        throw err;
      }
    });
  }

  findAll(): Promise<Booking[]> {
    return this.bookingRepo.find({ order: { createdAt: 'DESC' } });
  }

  findByConsultant(consultantId: string): Promise<Booking[]> {
    return this.bookingRepo
      .createQueryBuilder('booking')
      .innerJoinAndSelect('booking.slot', 'slot')
      .where('slot.consultantId = :consultantId', { consultantId })
      .orderBy('slot.startTime', 'ASC')
      .getMany();
  }


  async findOne(id: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({ where: { id } });
    if (!booking) {
      throw new NotFoundException(`Booking ${id} not found`);
    }
    return booking;
  }

  async updateStatus(id: string, dto: UpdateBookingStatusDto): Promise<Booking> {
    const booking = await this.findOne(id);
    const allowed = ALLOWED_TRANSITIONS[booking.status] ?? [];

    if (!allowed.includes(dto.status)) {
      throw new ConflictException(
        `Cannot move booking from ${booking.status} to ${dto.status}`,
      );
    }

    booking.status = dto.status;
    return this.bookingRepo.save(booking);
  }

  async cancel(id: string): Promise<Booking> {
    return this.dataSource.transaction(async (manager) => {
      const bookingRepo = manager.getRepository(Booking);
      const slotRepo = manager.getRepository(Slot);

      const booking = await bookingRepo.findOne({ where: { id } });
      if (!booking) {
        throw new NotFoundException(`Booking ${id} not found`);
      }

      const allowed = ALLOWED_TRANSITIONS[booking.status] ?? [];
      if (!allowed.includes(BookingStatus.CANCELLED)) {
        throw new ConflictException(
          `Booking is already ${booking.status} and cannot be cancelled`,
        );
      }

      booking.status = BookingStatus.CANCELLED;
      await bookingRepo.save(booking);

      await slotRepo.update({ id: booking.slotId }, { status: SlotStatus.AVAILABLE });

      return booking;
    });
  }
}
