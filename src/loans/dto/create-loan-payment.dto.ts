import { IsUUID, IsNumber, IsPositive, IsDateString, IsOptional } from 'class-validator';

export class CreateLoanPaymentDto {
  @IsUUID()
  loanId: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsDateString()
  date: string;

  @IsUUID()
  @IsOptional()
  attachmentId?: string;
}
