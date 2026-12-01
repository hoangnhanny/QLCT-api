import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { LoansService } from '../../src/loans/loans.service';
import { Loan, LoanStatus, LoanType } from '../../src/loans/entities/loan.entity';
import { LoanPayment, PaymentStatus } from '../../src/loans/entities/loan-payment.entity';
import { LoanEditHistory } from '../../src/loans/entities/loan-edit-history.entity';

describe('LoansService', () => {
  let service: LoansService;
  let mockLoanRepo: any;
  let mockPaymentRepo: any;
  let mockHistoryRepo: any;

  beforeEach(async () => {
    mockLoanRepo = {
      save: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
    };
    mockPaymentRepo = {
      save: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
    };
    mockHistoryRepo = {
      save: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LoansService,
        { provide: getRepositoryToken(Loan), useValue: mockLoanRepo },
        { provide: getRepositoryToken(LoanPayment), useValue: mockPaymentRepo },
        { provide: getRepositoryToken(LoanEditHistory), useValue: mockHistoryRepo },
      ],
    }).compile();

    service = module.get<LoansService>(LoansService);
  });

  describe('create', () => {
    it('should create a loan for a member', async () => {
      const dto = {
        borrowerId: 'user-1',
        lenderId: 'user-2',
        lenderName: 'User 2',
        amount: 1000,
        interestRate: 5,
        dueDate: '2026-12-15',
        reminderDate: '2026-12-10',
        type: LoanType.MEMBER,
      };

      mockLoanRepo.save.mockResolvedValue({
        id: 'loan-1',
        ...dto,
        createdById: 'user-1',
        isAggregated: false,
        status: LoanStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPaymentRepo.find.mockResolvedValue([]);

      const result = await service.create(dto, 'user-1');

      expect(result.id).toBeTruthy();
      expect(result.amount).toBe(1000);
      expect(result.totalPaid).toBe(0);
      expect(mockLoanRepo.save).toHaveBeenCalled();
    });
  });

  describe('findById', () => {
    it('should find loan by id', async () => {
      mockLoanRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        borrowerId: 'user-1',
        amount: 1000,
        status: LoanStatus.PENDING,
      });
      mockPaymentRepo.find.mockResolvedValue([]);

      const result = await service.findById('loan-1');

      expect(result.id).toBe('loan-1');
      expect(mockLoanRepo.findOne).toHaveBeenCalledWith({ where: { id: 'loan-1' } });
    });

    it('should throw NotFoundException if loan does not exist', async () => {
      mockLoanRepo.findOne.mockResolvedValue(null);

      await expect(service.findById('nonexistent')).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should update loan and create edit history', async () => {
      const loanId = 'loan-1';
      const userId = 'user-1';
      const loan = {
        id: loanId,
        borrowerId: 'user-1',
        amount: 1000,
        interestRate: 5,
        createdById: userId,
        status: LoanStatus.PENDING,
        dueDate: '2026-12-15',
        reminderDate: '2026-12-10',
      };

      mockLoanRepo.findOne.mockResolvedValue(loan);
      mockLoanRepo.save.mockResolvedValue(loan);
      mockHistoryRepo.save.mockResolvedValue({});
      mockPaymentRepo.find.mockResolvedValue([]);

      const updateDto = { amount: 1500 };
      await service.update(loanId, updateDto, userId);

      expect(mockLoanRepo.save).toHaveBeenCalled();
      expect(mockHistoryRepo.save).toHaveBeenCalled();
    });

    it('should throw ForbiddenException if not creator', async () => {
      mockLoanRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        createdById: 'user-1',
      });

      await expect(service.update('loan-1', { amount: 1500 }, 'user-2')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('createPayment', () => {
    it('should create a payment', async () => {
      mockLoanRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        borrowerId: 'user-1',
      });
      mockPaymentRepo.save.mockResolvedValue({
        id: 'payment-1',
        status: PaymentStatus.PENDING,
      });

      const result = await service.createPayment(
        { loanId: 'loan-1', amount: 500, date: '2026-12-11' },
        'user-1',
      );

      expect(result.id).toBeTruthy();
      expect(result.status).toBe(PaymentStatus.PENDING);
    });

    it('should forbid unrelated users from creating a payment', async () => {
      mockLoanRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        borrowerId: 'user-1',
        lenderId: 'user-2',
        createdById: 'user-1',
      });

      await expect(
        service.createPayment(
          { loanId: 'loan-1', amount: 500, date: '2026-12-11' },
          'user-3',
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('confirmPayment', () => {
    it('should confirm payment', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'payment-1',
        loanId: 'loan-1',
        amount: 500,
      });
      mockLoanRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        lenderId: 'user-1',
        amount: 1000,
      });
      mockPaymentRepo.find.mockResolvedValue([{ amount: 500 }]);
      mockPaymentRepo.save.mockResolvedValue({});

      await service.confirmPayment('payment-1', 'user-1');

      expect(mockPaymentRepo.save).toHaveBeenCalled();
    });

    it('should forbid borrower from confirming a linked member loan payment', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'payment-1',
        loanId: 'loan-1',
        amount: 500,
      });
      mockLoanRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        type: LoanType.MEMBER,
        lenderId: 'user-1',
        borrowerId: 'user-2',
        amount: 1000,
      });

      await expect(
        service.confirmPayment('payment-1', 'user-2'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('calculateTotalPaid', () => {
    it('should calculate total paid amount', async () => {
      mockPaymentRepo.find.mockResolvedValue([
        { amount: 300 },
        { amount: 200 },
      ]);

      const total = await service.calculateTotalPaid('loan-1');

      expect(total).toBe(500);
    });
  });

  describe('getLoansNeedingReminder', () => {
    it('should get loans with reminder date as today', async () => {
      mockLoanRepo.find.mockResolvedValue([
        { id: 'loan-1', reminderDate: '2026-12-01' },
      ]);

      const loans = await service.getLoansNeedingReminder();

      expect(loans).toHaveLength(1);
      expect(loans[0].id).toBe('loan-1');
    });
  });
});
