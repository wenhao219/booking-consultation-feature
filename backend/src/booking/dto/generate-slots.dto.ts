import { IsString, IsISO8601, IsInt, Min, Max } from 'class-validator';

export class GenerateSlotsDto {
  @IsString()
  consultantId: string;

  @IsISO8601()
  rangeStart: string;

  @IsISO8601()
  rangeEnd: string;

  @IsInt()
  @Min(5)
  @Max(240)
  slotDurationMinutes: number;
}
