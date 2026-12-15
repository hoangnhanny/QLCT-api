import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { formatMonthDate } from '../budgets/budgets.types';
import { monthRange } from '../common/month';
import { SupabaseService } from '../supabase/supabase.service';
import {
  BudgetStatus,
  MonthlyReport,
  MonthlyReportFilter,
  OverviewReport,
  RangeBucketSummary,
} from './reports.types';
import { DashboardStatsDto } from './dto/dashboard-stats.dto';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Intersect a month range with an inclusive YYYY-MM-DD day range (Vietnam time). */
function clipToWeek(
  bounds: { from: Date; to: Date },
  week: { from: string; to: string },
): { from: Date; to: Date } {
  const dayStart = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y, m - 1, d) - VN_OFFSET_MS;
  };
  const weekFrom = dayStart(week.from);
  const weekTo = dayStart(week.to) + DAY_MS;
  return {
    from: new Date(Math.max(bounds.from.getTime(), weekFrom)),
    to: new Date(Math.min(bounds.to.getTime(), weekTo)),
  };
}

@Injectable()
export class ReportsService {
  private readonly legacyDb?: {
    query: (sql: string, params?: any[]) => Promise<any>;
  };
  private readonly dataSource?: DataSource;

  constructor(
    @InjectDataSource()
    dataSourceOrSupabase: DataSource | SupabaseService | any,
  ) {
    if (dataSourceOrSupabase?.db) {
      this.legacyDb = dataSourceOrSupabase.db;
    } else {
      this.dataSource = dataSourceOrSupabase as DataSource;
    }
  }

  private async executeQuery<T = any>(
    sql: string,
    params: any[] = [],
  ): Promise<{ rows: T[] }> {
    if (this.legacyDb) {
      return this.legacyDb.query(sql, params);
    }
    const rows = await this.dataSource!.query(sql, params);
    return { rows };
  }

