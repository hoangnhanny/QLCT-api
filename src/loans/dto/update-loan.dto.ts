import { IsNumber, IsOptional, IsDateString, IsString } from 'class-validator';

export class UpdateLoanDto {
  @IsNumber()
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
  reason?: string;
}
