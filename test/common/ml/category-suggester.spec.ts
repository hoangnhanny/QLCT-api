import { CategorySuggester } from '../../../src/common/ml/category-suggester';

describe('CategorySuggester', () => {
  describe('suggestCategory', () => {
    it('suggests category when >70% of similar descriptions match one category', async () => {
      const expenses = [
        {
          description: 'Gà rán Popeyes',
          categoryId: 'cat-eating',
          type: 'expense',
        },
        {
          description: 'Gà rán KFC',
          categoryId: 'cat-eating',
          type: 'expense',
        },
        {
          description: 'Gà rán Zaxby',
          categoryId: 'cat-eating',
          type: 'expense',
        },
        {
          description: 'Điện thoại Samsung',
          categoryId: 'cat-shopping',
          type: 'expense',
        },
      ];

      const mockRepository = {
        find: jest.fn().mockResolvedValue(expenses),
      } as any;

      const result = await CategorySuggester.suggestCategory(
        'Gà rán',
        'ledger-1',
        mockRepository,
      );

      expect(result.suggestedCategory).toBe('cat-eating');
      expect(result.confidence).toBeGreaterThanOrEqual(0.7);
    });

    it('returns empty suggestion when confidence < 70%', async () => {
      const mockRepository = {
        find: jest.fn().mockResolvedValue([
          {
            description: 'Gà rán',
            categoryId: 'cat-eating',
          },
          {
            description: 'Điện thoại',
            categoryId: 'cat-shopping',
          },
        ]),
      } as any;

      const result = await CategorySuggester.suggestCategory(
        'Random text',
        'ledger-1',
        mockRepository,
      );

      expect(result.suggestedCategory).toBeUndefined();
      expect(result.confidence).toBeLessThanOrEqual(0.7);
    });

    it('handles empty expense history gracefully', async () => {
      const mockRepository = {
        find: jest.fn().mockResolvedValue([]),
      } as any;

      const result = await CategorySuggester.suggestCategory(
        'Test',
        'ledger-1',
        mockRepository,
      );

      expect(result.suggestedCategory).toBeUndefined();
      expect(result.confidence).toBe(0);
    });

    it('performs case-insensitive matching', async () => {
      const mockRepository = {
        find: jest.fn().mockResolvedValue([
          {
            description: 'GÀ RÁN',
            categoryId: 'cat-eating',
          },
          {
            description: 'Gà rán',
            categoryId: 'cat-eating',
          },
        ]),
      } as any;

      const result = await CategorySuggester.suggestCategory(
        'gà rán',
        'ledger-1',
        mockRepository,
      );

      expect(result.suggestedCategory).toBe('cat-eating');
    });
  });

  describe('getCommonAmounts', () => {
    it('returns top 3 common amounts for a category', async () => {
      const mockRepository = {
        find: jest.fn().mockResolvedValue([
          { amount: 100000 },
          { amount: 100000 },
          { amount: 100000 },
          { amount: 50000 },
          { amount: 50000 },
          { amount: 75000 },
        ]),
      } as any;

      const result = await CategorySuggester.getCommonAmounts(
        'cat-eating',
        'ledger-1',
        mockRepository,
      );

      expect(result).toHaveLength(3);
      expect(result[0]).toBe(100000); // Most common
    });

    it('returns empty array when no expenses', async () => {
      const mockRepository = {
        find: jest.fn().mockResolvedValue([]),
      } as any;

      const result = await CategorySuggester.getCommonAmounts(
        'cat-eating',
        'ledger-1',
        mockRepository,
      );

      expect(result).toHaveLength(0);
    });
  });
});
