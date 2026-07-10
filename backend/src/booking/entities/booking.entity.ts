import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { Slot } from './slot.entity';

export enum BookingStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  CANCELLED = 'cancelled',
  COMPLETED = 'completed',
}

@Entity('bookings')
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // The `unique: true` here is the backstop against double-booking: even if
  // two requests somehow both got past the pessimistic lock in the service
  // layer (a bug, a missed transaction boundary, whatever), the DB itself
  // will refuse to let a second booking reference the same slot. Belt and
  // braces - the lock is the primary mechanism, this is the safety net.
  @Column({ unique: true })
  slotId: string;

  @OneToOne(() => Slot, { eager: true })
  @JoinColumn({ name: 'slotId' })
  slot: Slot;

  @Column({ length: 120 })
  clientName: string;

  @Column({ length: 160 })
  clientEmail: string;

  @Column({ length: 20, nullable: true })
  clientPhone: string;

  @Column({
    type: 'enum',
    enum: BookingStatus,
    default: BookingStatus.PENDING,
  })
  status: BookingStatus;

  @Column({ type: 'text', nullable: true })
  notes: string;

  // Populated once we wire up [SPECIFIC_CALENDAR_INTEGRATION_API].
  @Column({ length: 255, nullable: true })
  externalCalendarEventId: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
