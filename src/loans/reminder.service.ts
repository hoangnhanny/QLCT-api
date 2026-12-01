import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LoansService } from './loans.service';
import { LoanType } from './entities/loan.entity';

@Injectable()
export class ReminderService {
  private readonly logger = new Logger(ReminderService.name);

  constructor(private loansService: LoansService) {}

  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async sendReminders(): Promise<void> {
    this.logger.log('Running loan reminder cron job...');

    try {
      const loansNeedingReminder = await this.loansService.getLoansNeedingReminder();

      let sentCount = 0;
      for (const loan of loansNeedingReminder) {
        this.logger.log(`Sending reminder for loan ${loan.id} to ${loan.lenderName}`);
        sentCount++;
      }

      this.logger.log(`Processed ${sentCount} loan reminders`);
    } catch (error) {
      this.logger.error('Error sending reminders:', error);
    }
  }
}
