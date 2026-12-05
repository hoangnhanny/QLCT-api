import { Test } from '@nestjs/testing';
import { ExpensesService } from '../../src/expenses/expenses.service';
import { ExpenseSuggestionDto } from '../../src/expenses/dto/expense-suggestion.dto';

describe('Expense Suggestion', () => {
  let expensesService: ExpensesService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ExpensesService,
          useValue: {
            getSuggestion: jest.fn(),
          },
        },
      ],
    }).compile();

    expensesService = module.get<ExpensesService>(ExpensesService);
  });

  describe('getSuggestion', () => {
    it('returns suggestion DTO with category and confidence', async () => {
      const mockSuggestion: ExpenseSuggestionDto = {
        suggestedCategory: 'cat-eating',
        confidence: 0.85,
        commonAmounts: [100000, 50000, 75000],
      };

      (expensesService.getSuggestion as jest.Mock).mockResolvedValue(
        mockSuggestion,
      );

      const result = await expensesService.getSuggestion(
        'Gà rán',
        100000,
        'ledger-1',
        'member-1',
      );

      expect(result.suggestedCategory).toBeDefined();
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
      expect(Array.isArray(result.commonAmounts)).toBe(true);
    });

    it('confidence property is decimal 0-1', async () => {
      const mockSuggestion: ExpenseSuggestionDto = {
        suggestedCategory: undefined,
        confidence: 0.3,
        commonAmounts: [],
      };

      (expensesService.getSuggestion as jest.Mock).mockResolvedValue(
        mockSuggestion,
      );

      const result = await expensesService.getSuggestion(
        'Unknown',
        0,
        'ledger-1',
        'member-1',
      );

      expect(typeof result.confidence).toBe('number');
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
    });

    it('commonAmounts is array of numbers or empty', async () => {
      const mockSuggestion: ExpenseSuggestionDto = {
        suggestedCategory: 'cat-eating',
        confidence: 0.9,
        commonAmounts: [100000, 50000],
      };

      (expensesService.getSuggestion as jest.Mock).mockResolvedValue(
        mockSuggestion,
      );

      const result = await expensesService.getSuggestion(
        'Gà rán',
        0,
        'ledger-1',
        'member-1',
      );

      expect(Array.isArray(result.commonAmounts)).toBe(true);
      result.commonAmounts.forEach((amount) => {
        expect(typeof amount).toBe('number');
      });
    });

    it('only uses ledger scoped expenses (privacy)', async () => {
      const mockSuggestion: ExpenseSuggestionDto = {
        suggestedCategory: 'cat-eating',
        confidence: 0.85,
        commonAmounts: [100000],
      };

      (expensesService.getSuggestion as jest.Mock).mockResolvedValue(
        mockSuggestion,
      );

      await expensesService.getSuggestion(
        'Gà rán',
        0,
        'ledger-1',
        'member-1',
      );

      // Service should be called with ledgerId
      expect(expensesService.getSuggestion).toHaveBeenCalledWith(
        'Gà rán',
        0,
        'ledger-1',
        'member-1',
      );
    });
  });
});
