import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum PaymentStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
}

@Entity('loan_payments')
@Index(['loanId'])
@Index(['payerId'])
export class LoanPayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'loan_id' })
  loanId: string;

  @Column('uuid', { name: 'payer_id' })
  payerId: string;

  @Column('numeric', { precision: 15, scale: 2 })
  amount: number;

  @Column('date')
  date: string;

  @Column('uuid', { name: 'attachment_id', nullable: true })
  attachmentId: string | null;

  @Column('enum', { enum: PaymentStatus, enumName: 'payment_status_enum', default: PaymentStatus.PENDING })
  status: PaymentStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
