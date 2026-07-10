import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from './entities/booking.entity';
import { Slot } from './entities/slot.entity';
import { BookingService } from './booking.service';
import { BookingController } from './booking.controller';
import { SlotService } from './slot.service';
import { SlotController } from './slot.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Booking, Slot])],
  controllers: [BookingController, SlotController],
  providers: [BookingService, SlotService],
  exports: [BookingService, SlotService],
})
export class BookingModule {}
