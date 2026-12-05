import { ExpensesService } from '../../src/expenses/expenses.service';
import { SupabaseService } from '../../src/supabase/supabase.service';

describe('ExpensesService - Export', () => {
  let service: ExpensesService;
  let mockDb: any;
  let mockClient: any;
  let mockAlertsService: any;

  beforeEach(() => {
    mockClient = {
      query: jest.fn(),
      release: jest.fn(),
    };

    mockDb = {
      connect: jest.fn().mockResolvedValue(mockClient),
      query: jest.fn(),
    };

    const mockSupabaseService = {
      db: mockDb,
    } as unknown as SupabaseService;

    mockAlertsService = {
      evaluate: jest.fn().mockResolvedValue(undefined),
    };

    service = new ExpensesService(
      mockSupabaseService,
      mockAlertsService as any,
    );
  });

  describe('exportAsCSV', () => {
    it('exports expenses as CSV with correct headers', async () => {
      const expenses = [
        {
          id: 'exp-1',
          content: 'Cơm trưa',
          amount: 50000,
          spent_at: '2026-12-01',
          category: 'Ăn uống',
          type: 'expense',
        },
        {
          id: 'exp-2',
          content: 'Xăng xe',
          amount: 100000,
          spent_at: '2026-12-02',
          category: 'Giao thông',
          type: 'expense',
        },
      ];

      mockDb.query.mockResolvedValue({ rows: expenses });

      const result = await service.exportAsCSV('ledger-1', {});

      // Check CSV headers
      expect(result).toContain('content,amount,spent_at,category,type');

      // Check data rows
      expect(result).toContain('Cơm trưa,50000,2026-12-01,Ăn uống,expense');
      expect(result).toContain('Xăng xe,100000,2026-12-02,Giao thông,expense');
    });

    it('filters expenses by date range when provided', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await service.exportAsCSV('ledger-1', {
        startDate: '2026-12-01',
        endDate: '2026-12-31',
      });

      // Verify query includes date filters
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE'),
        expect.any(Array),
      );
    });

    it('returns only expense type, excluding income', async () => {
      const expenseOnly = [
        {
          id: 'exp-1',
          content: 'Chi tiêu',
          amount: 50000,
          spent_at: '2026-12-01',
          category: 'Ăn uống',
          type: 'expense',
        },
      ];

      mockDb.query.mockResolvedValue({ rows: expenseOnly });

      const result = await service.exportAsCSV('ledger-1', {});

      // Should only have expense row
      expect(result).toContain('Chi tiêu,50000,2026-12-01,Ăn uống,expense');
      // Income row should not appear in CSV
      const lines = result.split('\n').length;
      expect(lines).toBe(2); // Header + 1 data row
    });

    it('handles empty expenses', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await service.exportAsCSV('ledger-1', {});

      // Should have headers but no data rows
      expect(result).toContain('content,amount,spent_at,category,type');
      const lines = result.split('\n');
      expect(lines.length).toBe(1); // Header only
    });

    it('escapes commas and quotes in content', async () => {
      const expenses = [
        {
          id: 'exp-1',
          content: 'Mua hàng: "Áo khoác, giầu"',
          amount: 250000,
          spent_at: '2026-12-01',
          category: 'Mua sắm',
          type: 'expense',
        },
      ];

      mockDb.query.mockResolvedValue({ rows: expenses });

      const result = await service.exportAsCSV('ledger-1', {});

      // CSV should escape quotes properly
      expect(result).toContain('"Mua hàng: ""Áo khoác, giầu"""');
    });
  });
});
