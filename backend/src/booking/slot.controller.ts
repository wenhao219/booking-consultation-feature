import { Controller, Get, Post, Body, Query, BadRequestException } from '@nestjs/common';
import { SlotService } from './slot.service';
import { GenerateSlotsDto } from './dto/generate-slots.dto';

@Controller('slots')
export class SlotController {
  constructor(private readonly slotService: SlotService) {}

  @Get()
  findAvailable(
    @Query('consultantId') consultantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (!consultantId) {
      throw new BadRequestException('consultantId query param is required');
    }
    return this.slotService.findAvailable(
      consultantId,
      from ? new Date(from) : undefined,
      to ? new Date(to) : undefined,
    );
  }

  @Post('generate')
  generate(@Body() dto: GenerateSlotsDto) {
    return this.slotService.generate(dto);
  }
}
