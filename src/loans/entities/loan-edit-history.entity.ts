import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('loan_edit_history')
@Index(['loanId'])
@Index(['editedById'])
export class LoanEditHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'loan_id' })
  loanId: string;

  @Column('uuid', { name: 'edited_by_id' })
  editedById: string;

  @Column('text', { name: 'field_changed' })
  fieldChanged: string;

  @Column('text', { name: 'old_value', nullable: true })
  oldValue: string | null;

  @Column('text', { name: 'new_value', nullable: true })
  newValue: string | null;

  @Column('text', { nullable: true })
  reason: string | null;

  @Column('boolean', { default: false })
  acknowledged: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
