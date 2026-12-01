import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  Request,
  BadRequestException,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { LoansService } from './loans.service';
import { CreateLoanDto } from './dto/create-loan.dto';
import { UpdateLoanDto } from './dto/update-loan.dto';
import { CreateLoanPaymentDto } from './dto/create-loan-payment.dto';
import { CreateUploadUrlDto } from '../attachments/dto/create-upload-url.dto';
import { LoanResponseDto } from './dto/loan.response.dto';

@Controller('loans')
@UseGuards(AuthGuard)
export class LoansController {
  constructor(private loansService: LoansService) {}

  @Post()
  async createLoan(
    @Body() dto: CreateLoanDto,
    @Request() req,
  ): Promise<LoanResponseDto> {
    return this.loansService.create(dto, req.user.id);
  }

  @Get()
  async getAllLoans(@Request() req): Promise<LoanResponseDto[]> {
    return this.loansService.findAll(req.user.id);
  }

  @Get('lookup-member')
  async lookupMember(
    @Query('email') email: string,
    @Request() req,
  ): Promise<{
    found: boolean;
    self?: boolean;
    userId?: string;
    displayName?: string;
    email?: string | null;
  }> {
    return this.loansService.lookupMemberByEmail(email ?? '', req.user.id);
  }

  @Get(':id')
  async getLoanById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Request() req,
  ): Promise<LoanResponseDto> {
    return this.loansService.findById(id, req.user.id);
  }

  @Patch(':id')
  async updateLoan(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateLoanDto,
    @Request() req,
  ): Promise<LoanResponseDto> {
    return this.loansService.update(id, dto, req.user.id);
  }

  @Post(':id/payments/upload-url')
  async createPaymentUploadUrl(
    @Param('id', new ParseUUIDPipe()) loanId: string,
    @Body() dto: CreateUploadUrlDto,
    @Request() req,
  ): Promise<{ attachmentId: string; uploadUrl: string }> {
    return this.loansService.createPaymentUploadUrl(
      loanId,
      req.user.id,
      dto.contentType,
    );
  }

  @Get(':id/payments/:paymentId/attachment-url')
  async getPaymentAttachmentUrl(
    @Param('id', new ParseUUIDPipe()) loanId: string,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
    @Request() req,
  ): Promise<{ url: string }> {
    return this.loansService.getPaymentAttachmentUrl(
      loanId,
      paymentId,
      req.user.id,
    );
  }

  @Post(':id/payments')
  async createPayment(
    @Param('id', new ParseUUIDPipe()) loanId: string,
    @Body() dto: CreateLoanPaymentDto,
    @Request() req,
  ): Promise<{ id: string; status: string }> {
    if (dto.loanId !== loanId) throw new BadRequestException('Loan ID mismatch');
    return this.loansService.createPayment(dto, req.user.id);
  }

  @Patch('payments/:paymentId/confirm')
  async confirmPayment(
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
    @Request() req,
  ): Promise<{ success: boolean }> {
    await this.loansService.confirmPayment(paymentId, req.user.id);
    return { success: true };
  }

  @Get('edit-history/:historyId/acknowledge')
  async acknowledgeEditHistory(
    @Param('historyId', new ParseUUIDPipe()) historyId: string,
    @Request() req,
  ): Promise<{ success: boolean }> {
    await this.loansService.acknowledgeEditHistory(historyId, req.user.id);
    return { success: true };
  }
}
