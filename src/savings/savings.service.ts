import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateSavingsEntryDto, CreateSavingsGoalDto, UpdateSavingsGoalDto, UpdateSavingsEntryDto } from './savings.dto';
import { SavingsGoal as SavingsGoalEntity } from '../database/entities/savings-goal.entity';
import { SavingsEntry as SavingsEntryEntity } from '../database/entities/savings-entry.entity';

interface GoalRow {
  id: string;
  name: string;
  target: string | number;
  balance: string | number;
  due_date?: string | Date | null;
  dueDate?: string | Date | null;
}

function mapGoal(row: GoalRow | SavingsGoalEntity) {
  const dueDate =
    'dueDate' in row && row.dueDate ? row.dueDate : (row as any).due_date;
  return {
    id: row.id,
    name: row.name,
    target: Number(row.target),
    balance: Number(row.balance),
    dueDate:
      dueDate instanceof Date
        ? dueDate.toISOString().slice(0, 10)
        : (dueDate ?? null),
  };
}

function isSavingsUserFkViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as {
    code?: string;
    constraint?: string;
    message?: string;
    driverError?: { code?: string; constraint?: string; message?: string };
  };
  const code = err.code ?? err.driverError?.code;
  const constraint = err.constraint ?? err.driverError?.constraint;
  const message = err.message ?? err.driverError?.message ?? '';
  return (
    code === '23503' &&
    (constraint === 'savings_goals_user_id_fkey' ||
      message.includes('savings_goals_user_id_fkey'))
  );
}

@Injectable()
export class SavingsService {
  private readonly legacyDb?: {
    query: (sql: string, params?: any[]) => Promise<any>;
    connect?: () => Promise<any>;
  };
  private readonly goalRepo?: Repository<SavingsGoalEntity>;
  private readonly entryRepo?: Repository<SavingsEntryEntity>;
  private readonly dataSource?: DataSource;

  constructor(
    @InjectRepository(SavingsGoalEntity)
    goalRepoOrSupabase: Repository<SavingsGoalEntity> | SupabaseService | any,
    @InjectRepository(SavingsEntryEntity)
    @Optional()
    entryRepo?: Repository<SavingsEntryEntity>,
    @InjectDataSource()
    @Optional()
    dataSource?: DataSource,
  ) {
    if (goalRepoOrSupabase?.db) {
      this.legacyDb = goalRepoOrSupabase.db;
    } else {
      this.goalRepo = goalRepoOrSupabase as Repository<SavingsGoalEntity>;
      this.entryRepo = entryRepo;
      this.dataSource = dataSource;
    }
  }

  async list(userId: string) {
    if (this.legacyDb) {
      const result = await this.legacyDb.query(
        'SELECT id, name, target, balance, due_date FROM public.savings_goals WHERE user_id = $1 ORDER BY created_at DESC',
        [userId],
      );
      return result.rows.map(mapGoal);
    }

    const goals = await this.goalRepo!.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
    return goals.map(mapGoal);
  }

  async create(userId: string, dto: CreateSavingsGoalDto) {
    if (!dto.name.trim())
      throw new BadRequestException('Goal name is required');

    try {
      return await this.insertGoal(userId, dto);
    } catch (error) {
      // Self-heal if an existing database still has the pre-0004 auth.users FK
      if (isSavingsUserFkViolation(error) && (await this.dropLegacyUserFk())) {
        return this.insertGoal(userId, dto);
      }
      throw error;
    }
  }

  private async insertGoal(userId: string, dto: CreateSavingsGoalDto) {
    if (this.legacyDb) {
      const result = await this.legacyDb.query(
        'INSERT INTO public.savings_goals (user_id, name, target, due_date) VALUES ($1, $2, $3, $4) RETURNING *',
        [userId, dto.name.trim(), dto.target, dto.dueDate ?? null],
      );
      return mapGoal(result.rows[0]);
    }

    const goal = this.goalRepo!.create({
      userId,
      name: dto.name.trim(),
      target: dto.target,
      dueDate: dto.dueDate ?? null,
    });
    const saved = await this.goalRepo!.save(goal);
    return mapGoal(saved);
  }

