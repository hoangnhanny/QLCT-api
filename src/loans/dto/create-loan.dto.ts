import { IsUUID, IsString, IsNumber, IsPositive, IsOptional, IsBoolean, IsEnum, IsDateString } from 'class-validator';
import { LoanType } from '../entities/loan.entity';

export class CreateLoanDto {
  @IsUUID()
  borrowerId: string;

  @IsUUID()
  @IsOptional()
  lenderId?: string;

  @IsString()
  lenderName: string;

  @IsString()
  @IsOptional()
  linkedEmail?: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsNumber()
  @IsOptional()
  interestRate?: number;

  @IsDateString()
  @IsOptional()
  dueDate?: string;

  @IsDateString()
  @IsOptional()
  reminderDate?: string;

  @IsEnum(LoanType)
  type: LoanType;

  @IsBoolean()
  @IsOptional()
  isAggregated?: boolean;
}
