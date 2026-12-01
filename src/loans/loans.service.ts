import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { Loan, LoanStatus, LoanType } from './entities/loan.entity';
import { LoanPayment, PaymentStatus } from './entities/loan-payment.entity';
import { LoanEditHistory } from './entities/loan-edit-history.entity';
import { CreateLoanDto } from './dto/create-loan.dto';
import { UpdateLoanDto } from './dto/update-loan.dto';
import { CreateLoanPaymentDto } from './dto/create-loan-payment.dto';
import { LoanResponseDto } from './dto/loan.response.dto';

@Injectable()
export class LoansService {
  constructor(
    @InjectRepository(Loan)
    private loanRepository: Repository<Loan>,
    @InjectRepository(LoanPayment)
    private paymentRepository: Repository<LoanPayment>,
    @InjectRepository(LoanEditHistory)
    private historyRepository: Repository<LoanEditHistory>,
  ) {}

  async create(dto: CreateLoanDto, userId: string): Promise<LoanResponseDto> {
    const loan = new Loan();
    loan.id = uuid();
    loan.borrowerId = dto.borrowerId;
    loan.lenderId = dto.lenderId || null;
    loan.lenderName = dto.lenderName;
    loan.amount = dto.amount;
    loan.interestRate = dto.interestRate || null;
    loan.dueDate = dto.dueDate || null;
    loan.reminderDate = dto.reminderDate || null;
    loan.type = dto.type;
    loan.createdById = userId;
    loan.isAggregated = dto.isAggregated || false;
    loan.status = LoanStatus.PENDING;
    loan.createdAt = new Date();
    loan.updatedAt = new Date();

    await this.loanRepository.save(loan);
    const { totalPaid, confirmedPaid } = await this.calculatePaidTotals(loan.id);
    return LoanResponseDto.fromEntity(loan, totalPaid, undefined, undefined, confirmedPaid);
  }

  async findById(id: string): Promise<LoanResponseDto> {
    const loan = await this.loanRepository.findOne({ where: { id } });
    if (!loan) throw new NotFoundException('Loan not found');
    const [payments, editHistory] = await Promise.all([
      this.paymentRepository.find({
        where: { loanId: id },
        order: { date: 'DESC', createdAt: 'DESC' },
      }),
      this.historyRepository.find({
        where: { loanId: id },
        order: { createdAt: 'DESC' },
      }),
    ]);
    const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const confirmedPaid = payments
      .filter((p) => p.status === PaymentStatus.CONFIRMED)
      .reduce((sum, p) => sum + Number(p.amount), 0);
    return LoanResponseDto.fromEntity(
      loan,
      totalPaid,
      payments,
      editHistory,
      confirmedPaid,
    );
  }

  async findAll(userId: string): Promise<LoanResponseDto[]> {
    const loans = await this.loanRepository.find({
      where: [
        { borrowerId: userId },
        { createdById: userId },
        { lenderId: userId },
      ],
      order: { createdAt: 'DESC' },
    });

    return Promise.all(
      loans.map(async (loan) => {
        const { totalPaid, confirmedPaid } = await this.calculatePaidTotals(loan.id);
        return LoanResponseDto.fromEntity(loan, totalPaid, undefined, undefined, confirmedPaid);
      }),
    );
  }

  async findByBorrowerId(borrowerId: string): Promise<LoanResponseDto[]> {
    const loans = await this.loanRepository.find({
      where: { borrowerId },
      order: { createdAt: 'DESC' },
    });

    return Promise.all(
      loans.map(async (loan) => {
        const { totalPaid, confirmedPaid } = await this.calculatePaidTotals(loan.id);
        return LoanResponseDto.fromEntity(loan, totalPaid, undefined, undefined, confirmedPaid);
      }),
    );
  }

  async findByLenderId(lenderId: string): Promise<LoanResponseDto[]> {
    const loans = await this.loanRepository.find({
      where: { lenderId },
      order: { createdAt: 'DESC' },
    });

    return Promise.all(
      loans.map(async (loan) => {
        const { totalPaid, confirmedPaid } = await this.calculatePaidTotals(loan.id);
        return LoanResponseDto.fromEntity(loan, totalPaid, undefined, undefined, confirmedPaid);
      }),
    );
  }

