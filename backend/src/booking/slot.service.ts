import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, LessThan, Repository } from 'typeorm';
import { Slot, SlotStatus } from './entities/slot.entity';
import { GenerateSlotsDto } from './dto/generate-slots.dto';

@Injectable()
export class SlotService {
  constructor(
    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,
  ) {}

  findAvailable(consultantId: string, from?: Date, to?: Date): Promise<Slot[]> {
    return this.slotRepo.find({
      where: {
        consultantId,
        status: SlotStatus.AVAILABLE,
        ...(from ? { startTime: MoreThanOrEqual(from) } : {}),
        ...(to ? { startTime: LessThan(to) } : {}),
      },
      order: { startTime: 'ASC' },
    });
  }

  async generate(dto: GenerateSlotsDto): Promise<Slot[]> {
    const rangeStart = new Date(dto.rangeStart);
    const rangeEnd = new Date(dto.rangeEnd);

    if (rangeEnd <= rangeStart) {
      throw new BadRequestException('rangeEnd must be after rangeStart');
    }

    const durationMs = dto.slotDurationMinutes * 60 * 1000;
    const slots: Partial<Slot>[] = [];

    for (let start = rangeStart.getTime(); start + durationMs <= rangeEnd.getTime(); start += durationMs) {
      slots.push({
        consultantId: dto.consultantId,
        startTime: new Date(start),
        endTime: new Date(start + durationMs),
        status: SlotStatus.AVAILABLE,
      });
    }

    const created: Slot[] = [];
    for (const partial of slots) {
      try {
        created.push(await this.slotRepo.save(this.slotRepo.create(partial)));
      } catch {
        // slot already exists for this consultant/time - skip it
      }
    }
    return created;
  }
}
