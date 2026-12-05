import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser } from '../auth/authenticated-user';
import { CreateSavingsEntryDto, CreateSavingsGoalDto, UpdateSavingsGoalDto, UpdateSavingsEntryDto } from './savings.dto';
import { SavingsService } from './savings.service';

@Controller('savings')
@UseGuards(AuthGuard)
export class SavingsController {
  constructor(private readonly savings: SavingsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.savings.list(user.id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSavingsGoalDto,
  ) {
    return this.savings.create(user.id, dto);
  }

  @Get(':goalId/entries')
  entries(
    @CurrentUser() user: AuthenticatedUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
  ) {
    return this.savings.entries(user.id, goalId);
  }

  @Post(':goalId/entries')
  addEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Body() dto: CreateSavingsEntryDto,
  ) {
    return this.savings.addEntry(user.id, goalId, dto);
  }

  @Put(':goalId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Body() dto: UpdateSavingsGoalDto,
  ) {
    return this.savings.updateGoal(user.id, goalId, dto);
  }

  @Delete(':goalId')
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
  ) {
    return this.savings.deleteGoal(user.id, goalId);
  }

  @Put(':goalId/entries/:entryId')
  updateEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: UpdateSavingsEntryDto,
  ) {
    return this.savings.updateEntry(user.id, goalId, entryId, dto);
  }

  @Delete(':goalId/entries/:entryId')
  deleteEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ) {
    return this.savings.deleteEntry(user.id, goalId, entryId);
  }
}
