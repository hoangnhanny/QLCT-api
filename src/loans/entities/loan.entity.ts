import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum LoanStatus {
  PENDING = 'pending',
  PAYMENT_REQUESTED = 'payment_requested',
  PAID = 'paid',
}

export enum LoanType {
  MEMBER = 'member',
  EXTERNAL = 'external',
  INSTITUTION = 'institution',
}

@Entity('loans')
@Index(['borrowerId'])
@Index(['lenderId'])
@Index(['createdById'])
@Index(['dueDate'])
@Index(['reminderDate'])
export class Loan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'borrower_id' })
  borrowerId: string;

  @Column('uuid', { name: 'lender_id', nullable: true })
  lenderId: string | null;

  @Column('text', { name: 'lender_name' })
  lenderName: string;

  @Column('numeric', { precision: 15, scale: 2 })
  amount: number;

  @Column('numeric', { name: 'interest_rate', precision: 10, scale: 2, nullable: true })
  interestRate: number | null;

  @Column('date', { name: 'due_date', nullable: true })
  dueDate: string | null; // YYYY-MM-DD

  @Column('date', { name: 'reminder_date', nullable: true })
  reminderDate: string | null;

  @Column('enum', { enum: LoanStatus, enumName: 'loan_status_enum', default: LoanStatus.PENDING })
  status: LoanStatus;

  @Column('enum', { enum: LoanType, enumName: 'loan_type_enum' })
  type: LoanType;

  @Column('uuid', { name: 'created_by_id' })
  createdById: string;

  @Column('boolean', { name: 'is_aggregated', default: false })
  isAggregated: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
