import { Controller, Get, Param, Query, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { AuthenticatedUser } from '../auth/authenticated-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { MembershipGuard } from '../ledgers/membership.guard';
import {
  MonthlyReportQueryDto,
  OverviewReportQueryDto,
  RangeReportQueryDto,
} from './dto/monthly-report-query.dto';
import { ReportsService } from './reports.service';
import { DashboardStatsDto } from './dto/dashboard-stats.dto';

@Controller('reports')
@UseGuards(AuthGuard)
export class OverviewReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('overview')
  getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: OverviewReportQueryDto,
  ) {
    const week =
      query.from && query.to ? { from: query.from, to: query.to } : undefined;
    return this.reportsService.overview(user.id, query.month, week);
  }
}

@Controller('ledgers/:ledgerId/reports')
@UseGuards(AuthGuard, MembershipGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('monthly')
  getMonthly(
    @Param('ledgerId') ledgerId: string,
    @Query() query: MonthlyReportQueryDto,
  ) {
    return this.reportsService.monthly(ledgerId, query.month, {
      categoryId: query.categoryId,
      userId: query.userId,
    });
  }

  @Get('range')
  getRange(
    @Param('ledgerId') ledgerId: string,
    @Query() query: RangeReportQueryDto,
  ) {
    return this.reportsService.range(
      ledgerId,
      query.from,
      query.to,
      query.groupBy,
    );
  }

  @Get('dashboard')
  getDashboard(
    @Param('ledgerId') ledgerId: string,
    @Request() req: any,
  ): Promise<DashboardStatsDto> {
    return this.reportsService.getDashboardStats(ledgerId, req.user.id);
  }
}
