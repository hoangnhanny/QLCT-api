import { Loan, LoanStatus, LoanType } from '../entities/loan.entity';
import { LoanPayment, PaymentStatus } from '../entities/loan-payment.entity';
import { LoanEditHistory } from '../entities/loan-edit-history.entity';

export interface LoanPaymentResponseItem {
  id: string;
  amount: number;
  date: string;
  status: PaymentStatus;
  payerId: string;
  payerName?: string;
  attachmentId?: string | null;
}

export interface LoanEditHistoryResponseItem {
  id: string;
  editedById: string;
  fieldChanged: string;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  acknowledged: boolean;
  createdAt: Date;
}

export class LoanResponseDto {
  id: string;
  borrowerId: string;
  lenderId: string | null;
  lenderName: string;
  counterpartyName?: string;
  amount: number;
  interestRate: number | null;
  dueDate: string | null;
  reminderDate: string | null;
  status: LoanStatus;
  type: LoanType;
  createdById: string;
  isAggregated: boolean;
  totalPaid: number;
  confirmedPaid: number;
  createdAt: Date;
  updatedAt: Date;
  payments?: LoanPaymentResponseItem[];
  editHistory?: LoanEditHistoryResponseItem[];

  static fromEntity(
    loan: Loan,
    totalPaid: number,
    payments?: LoanPayment[],
    editHistory?: LoanEditHistory[],
    confirmedPaid?: number,
    counterpartyName?: string,
    payerNames?: Record<string, string>,
  ): LoanResponseDto {
    const dto = new LoanResponseDto();
    dto.id = loan.id;
    dto.borrowerId = loan.borrowerId;
    dto.lenderId = loan.lenderId;
    dto.lenderName = loan.lenderName;
    if (counterpartyName) {
      dto.counterpartyName = counterpartyName;
    }
    dto.amount = Number(loan.amount);
    dto.interestRate =
      loan.interestRate !== null && loan.interestRate !== undefined
        ? Number(loan.interestRate)
        : null;
    dto.dueDate = loan.dueDate;
    dto.reminderDate = loan.reminderDate;
    dto.status = loan.status;
    dto.type = loan.type;
    dto.createdById = loan.createdById;
    dto.isAggregated = loan.isAggregated;
    dto.totalPaid = Number(totalPaid);
    dto.confirmedPaid = Number(confirmedPaid ?? 0);
    dto.createdAt = loan.createdAt;
    dto.updatedAt = loan.updatedAt;
    if (payments) {
      dto.payments = payments.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        date: p.date,
        status: p.status,
        payerId: p.payerId,
        ...(payerNames?.[p.payerId] ? { payerName: payerNames[p.payerId] } : {}),
        ...(p.attachmentId ? { attachmentId: p.attachmentId } : {}),
      }));
    }
    if (editHistory) {
      dto.editHistory = editHistory.map((h) => ({
        id: h.id,
        editedById: h.editedById,
        fieldChanged: h.fieldChanged,
        oldValue: h.oldValue,
        newValue: h.newValue,
        reason: h.reason,
        acknowledged: h.acknowledged,
        createdAt: h.createdAt,
      }));
    }
    return dto;
  }
}
