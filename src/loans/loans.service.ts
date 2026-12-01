import { Injectable, NotFoundException, ForbiddenException, BadRequestException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, In, Repository } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { Loan, LoanStatus, LoanType } from './entities/loan.entity';
import { LoanPayment, PaymentStatus } from './entities/loan-payment.entity';
import { LoanEditHistory } from './entities/loan-edit-history.entity';
import { Profile } from '../database/entities/profile.entity';
import { PushService } from '../push/push.service';
import { SupabaseService } from '../supabase/supabase.service';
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
    @Optional()
    @InjectRepository(Profile)
    private profileRepository?: Repository<Profile>,
    @Optional()
    private pushService?: PushService,
    @Optional()
    private supabaseService?: SupabaseService,
  ) {}

  async lookupMemberByEmail(
    email: string,
    currentUserId: string,
  ): Promise<{
    found: boolean;
    self?: boolean;
    userId?: string;
    displayName?: string;
    email?: string | null;
  }> {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !this.profileRepository) {
      return { found: false };
    }
    const profile = await this.profileRepository.findOne({
      where: { email: ILike(normalized) },
    });
    if (!profile) {
      return { found: false };
    }
    if (profile.userId === currentUserId) {
      return { found: false, self: true };
    }
    return {
      found: true,
      userId: profile.userId,
      displayName: profile.displayName?.trim() || profile.email || 'Thành viên',
      email: profile.email,
    };
  }

  private async resolveCounterpartyName(
    loan: Loan,
    viewerId?: string,
  ): Promise<string | undefined> {
    if (
      !viewerId ||
      !this.profileRepository ||
      loan.type !== LoanType.MEMBER ||
      loan.borrowerId === loan.lenderId
    ) {
      return undefined;
    }

    const otherUserId =
      viewerId === loan.lenderId
        ? loan.borrowerId
        : viewerId === loan.borrowerId
          ? loan.lenderId
          : null;
    if (!otherUserId) return undefined;

    const profile = await this.profileRepository.findOne({
      where: { userId: otherUserId },
    });
    if (!profile) return undefined;
    return profile.displayName?.trim() || profile.email || undefined;
  }

  async create(dto: CreateLoanDto, userId: string): Promise<LoanResponseDto> {
    if (dto.dueDate) {
      const todayIso = new Date().toISOString().split('T')[0];
      if (dto.dueDate < todayIso) {
        throw new BadRequestException('Ngày đáo hạn không được nằm trong quá khứ');
      }
    }
    let borrowerId = dto.borrowerId;
    let lenderId = dto.lenderId || null;
    let lenderName = dto.lenderName;

    if (dto.type === LoanType.MEMBER && dto.linkedEmail?.trim()) {
      const lookup = await this.lookupMemberByEmail(dto.linkedEmail, userId);
      if (lookup.self) {
        throw new BadRequestException(
          'Không thể liên kết khoản vay với chính tài khoản của bạn',
        );
      }
      if (!lookup.found || !lookup.userId) {
        throw new BadRequestException(
          'Không tìm thấy tài khoản thành viên với email này',
        );
      }
      if (lenderId === userId) {
        // Current user is lending to the resolved member
        borrowerId = lookup.userId;
      } else {
        // Current user is borrowing from the resolved member
        borrowerId = userId;
        lenderId = lookup.userId;
      }
      lenderName = lookup.displayName || lenderName;
    }

    const loan = new Loan();
    loan.id = uuid();
    loan.borrowerId = borrowerId;
    loan.lenderId = lenderId;
    loan.lenderName = lenderName;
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
    await this.notifyLinkedMemberOnCreate(loan, userId);
    const { totalPaid, confirmedPaid } = await this.calculatePaidTotals(loan.id);
    return LoanResponseDto.fromEntity(loan, totalPaid, undefined, undefined, confirmedPaid);
  }

  private async notifyLinkedMemberOnCreate(loan: Loan, creatorId: string): Promise<void> {
    if (
      !this.pushService ||
      loan.type !== LoanType.MEMBER ||
      !loan.lenderId ||
      loan.borrowerId === loan.lenderId
    ) {
      return;
    }

    const targetUserId =
      loan.lenderId === creatorId ? loan.borrowerId : loan.lenderId;

    let creatorName = 'Thành viên';
    if (this.profileRepository) {
      const profile = await this.profileRepository.findOne({
        where: { userId: creatorId },
      });
      creatorName =
        profile?.displayName?.trim() || profile?.email || 'Thành viên';
    }

    const formattedAmount = `${Math.round(Number(loan.amount)).toLocaleString('vi-VN')} ₫`;
    const isCreatorLender = loan.lenderId === creatorId;

    try {
      await this.pushService.send([targetUserId], {
        title: isCreatorLender
          ? 'Khoản vay mới được liên kết'
          : 'Khoản cho vay mới được liên kết',
        body: isCreatorLender
          ? `${creatorName} đã ghi nhận cho bạn vay ${formattedAmount}.`
          : `${creatorName} đã ghi nhận vay bạn ${formattedAmount}.`,
        url: `/loans/${loan.id}`,
      });
    } catch {
      // Notification failure should never block loan creation
    }
  }

  private isUserInvolved(loan: Loan, userId: string): boolean {
    return (
      loan.borrowerId === userId ||
      loan.lenderId === userId ||
      loan.createdById === userId
    );
  }

  async findById(id: string, viewerId?: string): Promise<LoanResponseDto> {
    const loan = await this.loanRepository.findOne({ where: { id } });
    if (!loan) throw new NotFoundException('Loan not found');
    if (viewerId && !this.isUserInvolved(loan, viewerId)) {
      throw new ForbiddenException('Bạn không có quyền xem khoản vay này');
    }
    const [payments, editHistory, counterpartyName] = await Promise.all([
      this.paymentRepository.find({
        where: { loanId: id },
        order: { date: 'DESC', createdAt: 'DESC' },
      }),
      this.historyRepository.find({
        where: { loanId: id },
        order: { createdAt: 'DESC' },
      }),
      this.resolveCounterpartyName(loan, viewerId),
    ]);
    const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const confirmedPaid = payments
      .filter((p) => p.status === PaymentStatus.CONFIRMED)
      .reduce((sum, p) => sum + Number(p.amount), 0);
    const payerNames: Record<string, string> = {};
    if (this.profileRepository && payments.length > 0) {
      const payerIds = Array.from(
        new Set(payments.map((p) => p.payerId).filter(Boolean)),
      );
      if (payerIds.length > 0) {
        const profiles = await this.profileRepository.find({
          where: { userId: In(payerIds) },
        });
        for (const profile of profiles) {
          const name = profile.displayName?.trim() || profile.email;
          if (name) payerNames[profile.userId] = name;
        }
      }
    }
    return LoanResponseDto.fromEntity(
      loan,
      totalPaid,
      payments,
      editHistory,
      confirmedPaid,
      counterpartyName,
      payerNames,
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
        const [{ totalPaid, confirmedPaid }, counterpartyName] = await Promise.all([
          this.calculatePaidTotals(loan.id),
          this.resolveCounterpartyName(loan, userId),
        ]);
        return LoanResponseDto.fromEntity(
          loan,
          totalPaid,
          undefined,
          undefined,
          confirmedPaid,
          counterpartyName,
        );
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

    if (dto.amount !== undefined && Number(dto.amount) !== Number(loan.amount)) {
      changes.push({ field: 'amount', old: loan.amount, new: dto.amount });
      loan.amount = dto.amount;
    }
    if (
      dto.interestRate !== undefined &&
      Number(dto.interestRate) !== Number(loan.interestRate)
    ) {
      changes.push({ field: 'interestRate', old: loan.interestRate, new: dto.interestRate });
      loan.interestRate = dto.interestRate;
    }
    if (dto.dueDate !== undefined && dto.dueDate !== loan.dueDate) {
      if (dto.dueDate) {
        const todayIso = new Date().toISOString().split('T')[0];
        if (dto.dueDate < todayIso) {
          throw new BadRequestException('Ngày đáo hạn không được nằm trong quá khứ');
        }
      }
      changes.push({ field: 'dueDate', old: loan.dueDate, new: dto.dueDate });
      loan.dueDate = dto.dueDate;
    }
    if (dto.reminderDate !== undefined && dto.reminderDate !== loan.reminderDate) {
      changes.push({ field: 'reminderDate', old: loan.reminderDate, new: dto.reminderDate });
      loan.reminderDate = dto.reminderDate;
    }

    if (dto.unlinkMember) {
      const prevCounterparty =
        (await this.resolveCounterpartyName(loan, userId)) || loan.lenderName;
      if (loan.lenderId === userId) {
        loan.borrowerId = userId;
      } else {
        loan.lenderId = null;
      }
      changes.push({
        field: 'linkedMember',
        old: prevCounterparty,
        new: 'Đã hủy liên kết',
      });
    } else if (dto.linkedEmail?.trim()) {
      const lookup = await this.lookupMemberByEmail(dto.linkedEmail, userId);
      if (lookup.self) {
        throw new BadRequestException(
          'Không thể liên kết khoản vay với chính tài khoản của bạn',
        );
      }
      if (!lookup.found || !lookup.userId) {
        throw new BadRequestException(
          'Không tìm thấy tài khoản thành viên với email này',
        );
      }
      const prevCounterparty =
        (await this.resolveCounterpartyName(loan, userId)) || loan.lenderName;
      if (loan.lenderId === userId) {
        loan.borrowerId = lookup.userId;
      } else {
        loan.borrowerId = userId;
        loan.lenderId = lookup.userId;
      }
      loan.type = LoanType.MEMBER;
      loan.lenderName = lookup.displayName || loan.lenderName;
      changes.push({
        field: 'linkedMember',
        old: prevCounterparty,
        new: loan.lenderName,
      });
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
    const nextAmount = Number(loan.amount);
    if (Number.isFinite(nextAmount) && nextAmount > 0) {
      const nextStatus =
        confirmedPaid >= nextAmount ? LoanStatus.PAID : LoanStatus.PENDING;
      if (loan.status !== nextStatus) {
        loan.status = nextStatus;
        await this.loanRepository.save(loan);
      }
    }

    const counterpartyName = await this.resolveCounterpartyName(loan, userId);
    return LoanResponseDto.fromEntity(
      loan,
      totalPaid,
      undefined,
      undefined,
      confirmedPaid,
      counterpartyName,
    );
  }

  async createPayment(dto: CreateLoanPaymentDto, userId: string): Promise<{ id: string; status: PaymentStatus }> {
    const loan = await this.loanRepository.findOne({ where: { id: dto.loanId } });
    if (!loan) throw new NotFoundException('Loan not found');
    if (!this.isUserInvolved(loan, userId)) {
      throw new ForbiddenException(
        'Bạn không có quyền ghi nhận thanh toán cho khoản vay này',
      );
    }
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

  async createPaymentUploadUrl(
    loanId: string,
    userId: string,
    contentType: 'image/jpeg' | 'image/png' | 'image/webp',
  ): Promise<{ attachmentId: string; uploadUrl: string }> {
    const loan = await this.loanRepository.findOne({ where: { id: loanId } });
    if (!loan) throw new NotFoundException('Loan not found');
    if (!this.isUserInvolved(loan, userId)) {
      throw new ForbiddenException(
        'Bạn không có quyền tải ảnh cho khoản công nợ này',
      );
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(contentType)) {
      throw new BadRequestException(
        `Invalid content type "${contentType}". Allowed: image/jpeg, image/png, image/webp`,
      );
    }

    if (!this.supabaseService) {
      throw new BadRequestException('Storage service is unavailable');
    }

    const attachmentId = uuid();
    const path = `loan-payments/${loanId}/${attachmentId}`;
    const { data, error } = await this.supabaseService.client.storage
      .from('receipts')
      .createSignedUploadUrl(path);

    if (error || !data) {
      throw new BadRequestException(
        `Failed to create upload URL: ${error?.message ?? 'unknown error'}`,
      );
    }

    return { attachmentId, uploadUrl: data.signedUrl };
  }

  async getPaymentAttachmentUrl(
    loanId: string,
    paymentId: string,
    userId: string,
  ): Promise<{ url: string }> {
    const loan = await this.loanRepository.findOne({ where: { id: loanId } });
    if (!loan) throw new NotFoundException('Loan not found');
    if (!this.isUserInvolved(loan, userId)) {
      throw new ForbiddenException(
        'Bạn không có quyền xem ảnh của khoản công nợ này',
      );
    }

    const payment = await this.paymentRepository.findOne({
      where: { id: paymentId, loanId },
    });
    if (!payment || !payment.attachmentId) {
      throw new NotFoundException('Payment has no image attachment');
    }

    if (!this.supabaseService) {
      throw new BadRequestException('Storage service is unavailable');
    }

    const path = `loan-payments/${loanId}/${payment.attachmentId}`;
    const { data, error } = await this.supabaseService.client.storage
      .from('receipts')
      .createSignedUrl(path, 300);

    if (error || !data) {
      throw new BadRequestException(
        `Failed to create view URL: ${error?.message ?? 'unknown error'}`,
      );
    }

    return { url: data.signedUrl };
  }

  async confirmPayment(paymentId: string, userId: string): Promise<void> {
    const payment = await this.paymentRepository.findOne({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');

    const loan = await this.loanRepository.findOne({ where: { id: payment.loanId } });
    if (!loan) throw new NotFoundException('Loan not found');

    const isLinkedMember =
      loan.type === LoanType.MEMBER &&
      Boolean(loan.lenderId) &&
      loan.borrowerId !== loan.lenderId;

    if (isLinkedMember) {
      if (loan.lenderId !== userId) {
        throw new ForbiddenException(
          'Chỉ bên cho vay mới có quyền xác nhận thanh toán',
        );
      }
    } else {
      const isInvolved =
        loan.lenderId === userId ||
        loan.borrowerId === userId ||
        loan.createdById === userId;
      if (!isInvolved) {
        throw new ForbiddenException('You cannot confirm this payment');
      }
    }

    if (payment.status === PaymentStatus.CONFIRMED) {
      return;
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

  async acknowledgeEditHistory(historyId: string, userId?: string): Promise<void> {
    const history = await this.historyRepository.findOne({ where: { id: historyId } });
    if (!history) throw new NotFoundException('History not found');
    if (userId) {
      const loan = await this.loanRepository.findOne({ where: { id: history.loanId } });
      if (!loan || !this.isUserInvolved(loan, userId)) {
        throw new ForbiddenException('Bạn không có quyền xác nhận lịch sử này');
      }
      if (history.editedById === userId) {
        throw new ForbiddenException(
          'Không thể tự xác nhận chỉnh sửa do chính bạn thực hiện',
        );
      }
    }
    history.acknowledged = true;
    await this.historyRepository.save(history);
  }
}
