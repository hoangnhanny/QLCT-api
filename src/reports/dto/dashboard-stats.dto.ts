export class DashboardStatsDto {
  totalSpent: number;
  budgetRemaining: number;
  spendingByCategory: Array<{
    name: string;
    amount: number;
    percentage: number;
  }>;
  monthlyComparison: {
    currentMonth: number;
    previousMonth: number;
    percentageChange: number;
  };
  budgetAlert?: string;
}
