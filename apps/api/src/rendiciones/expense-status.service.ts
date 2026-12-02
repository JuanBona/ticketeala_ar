// UC-02 steps 4 to 9 for the employee: where an uploaded receipt stands against the engine.
import { Injectable } from '@nestjs/common';
import type { ExpenseStatusResponse } from './dto/expense-status.responses.js';
import { toExpenseStatus } from './expense-status-rules.js';
import { ExpenseService } from './expense.service.js';
import { ReceiptImageStore } from './receipt-image-store.js';

@Injectable()
export class ExpenseStatusService {
  constructor(
    private readonly expenses: ExpenseService,
    private readonly imageStore: ReceiptImageStore,
  ) {}

  /** UC-02 step 9 and 4a: status, read fields and signals of the caller's own expense, with a signed photo link. */
  async findForEmployee(
    employeeNumber: number,
    expenseId: number,
  ): Promise<ExpenseStatusResponse> {
    const expense = await this.expenses.findOwned(employeeNumber, expenseId);
    const imageUrl = expense.receiptUrl
      ? await this.imageStore.signedUrl(expense.receiptUrl)
      : null;
    return toExpenseStatus(expense, imageUrl);
  }
}
