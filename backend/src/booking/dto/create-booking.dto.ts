import { IsString, IsEmail, IsOptional, Length, Matches, IsUUID } from 'class-validator';

export class CreateBookingDto {
  @IsUUID()
  slotId: string;

  @IsString()
  @Length(2, 120)
  clientName: string;

  @IsEmail()
  clientEmail: string;

  @IsOptional()
  @Matches(/^[0-9+\-\s()]{6,20}$/, {
    message: 'clientPhone must be a valid phone number',
  })
  clientPhone?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}
