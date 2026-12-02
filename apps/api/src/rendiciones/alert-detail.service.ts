// UC-05 steps 3 and 4: the evidence of one receipt in alert, for Contaduría.
import { Injectable, NotFoundException } from '@nestjs/common';
import { VerificationDecision } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ALERT_DETAIL_INCLUDE,
  toAlertDetail,
  type VerifiedAlertExpense,
} from './alert-detail-rules.js';
import type { AlertDetailResponse } from './dto/alert-detail.responses.js';
import { ReceiptImageStore } from './receipt-image-store.js';

@Injectable()
export class AlertDetailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly imageStore: ReceiptImageStore,
  ) {}

  /** UC-05 step 4 (D08): only receipts the engine sent to alert, pending or already resolved. */
  async find(expenseId: number): Promise<AlertDetailResponse> {
    const expense = await this.findAlertExpense(expenseId);
    const similar = expense.verification.similarExpense;
    return toAlertDetail(expense, {
      imageUrl: await this.signedUrl(expense.receiptUrl),
      similarImageUrl: await this.signedUrl(similar?.receiptUrl ?? null),
    });
  }

  private async findAlertExpense(
    expenseId: number,
  ): Promise<VerifiedAlertExpense> {
    const expense = await this.prisma.expense.findUnique({
      where: { id: expenseId },
      include: ALERT_DETAIL_INCLUDE,
    });
    if (!expense) {
      throw new NotFoundException(`Gasto ${expenseId} inexistente`);
    }
    const verification = expense.verification;
    if (verification?.decision !== VerificationDecision.ALERT) {
      throw new NotFoundException(`El gasto ${expenseId} no está en alerta`);
    }
    return { ...expense, verification };
  }

  private signedUrl(key: string | null): Promise<string | null> {
    return key ? this.imageStore.signedUrl(key) : Promise.resolve(null);
  }
}
