import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Unique,
  Index,
} from 'typeorm';

// A Slot is the unit of availability - a consultant publishes slots, a
// patient books one. Modeling it this way (rather than letting patients
// submit arbitrary start/end times) is what makes the double-booking
// problem tractable: two patients are now fighting over the SAME ROW,
// which a DB can arbitrate for us via a lock + a unique constraint,
// instead of two rows with merely-overlapping time ranges.
export enum SlotStatus {
  AVAILABLE = 'available',
  BOOKED = 'booked',
  BLOCKED = 'blocked', // consultant manually blocks out time (leave, admin, etc.)
}

@Entity('slots')
@Unique('uq_consultant_start', ['consultantId', 'startTime']) // a consultant can't have two slots at the same start time
@Index(['consultantId', 'startTime'])
export class Slot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 64 })
  consultantId: string;

  @Column({ type: 'datetime' })
  startTime: Date;

  @Column({ type: 'datetime' })
  endTime: Date;

  @Column({ type: 'enum', enum: SlotStatus, default: SlotStatus.AVAILABLE })
  status: SlotStatus;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
