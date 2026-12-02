// UC-05 steps 1 and 2: the receipts in alert that wait for Contaduría.
import { Injectable } from '@nestjs/common';
import {
  ReviewStatus,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toAlertTrayItem } from './alert-tray-rules.js';
import type { AlertTrayItem } from './dto/alert-tray.responses.js';

@Injectable()
export class AlertTrayService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * UC-05 step 2 (D08): pending alerts of active expenses, lowest score first and, for equal
   * scores, the oldest first. An empty list is 2a: nothing to review.
   */
  async listPending(): Promise<AlertTrayItem[]> {
    const alerts = await this.prisma.receiptVerification.findMany({
      where: {
        decision: VerificationDecision.ALERT,
        reviewStatus: ReviewStatus.PENDING,
        expense: { active: true },
      },
      orderBy: [{ score: 'asc' }, { verifiedAt: 'asc' }, { id: 'asc' }],
      select: {
        score: true,
        verifiedAt: true,
        expense: {
          select: {
            id: true,
            amount: true,
            currency: true,
            expenseReport: {
              select: {
                travelRequest: {
                  select: {
                    id: true,
                    employee: {
                      select: { employeeNumber: true, fullName: true },
                    },
                    destination: { select: { city: true, country: true } },
                  },
                },
              },
            },
          },
        },
        signals: {
          select: {
            result: true,
            detail: true,
            parameter: { select: { code: true } },
          },
        },
      },
    });
    return alerts.map(toAlertTrayItem);
  }
}
