/**
 * ML-based category suggestion using simple pattern matching.
 * Suggests category when >70% of similar descriptions share the same category.
 */
export class CategorySuggester {
  /**
   * Suggest category based on description similarity
   * @param description - Expense description
   * @param ledgerId - Current ledger (for scoping)
   * @param repository - Expenses repository
   * @returns { suggestedCategory, confidence }
   */
  static async suggestCategory(
    description: string,
    ledgerId: string,
    repository: any,
  ): Promise<{ suggestedCategory?: string; confidence: number }> {
    // Query past 100 expenses in this ledger
    const pastExpenses = await repository.find({
      where: { ledgerId, type: 'expense' },
      order: { createdAt: 'DESC' },
      take: 100,
    });

    if (!pastExpenses || pastExpenses.length === 0) {
      return { confidence: 0 };
    }

    const lowerDesc = description.toLowerCase().trim();

    // Find similar descriptions (simple substring match)
    const matches = pastExpenses.filter((e: any) => {
      const eDesc = (e.description || '').toLowerCase();
      return (
        eDesc.includes(lowerDesc) ||
        lowerDesc.includes(eDesc) ||
        this.calculateSimilarity(lowerDesc, eDesc) > 0.6
      );
    });

    if (matches.length === 0) {
      return { confidence: 0 };
    }

    // Count categories in matches
    const categoryCounts = new Map<string, number>();
    matches.forEach((match: any) => {
      const catId = match.categoryId || 'uncategorized';
      categoryCounts.set(catId, (categoryCounts.get(catId) || 0) + 1);
    });

    // Find most common category
    let topCategory = '';
    let topCount = 0;
    categoryCounts.forEach((count, catId) => {
      if (count > topCount) {
        topCount = count;
        topCategory = catId;
      }
    });

    const confidence = topCount / matches.length;

    // Only suggest if confidence > 0.7 (70%)
    if (confidence > 0.7) {
      return {
        suggestedCategory: topCategory,
        confidence: Math.round(confidence * 100) / 100,
      };
    }

    return { confidence: Math.round(confidence * 100) / 100 };
  }

  /**
   * Get common amounts for a category (top 3)
   */
  static async getCommonAmounts(
    categoryId: string,
    ledgerId: string,
    repository: any,
  ): Promise<number[]> {
    // Query past 50 expenses in this category
    const expenses = await repository.find({
      where: { ledgerId, categoryId, type: 'expense' },
      order: { createdAt: 'DESC' },
      take: 50,
    });

    if (!expenses || expenses.length === 0) {
      return [];
    }

    // Count amount frequency
    const amountCounts = new Map<number, number>();
    expenses.forEach((e: any) => {
      const amount = Number(e.amount || 0);
      amountCounts.set(amount, (amountCounts.get(amount) || 0) + 1);
    });

    // Sort by frequency and return top 3
    const sorted = Array.from(amountCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([amount]) => amount);

    return sorted;
  }

  /**
   * Simple Levenshtein-like similarity check (0-1)
   * Lower threshold to catch misspellings and partial matches
   */
  private static calculateSimilarity(a: string, b: string): number {
    if (a === b) return 1;
    if (a.length === 0 || b.length === 0) return 0;

    const longer = a.length > b.length ? a : b;
    const shorter = a.length > b.length ? b : a;

    const editDistance = this.getEditDistance(longer, shorter);
    return (longer.length - editDistance) / longer.length;
  }

  private static getEditDistance(a: string, b: string): number {
    const costs = [];
    for (let i = 0; i <= a.length; i++) {
      let lastValue = i;
      for (let j = 0; j <= b.length; j++) {
        if (i === 0) {
          costs[j] = j;
        } else if (j > 0) {
          let newValue = costs[j - 1];
          if (a.charAt(i - 1) !== b.charAt(j - 1)) {
            newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
          }
          costs[j - 1] = lastValue;
          lastValue = newValue;
        }
      }
      if (i > 0) costs[b.length] = lastValue;
    }
    return costs[b.length];
  }
}