  async monthly(
    ledgerId: string,
    monthStr: string,
    filter?: MonthlyReportFilter,
  ): Promise<MonthlyReport> {
    const month = formatMonthDate(monthStr);
    const { from, to } = monthRange(month);

    const baseConditions = [
      'e.ledger_id = $1',
      "e.type = 'expense'",
      'e.spent_at >= $2',
      'e.spent_at < $3',
    ];
    const baseParams: any[] = [ledgerId, from, to];

    // Filter conditions for total, byCategory, byMember, byDay
    const filterConditions = [...baseConditions];
    const filterParams = [...baseParams];

    if (filter?.categoryId) {
      filterParams.push(filter.categoryId);
      filterConditions.push(`e.category_id = $${filterParams.length}`);
    }

    if (filter?.userId) {
      filterParams.push(filter.userId);
      filterConditions.push(`e.created_by = $${filterParams.length}`);
    }

    // 1. Total spent
    const totalRes = await this.executeQuery<{ total: string | number }>(
      `SELECT coalesce(sum(e.amount), 0) as total
       FROM public.expenses e
       WHERE ${filterConditions.join(' AND ')}`,
      filterParams,
    );
    const total = Number(totalRes.rows[0]?.total ?? 0);

    const incomeRes = await this.executeQuery<{ income: string | number }>(
      `SELECT coalesce(sum(e.amount), 0) as income FROM public.expenses e
       WHERE ${filterConditions.map((condition) => (condition === "e.type = 'expense'" ? "e.type = 'income'" : condition)).join(' AND ')}`,
      filterParams,
    );
    const income = Number(incomeRes.rows[0]?.income ?? 0);

    // 2. byCategory
    const catConditions = [...baseConditions];
    const catParams = [...baseParams];
    if (filter?.userId) {
      catParams.push(filter.userId);
      catConditions.push(`e.created_by = $${catParams.length}`);
    }
    if (filter?.categoryId) {
      catParams.push(filter.categoryId);
      catConditions.push(`e.category_id = $${catParams.length}`);
    }

    const byCatRes = await this.executeQuery<{
      category_id: string | null;
      category_name: string | null;
      total: string | number;
    }>(
      `SELECT
        e.category_id,
        c.name as category_name,
        coalesce(sum(e.amount), 0) as total
       FROM public.expenses e
       LEFT JOIN public.categories c ON e.category_id = c.id
       WHERE ${catConditions.join(' AND ')}
       GROUP BY e.category_id, c.name
       ORDER BY total DESC`,
      catParams,
    );

    const byCategory = byCatRes.rows.map((r) => ({
      categoryId: r.category_id,
      categoryName: r.category_name,
      total: Number(r.total),
    }));

    // 3. byMember (counts removed members under their profile display_name)
    const memConditions = [...baseConditions];
    const memParams = [...baseParams];
    if (filter?.categoryId) {
      memParams.push(filter.categoryId);
      memConditions.push(`e.category_id = $${memParams.length}`);
    }
    if (filter?.userId) {
      memParams.push(filter.userId);
      memConditions.push(`e.created_by = $${memParams.length}`);
    }

    const byMemRes = await this.executeQuery<{
      user_id: string;
      display_name: string | null;
      avatar_url: string | null;
      total: string | number;
    }>(
      `SELECT
        e.created_by as user_id,
        coalesce(p.display_name, 'Unknown') as display_name,
        p.avatar_url as avatar_url,
        coalesce(sum(e.amount), 0) as total
       FROM public.expenses e
       LEFT JOIN public.profiles p ON e.created_by = p.user_id
       WHERE ${memConditions.join(' AND ')}
       GROUP BY e.created_by, p.display_name, p.avatar_url
       ORDER BY total DESC`,
      memParams,
    );

    const byMember = byMemRes.rows.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name ?? 'Unknown',
      avatarUrl: r.avatar_url ?? null,
      total: Number(r.total),
    }));

    // 4. byDay (Asia/Ho_Chi_Minh)
    const byDayRes = await this.executeQuery<{
      date: string;
      total: string | number;
    }>(
      `SELECT
        to_char(e.spent_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as date,
        coalesce(sum(e.amount), 0) as total
       FROM public.expenses e
       WHERE ${filterConditions.join(' AND ')}
       GROUP BY to_char(e.spent_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')
       ORDER BY date ASC`,
      filterParams,
    );

    const byDay = byDayRes.rows.map((r) => ({
      date: r.date,
      total: Number(r.total),
    }));

    // 4b. byPaymentMethod
    const byPaymentRes = await this.executeQuery<{
      payment_method: string | null;
      total: string | number;
    }>(
      `SELECT
        coalesce(e.payment_method, 'cash') as payment_method,
        coalesce(sum(e.amount), 0) as total
       FROM public.expenses e
       WHERE ${filterConditions.join(' AND ')}
       GROUP BY coalesce(e.payment_method, 'cash')
       ORDER BY total DESC`,
      filterParams,
    );

    const byPaymentMethod = byPaymentRes.rows.map((r) => ({
      paymentMethod: (r.payment_method === 'transfer' ? 'transfer' : 'cash') as
        'cash' | 'transfer',
      total: Number(r.total),
    }));

    // 5. budgets status
    const budgetsRes = await this.executeQuery<{
      id: string;
      member_user_id: string | null;
      category_id: string | null;
      amount: string | number | bigint;
    }>(
      `SELECT id, member_user_id, category_id, amount
       FROM public.budgets
       WHERE ledger_id = $1 AND month = $2`,
      [ledgerId, month],
    );

    const budgets: BudgetStatus[] = [];
    for (const b of budgetsRes.rows) {
      const bParams: any[] = [ledgerId, from, to];
      let bSql = `SELECT coalesce(sum(amount), 0) as spent
                  FROM public.expenses
                  WHERE ledger_id = $1 AND spent_at >= $2 AND spent_at < $3 AND type = 'expense'`;

      if (b.member_user_id) {
        bParams.push(b.member_user_id);
        bSql += ` AND created_by = $${bParams.length}`;
      }

      if (b.category_id) {
        bParams.push(b.category_id);
        bSql += ` AND (category_id = $${bParams.length} OR category_id IN (SELECT id FROM public.categories WHERE parent_id = $${bParams.length}))`;
      }

      const spentRes = await this.executeQuery<{ spent: string | number }>(
        bSql,
        bParams,
      );
      const spent = Number(spentRes.rows[0]?.spent ?? 0);
      const limit = Number(b.amount);
      const percent = limit > 0 ? Math.round((spent / limit) * 100) : 0;

      budgets.push({
        budgetId: b.id,
        scope: b.member_user_id ? 'member' : 'ledger',
        memberUserId: b.member_user_id ?? undefined,
        categoryId: b.category_id ?? undefined,
        limit,
        spent,
        percent,
      });
    }

    return {
      total,
      income,
      byCategory,
      byMember,
      byDay,
      byPaymentMethod,
      budgets,
    };
  }

  async range(
    ledgerId: string,
    fromStr: string,
    toStr: string,
    groupBy: 'day' | 'week' | 'month',
  ): Promise<RangeBucketSummary[]> {
    const from = new Date(fromStr);
    const to = new Date(toStr);

    const validUnits = ['day', 'week', 'month'];
    const unit = validUnits.includes(groupBy) ? groupBy : 'day';

    const res = await this.executeQuery<{
      bucket: string;
      total: string | number;
    }>(
      `SELECT
        to_char(date_trunc('${unit}', e.spent_at AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') as bucket,
        coalesce(sum(e.amount), 0) as total
       FROM public.expenses e
      WHERE e.ledger_id = $1 AND e.spent_at >= $2 AND e.spent_at <= $3 AND e.type = 'expense'
       GROUP BY date_trunc('${unit}', e.spent_at AT TIME ZONE 'Asia/Ho_Chi_Minh')
       ORDER BY bucket ASC`,
      [ledgerId, from, to],
    );

    return res.rows.map((r) => ({
      bucket: r.bucket,
      total: Number(r.total),
    }));
  }

  /**
   * Returns all active ledgers for the user in `monthStr`, aggregated daily
   * cashflow across those ledgers, and total savings balance in one round-trip.
   */
  async overview(
    userId: string,
    monthStr: string,
    week?: { from: string; to: string },
  ): Promise<OverviewReport> {
    const month = formatMonthDate(monthStr);
    const monthBounds = monthRange(month);
    // Optional week (inclusive YYYY-MM-DD days, Vietnam time), clipped to the month.
    const { from, to } = week ? clipToWeek(monthBounds, week) : monthBounds;

    const [ledgersRes, savingsRes, dailyRes] = await Promise.all([
      this.executeQuery<{
        id: string;
        name: string;
        kind: 'family' | 'business';
        admin_id: string;
        month: string;
        created_at: string | Date;
      }>(
        `SELECT l.id, l.name, l.kind, l.admin_id, l.month::text AS month, l.created_at
         FROM public.ledgers l
         JOIN public.members m ON m.ledger_id = l.id
         WHERE m.user_id = $1 AND m.status = 'active' AND l.month = $2
         ORDER BY l.created_at`,
        [userId, month],
      ),
      this.executeQuery<{ total_balance: string | number }>(
        `SELECT coalesce(sum(balance), 0) AS total_balance
         FROM public.savings_goals
         WHERE user_id = $1`,
        [userId],
      ),
      this.executeQuery<{
        ledger_id: string;
        date: string;
        income: string | number;
        expense: string | number;
      }>(
        `SELECT
          e.ledger_id,
          to_char(e.spent_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS date,
          coalesce(sum(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END), 0) AS income,
          coalesce(sum(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END), 0) AS expense
         FROM public.expenses e
         JOIN public.ledgers l ON l.id = e.ledger_id
         JOIN public.members m ON m.ledger_id = l.id
         WHERE m.user_id = $1
           AND m.status = 'active'
           AND l.month = $2
           AND e.spent_at >= $3
           AND e.spent_at < $4
         GROUP BY e.ledger_id, to_char(e.spent_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')
         ORDER BY date ASC`,
        [userId, month, from, to],
      ),
    ]);

    const ledgerTotals = new Map<string, { income: number; expense: number }>();
    const dailyMap = new Map<string, { income: number; expense: number }>();

    for (const row of dailyRes.rows) {
      const inc = Number(row.income ?? 0);
      const exp = Number(row.expense ?? 0);

      const prevLedger = ledgerTotals.get(row.ledger_id) ?? {
        income: 0,
        expense: 0,
      };
      ledgerTotals.set(row.ledger_id, {
        income: prevLedger.income + inc,
        expense: prevLedger.expense + exp,
      });

      const prevDay = dailyMap.get(row.date) ?? { income: 0, expense: 0 };
      dailyMap.set(row.date, {
        income: prevDay.income + inc,
        expense: prevDay.expense + exp,
      });
    }

    const ledgers = ledgersRes.rows.map((l) => {
      const totals = ledgerTotals.get(l.id) ?? { income: 0, expense: 0 };
      return {
        id: l.id,
        name: l.name,
        kind: l.kind,
        adminId: l.admin_id,
        month: l.month,
        createdAt: l.created_at,
        total: totals.expense,
        income: totals.income,
      };
    });

    const dailyCashflow = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, vals]) => ({
        date,
        label:
          date.length >= 10
            ? `${date.slice(8, 10)}/${date.slice(5, 7)}`
            : date,
        income: vals.income,
        expense: vals.expense,
        net: vals.income - vals.expense,
      }));

    const savings = Number(savingsRes.rows[0]?.total_balance ?? 0);

    return { ledgers, dailyCashflow, savings };
  }

  async getDashboardStats(
    ledgerId: string,
    memberId: string,
  ): Promise<DashboardStatsDto> {
    const month = formatMonthDate(new Date().toISOString().slice(0, 10));
    const { from, to } = monthRange(month);

    // Get current month expenses by category
    const currentExpenses = await this.executeQuery<{
      category_name: string | null;
      amount: string | number;
    }>(
      `SELECT
        c.name as category_name,
        coalesce(sum(e.amount), 0) as amount
       FROM public.expenses e
       LEFT JOIN public.categories c ON e.category_id = c.id
       WHERE e.ledger_id = $1 AND e.type = 'expense'
       AND e.spent_at >= $2 AND e.spent_at < $3
       GROUP BY c.name`,
      [ledgerId, from, to],
    );

    // Get total budget for this month
    const budgetRes = await this.executeQuery<{ budget: string | number }>(
      `SELECT coalesce(sum(amount), 0) as budget
       FROM public.budgets
       WHERE ledger_id = $1 AND month = $2 AND member_user_id IS NULL`,
      [ledgerId, month],
    );
    const budget = Number(budgetRes.rows[0]?.budget ?? 0);

    // Get previous month expenses for comparison
    const prevMonth = new Date(month);
    prevMonth.setMonth(prevMonth.getMonth() - 1);
    const prevMonthStr = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-01`;
    const { from: prevFrom, to: prevTo } = monthRange(prevMonthStr);

    const prevExpenses = await this.executeQuery<{ total: string | number }>(
      `SELECT coalesce(sum(amount), 0) as total
       FROM public.expenses
       WHERE ledger_id = $1 AND type = 'expense'
       AND spent_at >= $2 AND spent_at < $3`,
      [ledgerId, prevFrom, prevTo],
    );
    const prevMonthTotal = Number(prevExpenses.rows[0]?.total ?? 0);

    // Calculate stats
    const totalSpent = currentExpenses.rows.reduce(
      (sum, row) => sum + Number(row.amount || 0),
      0,
    );

    const spendingByCategory = currentExpenses.rows
      .filter((row) => row.category_name) // Skip null categories
      .map((row) => ({
        name: row.category_name!,
        amount: Number(row.amount || 0),
        percentage:
          totalSpent > 0
            ? Math.round((Number(row.amount || 0) / totalSpent) * 100)
            : 0,
      }));

    const budgetRemaining = Math.max(0, budget - totalSpent);

    const percentageChange =
      prevMonthTotal > 0
        ? Math.round(((totalSpent - prevMonthTotal) / prevMonthTotal) * 100)
        : 0;

    const budgetAlert =
      budget > 0 && totalSpent / budget >= 0.8
        ? `Bạn đã sử dụng ${Math.round((totalSpent / budget) * 100)}% ngân sách tháng này`
        : undefined;

    return {
      totalSpent,
      budgetRemaining,
      spendingByCategory,
      monthlyComparison: {
        currentMonth: totalSpent,
        previousMonth: prevMonthTotal,
        percentageChange,
      },
      budgetAlert,
    };
  }
}
