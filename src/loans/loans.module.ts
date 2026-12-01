import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { Loan } from './entities/loan.entity';
import { LoanPayment } from './entities/loan-payment.entity';
import { LoanEditHistory } from './entities/loan-edit-history.entity';
import { Profile } from '../database/entities/profile.entity';
import { PushModule } from '../push/push.module';
import { SupabaseModule } from '../supabase/supabase.module';
import { LoansService } from './loans.service';
import { LoansController } from './loans.controller';
import { ReminderService } from './reminder.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Loan, LoanPayment, LoanEditHistory, Profile]),
    ScheduleModule.forRoot(),
    PushModule,
    SupabaseModule,
  ],
  providers: [LoansService, ReminderService],
  controllers: [LoansController],
  exports: [LoansService],
})
export class LoansModule {}
