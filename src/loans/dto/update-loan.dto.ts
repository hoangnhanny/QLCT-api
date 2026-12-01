import { IsBoolean, IsNumber, IsPositive, IsOptional, IsDateString, IsString } from 'class-validator';

export class UpdateLoanDto {
  @IsNumber()
  @IsPositive()
  @IsOptional()
  amount?: number;

  @IsNumber()
  @IsOptional()
  interestRate?: number;

  @IsDateString()
  @IsOptional()
  dueDate?: string;

  @IsDateString()
  @IsOptional()
  reminderDate?: string;

  @IsString()
  @IsOptional()
  linkedEmail?: string;

  @IsBoolean()
  @IsOptional()
  unlinkMember?: boolean;

  @IsString()
  @IsOptional()
  reason?: string;
}
