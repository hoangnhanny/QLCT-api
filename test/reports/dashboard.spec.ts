import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { ReportsService } from '../../src/reports/reports.service';
import { DashboardStatsDto } from '../../src/reports/dto/dashboard-stats.dto';

describe('DashboardStats (Reports)', () => {
  let reportsService: ReportsService;
  let dataSource: DataSource;

  beforeEach(async () => {
    // Mock setup will use in-memory test DB
    // For now, create minimal mock
    const mockDataSource = {
      query: jest.fn(),
    } as any;

    const module = await Test.createTestingModule({
      providers: [
        ReportsService,
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    reportsService = module.get<ReportsService>(ReportsService);
    dataSource = module.get<DataSource>(DataSource);
  });

  describe('getDashboardStats', () => {
    it('should return correct total spent for month', async () => {
      const ledgerId = 'ledger-1';
      const memberId = 'member-1';

      // Mock: query returns aggregated expenses (GROUP BY category_name in SQL)
      const mockExpenses = [
        {
          category_name: 'Ăn uống',
          amount: 150000, // already summed
        },
        {
          category_name: 'Mua sắm',
          amount: 200000,
        },
      ];

      (dataSource.query as jest.Mock)
        .mockResolvedValueOnce(mockExpenses) // expenses query
        .mockResolvedValueOnce([{ budget: 500000 }]) // budget query
        .mockResolvedValueOnce([{ total: 0 }]); // previous month query

      const result = await reportsService.getDashboardStats(
        ledgerId,
        memberId,
      );

      expect(result.totalSpent).toBe(350000);
      expect(result.spendingByCategory).toHaveLength(2);
    });

    it('should calculate budget remaining correctly', async () => {
      const ledgerId = 'ledger-1';
      const memberId = 'member-1';

      (dataSource.query as jest.Mock)
        .mockResolvedValueOnce([{ category_name: 'Ăn uống', amount: 100000 }])
        .mockResolvedValueOnce([{ budget: 500000 }])
        .mockResolvedValueOnce([]);

      const result = await reportsService.getDashboardStats(
        ledgerId,
        memberId,
      );

      expect(result.budgetRemaining).toBe(400000);
    });

    it('should group spending by category with percentages', async () => {
      (dataSource.query as jest.Mock)
        .mockResolvedValueOnce([
          { category_name: 'Ăn uống', amount: 300000 },
          { category_name: 'Mua sắm', amount: 200000 },
        ])
        .mockResolvedValueOnce([{ budget: 500000 }])
        .mockResolvedValueOnce([]);

      const result = await reportsService.getDashboardStats(
        'ledger-1',
        'member-1',
      );

      expect(result.spendingByCategory).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'Ăn uống',
            amount: 300000,
            percentage: 60,
          }),
          expect.objectContaining({
            name: 'Mua sắm',
            amount: 200000,
            percentage: 40,
          }),
        ]),
      );
    });

    it('should compare current vs previous month', async () => {
      (dataSource.query as jest.Mock)
        .mockResolvedValueOnce([{ category_name: 'Ăn uống', amount: 100000 }]) // current
        .mockResolvedValueOnce([{ budget: 500000 }])
        .mockResolvedValueOnce([{ total: 80000 }]); // previous month total

      const result = await reportsService.getDashboardStats(
        'ledger-1',
        'member-1',
      );

      expect(result.monthlyComparison.currentMonth).toBe(100000);
      expect(result.monthlyComparison.previousMonth).toBe(80000);
      expect(result.monthlyComparison.percentageChange).toBeCloseTo(25, 1);
    });

    it('should trigger budget alert when >80% spent', async () => {
      (dataSource.query as jest.Mock)
        .mockResolvedValueOnce([{ category_name: 'Ăn uống', amount: 420000 }]) // 420/500 = 84%
        .mockResolvedValueOnce([{ budget: 500000 }])
        .mockResolvedValueOnce([{ total: 0 }]);

      const result = await reportsService.getDashboardStats(
        'ledger-1',
        'member-1',
      );

      expect(result.budgetAlert).toBeDefined();
      expect(result.budgetAlert).toContain('84%');
    });

    it('should return empty categories when no expenses', async () => {
      (dataSource.query as jest.Mock)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ budget: 500000 }])
        .mockResolvedValueOnce([]);

      const result = await reportsService.getDashboardStats(
        'ledger-1',
        'member-1',
      );

      expect(result.totalSpent).toBe(0);
      expect(result.spendingByCategory).toHaveLength(0);
      expect(result.budgetAlert).toBeUndefined();
    });
  });
});
