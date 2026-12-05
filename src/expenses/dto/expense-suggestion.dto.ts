export class ExpenseSuggestionDto {
  suggestedCategory?: string;
  confidence: number;
  commonAmounts: number[];
}
