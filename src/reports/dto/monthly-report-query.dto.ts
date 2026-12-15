import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  Matches,
  IsString,
  IsUUID,
} from 'class-validator';

export class MonthlyReportQueryDto {
  @IsNotEmpty()
  @IsString()
  month: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class OverviewReportQueryDto extends MonthlyReportQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class RangeReportQueryDto {
  @IsNotEmpty()
  @IsString()
  from: string;

  @IsNotEmpty()
  @IsString()
  to: string;

  @IsNotEmpty()
  @IsString()
  @IsIn(['day', 'week', 'month'])
  groupBy: 'day' | 'week' | 'month';
}
