import { IsUUID, IsNumber, IsDateString, IsOptional } from 'class-validator';

export class CreateLoanPaymentDto {
  @IsUUID()
  loanId: string;

  @IsNumber()
  amount: number;

  @IsDateString()
  date: string;

  @IsUUID()
  @IsOptional()
  attachmentId?: string;
}