  async update(id: string, dto: UpdateLoanDto, userId: string): Promise<LoanResponseDto> {
    const loan = await this.loanRepository.findOne({ where: { id } });
    if (!loan) throw new NotFoundException('Loan not found');
    if (loan.createdById !== userId) throw new ForbiddenException('Only creator can edit');

    const changes: Array<{ field: string; old: unknown; new: unknown }> = [];

    if (dto.amount !== undefined && dto.amount !== loan.amount) {
      changes.push({ field: 'amount', old: loan.amount, new: dto.amount });
      loan.amount = dto.amount;
    }
    if (dto.interestRate !== undefined && dto.interestRate !== loan.interestRate) {
      changes.push({ field: 'interestRate', old: loan.interestRate, new: dto.interestRate });
      loan.interestRate = dto.interestRate;
    }
    if (dto.dueDate !== undefined && dto.dueDate !== loan.dueDate) {
      changes.push({ field: 'dueDate', old: loan.dueDate, new: dto.dueDate });
      loan.dueDate = dto.dueDate;
    }
    if (dto.reminderDate !== undefined && dto.reminderDate !== loan.reminderDate) {
      changes.push({ field: 'reminderDate', old: loan.reminderDate, new: dto.reminderDate });
      loan.reminderDate = dto.reminderDate;
    }

    loan.updatedAt = new Date();
    await this.loanRepository.save(loan);

    // Save edit history
    for (const change of changes) {
      const history = new LoanEditHistory();
      history.id = uuid();
      history.loanId = id;
      history.editedById = userId;
      history.fieldChanged = change.field;
      history.oldValue = String(change.old);
      history.newValue = String(change.new);
      history.reason = dto.reason || null;
      history.acknowledged = false;
      history.createdAt = new Date();
      await this.historyRepository.save(history);
    }

    const { totalPaid, confirmedPaid } = await this.calculatePaidTotals(id);
    return LoanResponseDto.fromEntity(loan, totalPaid, undefined, undefined, confirmedPaid);
  }

  async createPayment(dto: CreateLoanPaymentDto, userId: string): Promise<{ id: string; status: PaymentStatus }> {
    const loan = await this.loanRepository.findOne({ where: { id: dto.loanId } });
    if (!loan) throw new NotFoundException('Loan not found');
    if (loan.status === LoanStatus.PAID) {
      throw new BadRequestException('Khoản vay đã được thanh toán đầy đủ');
    }
    const loanAmount = Number(loan.amount);
    if (Number.isFinite(loanAmount) && loanAmount > 0) {
      const { totalPaid } = await this.calculatePaidTotals(loan.id);
      if (totalPaid >= loanAmount) {
        throw new BadRequestException('Khoản vay đã được thanh toán đầy đủ');
      }
    }

    const isNonMemberLoan =
      loan.type === LoanType.EXTERNAL || loan.type === LoanType.INSTITUTION;

    const payment = new LoanPayment();
    payment.id = uuid();
    payment.loanId = dto.loanId;
    payment.payerId = userId;
    payment.amount = dto.amount;
    payment.date = dto.date;
    payment.attachmentId = dto.attachmentId || null;
    payment.status = isNonMemberLoan
      ? PaymentStatus.CONFIRMED
      : PaymentStatus.PENDING;
    payment.createdAt = new Date();
    payment.updatedAt = new Date();

    await this.paymentRepository.save(payment);

    if (isNonMemberLoan) {
      const { confirmedPaid } = await this.calculatePaidTotals(loan.id);
      if (confirmedPaid >= Number(loan.amount)) {
        loan.status = LoanStatus.PAID;
        loan.updatedAt = new Date();
        await this.loanRepository.save(loan);
      }
    }

    return { id: payment.id, status: payment.status };
  }

  async confirmPayment(paymentId: string, userId: string): Promise<void> {
    const payment = await this.paymentRepository.findOne({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');

    const loan = await this.loanRepository.findOne({ where: { id: payment.loanId } });
    if (!loan) throw new NotFoundException('Loan not found');

    // Allow both borrower and lender to confirm
    const isInvolved = loan.lenderId === userId || loan.borrowerId === userId || loan.createdById === userId;
    if (!isInvolved) {
      throw new ForbiddenException('You cannot confirm this payment');
    }

    payment.status = PaymentStatus.CONFIRMED;
    payment.updatedAt = new Date();
    await this.paymentRepository.save(payment);

    // Check if fully paid
    const { confirmedPaid } = await this.calculatePaidTotals(loan.id);
    if (confirmedPaid >= Number(loan.amount)) {
      loan.status = LoanStatus.PAID;
      await this.loanRepository.save(loan);
    }
  }

  async calculatePaidTotals(
    loanId: string,
  ): Promise<{ totalPaid: number; confirmedPaid: number }> {
    const payments =
      (await this.paymentRepository.find({
        where: { loanId },
      })) ?? [];
    const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const confirmedPaid = payments
      .filter((p) => p.status === PaymentStatus.CONFIRMED)
      .reduce((sum, p) => sum + Number(p.amount), 0);
    return { totalPaid, confirmedPaid };
  }

  async calculateTotalPaid(loanId: string): Promise<number> {
    const payments = await this.paymentRepository.find({
      where: { loanId },
    });
    return payments.reduce((sum, p) => sum + Number(p.amount), 0);
  }

  async getLoansNeedingReminder(): Promise<Loan[]> {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    return this.loanRepository.find({
      where: {
        reminderDate: today,
      },
    });
  }

  async acknowledgeEditHistory(historyId: string): Promise<void> {
    const history = await this.historyRepository.findOne({ where: { id: historyId } });
    if (!history) throw new NotFoundException('History not found');
    history.acknowledged = true;
    await this.historyRepository.save(history);
  }
}