  private async dropLegacyUserFk(): Promise<boolean> {
    const sql =
      'ALTER TABLE public.savings_goals DROP CONSTRAINT IF EXISTS savings_goals_user_id_fkey';
    try {
      if (this.legacyDb) {
        await this.legacyDb.query(sql);
        return true;
      }
      if (this.dataSource) {
        await this.dataSource.query(sql);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  async entries(userId: string, goalId: string) {
    if (this.legacyDb) {
      const result = await this.legacyDb.query(
        `SELECT e.id, e.type, e.amount, e.note, e.created_at
         FROM public.savings_entries e JOIN public.savings_goals g ON g.id = e.goal_id
         WHERE g.id = $1 AND g.user_id = $2 ORDER BY e.created_at DESC LIMIT 100`,
        [goalId, userId],
      );
      return result.rows.map((row: any) => ({
        id: row.id,
        type: row.type,
        amount: Number(row.amount),
        note: row.note,
        createdAt: row.created_at,
      }));
    }

    const entries = await this.entryRepo!.createQueryBuilder('e')
      .innerJoin(SavingsGoalEntity, 'g', 'g.id = e.goal_id')
      .where('g.id = :goalId AND g.user_id = :userId', { goalId, userId })
      .orderBy('e.created_at', 'DESC')
      .limit(100)
      .getMany();

    return entries.map((e) => ({
      id: e.id,
      type: e.type,
      amount: Number(e.amount),
      note: e.note,
      createdAt: e.createdAt,
    }));
  }

  async addEntry(userId: string, goalId: string, dto: CreateSavingsEntryDto) {
    if (
      !Number.isSafeInteger(dto.amount) ||
      dto.amount <= 0 ||
      !['deposit', 'withdrawal'].includes(dto.type)
    ) {
      throw new BadRequestException('Invalid savings entry');
    }

    if (this.legacyDb) {
      const client = await this.legacyDb.connect!();
      try {
        await client.query('BEGIN');
        const goal = await client.query(
          'SELECT balance FROM public.savings_goals WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [goalId, userId],
        );
        if (!goal.rows[0])
          throw new NotFoundException('Savings goal not found');
        const delta = dto.type === 'deposit' ? dto.amount : -dto.amount;
        if (Number(goal.rows[0].balance) + delta < 0)
          throw new BadRequestException('Số tiền rút vượt quá số dư tiết kiệm');
        await client.query(
          'INSERT INTO public.savings_entries (goal_id, type, amount, note) VALUES ($1, $2, $3, $4)',
          [goalId, dto.type, dto.amount, dto.note ?? null],
        );
        await client.query(
          'UPDATE public.savings_goals SET balance = balance + $1 WHERE id = $2 AND user_id = $3',
          [delta, goalId, userId],
        );
        await client.query('COMMIT');
        return { ok: true };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }

    return this.dataSource!.transaction(async (manager) => {
      const goal = await manager.findOne(SavingsGoalEntity, {
        where: { id: goalId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!goal) throw new NotFoundException('Savings goal not found');

      const delta = dto.type === 'deposit' ? dto.amount : -dto.amount;
      if (Number(goal.balance) + delta < 0) {
        throw new BadRequestException('Số tiền rút vượt quá số dư tiết kiệm');
      }

      const entry = manager.create(SavingsEntryEntity, {
        goalId,
        type: dto.type,
        amount: dto.amount,
        note: dto.note ?? null,
      });
      await manager.save(SavingsEntryEntity, entry);

      goal.balance = Number(goal.balance) + delta;
      await manager.save(SavingsGoalEntity, goal);

      return { ok: true };
    });
  }

  async updateGoal(userId: string, goalId: string, dto: UpdateSavingsGoalDto) {
    if (!dto.name && !dto.target && dto.dueDate === undefined) {
      throw new BadRequestException('At least one field must be provided');
    }

    const updateData: any = {};
    if (dto.name !== undefined) {
      const trimmed = dto.name.trim();
      if (!trimmed) throw new BadRequestException('Goal name is required');
      updateData.name = trimmed;
    }
    if (dto.target !== undefined) updateData.target = dto.target;
    if (dto.dueDate !== undefined) updateData.due_date = dto.dueDate;

    if (this.legacyDb) {
      const result = await this.legacyDb.query(
        'UPDATE public.savings_goals SET ' +
          Object.keys(updateData)
            .map((k, i) => `${k} = $${i + 1}`)
            .join(', ') +
          ' WHERE id = $' +
          (Object.keys(updateData).length + 1) +
          ' AND user_id = $' +
          (Object.keys(updateData).length + 2) +
          ' RETURNING *',
        [...Object.values(updateData), goalId, userId],
      );
      if (!result.rows[0]) throw new NotFoundException('Savings goal not found');
      return mapGoal(result.rows[0]);
    }

    const goal = await this.goalRepo!.findOne({
      where: { id: goalId, userId },
    });
    if (!goal) throw new NotFoundException('Savings goal not found');

    if (updateData.name !== undefined) goal.name = updateData.name;
    if (updateData.target !== undefined) goal.target = updateData.target;
    if (updateData.due_date !== undefined) goal.dueDate = updateData.due_date;

    const saved = await this.goalRepo!.save(goal);
    return mapGoal(saved);
  }

  async deleteGoal(userId: string, goalId: string) {
    if (this.legacyDb) {
      const result = await this.legacyDb.query(
        'DELETE FROM public.savings_goals WHERE id = $1 AND user_id = $2 RETURNING id',
        [goalId, userId],
      );
      if (!result.rows[0]) throw new NotFoundException('Savings goal not found');
      return { ok: true };
    }

    const goal = await this.goalRepo!.findOne({
      where: { id: goalId, userId },
    });
    if (!goal) throw new NotFoundException('Savings goal not found');

    await this.goalRepo!.remove(goal);
    return { ok: true };
  }

  async updateEntry(userId: string, goalId: string, entryId: string, dto: UpdateSavingsEntryDto) {
    if (dto.amount === undefined && dto.note === undefined) {
      throw new BadRequestException('At least one field must be provided');
    }

    if (this.legacyDb) {
      const client = await this.legacyDb.connect!();
      try {
        await client.query('BEGIN');
        const entryResult = await client.query(
          'SELECT e.type, e.amount FROM public.savings_entries e JOIN public.savings_goals g ON g.id = e.goal_id WHERE e.id = $1 AND g.id = $2 AND g.user_id = $3',
          [entryId, goalId, userId],
        );
        if (!entryResult.rows[0]) {
          await client.query('ROLLBACK');
          throw new NotFoundException('Savings entry not found');
        }

        const oldEntry = entryResult.rows[0];
        const oldDelta = oldEntry.type === 'deposit' ? Number(oldEntry.amount) : -Number(oldEntry.amount);
        const newAmount = dto.amount ?? Number(oldEntry.amount);
        const newDelta = oldEntry.type === 'deposit' ? newAmount : -newAmount;
        const balanceDelta = newDelta - oldDelta;

        const goalResult = await client.query(
          'SELECT balance FROM public.savings_goals WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [goalId, userId],
        );
        if (!goalResult.rows[0]) {
          await client.query('ROLLBACK');
          throw new NotFoundException('Savings goal not found');
        }

        const newBalance = Number(goalResult.rows[0].balance) + balanceDelta;
        if (newBalance < 0) {
          await client.query('ROLLBACK');
          throw new BadRequestException('Số tiền rút vượt quá số dư tiết kiệm');
        }

        const updateClauses = [];
        const updateValues = [];
        let paramIndex = 1;
        if (dto.amount !== undefined) {
          updateClauses.push(`amount = $${paramIndex}`);
          updateValues.push(dto.amount);
          paramIndex++;
        }
        if (dto.note !== undefined) {
          updateClauses.push(`note = $${paramIndex}`);
          updateValues.push(dto.note);
          paramIndex++;
        }

        await client.query(
          'UPDATE public.savings_entries SET ' + updateClauses.join(', ') + ' WHERE id = $' + paramIndex + ' AND goal_id = $' + (paramIndex + 1),
          [...updateValues, entryId, goalId],
        );

        await client.query(
          'UPDATE public.savings_goals SET balance = balance + $1 WHERE id = $2 AND user_id = $3',
          [balanceDelta, goalId, userId],
        );

        await client.query('COMMIT');
        return { ok: true };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }

    return this.dataSource!.transaction(async (manager) => {
      const entry = await manager.findOne(SavingsEntryEntity, {
        where: { id: entryId, goalId },
        relations: { goal: true },
      });
      if (!entry || entry.goal.userId !== userId) {
        throw new NotFoundException('Savings entry not found');
      }

      const oldDelta = entry.type === 'deposit' ? Number(entry.amount) : -Number(entry.amount);
      const newAmount = dto.amount ?? Number(entry.amount);
      const newDelta = entry.type === 'deposit' ? newAmount : -newAmount;
      const balanceDelta = newDelta - oldDelta;

      const goal = await manager.findOne(SavingsGoalEntity, {
        where: { id: goalId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!goal) throw new NotFoundException('Savings goal not found');

      const newBalance = Number(goal.balance) + balanceDelta;
      if (newBalance < 0) {
        throw new BadRequestException('Số tiền rút vượt quá số dư tiết kiệm');
      }

      if (dto.amount !== undefined) entry.amount = dto.amount;
      if (dto.note !== undefined) entry.note = dto.note;

      await manager.save(SavingsEntryEntity, entry);

      goal.balance = newBalance;
      await manager.save(SavingsGoalEntity, goal);

      return { ok: true };
    });
  }

  async deleteEntry(userId: string, goalId: string, entryId: string) {
    if (this.legacyDb) {
      const client = await this.legacyDb.connect!();
      try {
        await client.query('BEGIN');
        const entryResult = await client.query(
          'SELECT e.type, e.amount FROM public.savings_entries e JOIN public.savings_goals g ON g.id = e.goal_id WHERE e.id = $1 AND g.id = $2 AND g.user_id = $3',
          [entryId, goalId, userId],
        );
        if (!entryResult.rows[0]) {
          await client.query('ROLLBACK');
          throw new NotFoundException('Savings entry not found');
        }

        const oldEntry = entryResult.rows[0];
        const oldDelta = oldEntry.type === 'deposit' ? Number(oldEntry.amount) : -Number(oldEntry.amount);
        const balanceDelta = -oldDelta;

        const goalResult = await client.query(
          'SELECT balance FROM public.savings_goals WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [goalId, userId],
        );
        if (!goalResult.rows[0]) {
          await client.query('ROLLBACK');
          throw new NotFoundException('Savings goal not found');
        }

        const newBalance = Number(goalResult.rows[0].balance) + balanceDelta;
        if (newBalance < 0) {
          await client.query('ROLLBACK');
          throw new BadRequestException('Xóa giao dịch này sẽ làm số dư âm');
        }

        await client.query(
          'DELETE FROM public.savings_entries WHERE id = $1 AND goal_id = $2',
          [entryId, goalId],
        );

        await client.query(
          'UPDATE public.savings_goals SET balance = balance + $1 WHERE id = $2 AND user_id = $3',
          [balanceDelta, goalId, userId],
        );

        await client.query('COMMIT');
        return { ok: true };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }

    return this.dataSource!.transaction(async (manager) => {
      const entry = await manager.findOne(SavingsEntryEntity, {
        where: { id: entryId, goalId },
        relations: { goal: true },
      });
      if (!entry || entry.goal.userId !== userId) {
        throw new NotFoundException('Savings entry not found');
      }

      const oldDelta = entry.type === 'deposit' ? Number(entry.amount) : -Number(entry.amount);
      const balanceDelta = -oldDelta;

      const goal = await manager.findOne(SavingsGoalEntity, {
        where: { id: goalId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!goal) throw new NotFoundException('Savings goal not found');

      const newBalance = Number(goal.balance) + balanceDelta;
      if (newBalance < 0) {
        throw new BadRequestException('Xóa giao dịch này sẽ làm số dư âm');
      }

      await manager.remove(SavingsEntryEntity, entry);

      goal.balance = newBalance;
      await manager.save(SavingsGoalEntity, goal);

      return { ok: true };
    });
  }
}
