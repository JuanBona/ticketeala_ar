// Receipt upload and verification (UC-02), Contaduría's alert tray (UC-05) and the expense report (UC-04).
import { Module } from '@nestjs/common';
import { AdministrationModule } from '../administracion/administration.module.js';
import { AlertDetailService } from './alert-detail.service.js';
import { AlertResolutionService } from './alert-resolution.service.js';
import { AlertTrayService } from './alert-tray.service.js';
import { PoliciesModule } from '../politicas/policies.module.js';
import { TravelRequestsModule } from '../solicitudes/travel-requests.module.js';
import { ExpenseReportsModule } from './expense-reports.module.js';
import { ExpenseStatusService } from './expense-status.service.js';
import { ReceiptImageStore } from './receipt-image-store.js';
import { ReceiptUploadService } from './receipt-upload.service.js';
import { VerifyQueue } from './verify-queue.js';
import { VerifyRequestBuilder } from './verify-request-builder.js';
import { VerifyResultConsumer } from './verify-result-consumer.js';
import { VerifyResultService } from './verify-result.service.js';
import { ReceiptAlertsController } from './receipt-alerts.controller.js';
import { ReceiptsController } from './receipts.controller.js';
import { ExpenseReportsController } from './expense-reports.controller.js';
import { ExpenseReportReviewService } from './expense-report-review.service.js';
import { ExpenseReportSubmissionService } from './expense-report-submission.service.js';
import { ExpenseReportSummaryService } from './expense-report-summary.service.js';

// Separate from ExpenseReportsModule because TravelRequestsModule already imports that one:
// importing it back would be a circle.
@Module({
  imports: [
    TravelRequestsModule,
    ExpenseReportsModule,
    AdministrationModule,
    PoliciesModule,
  ],
  controllers: [
    ReceiptsController,
    ReceiptAlertsController,
    ExpenseReportsController,
  ],
  providers: [
    ReceiptUploadService,
    ExpenseStatusService,
    ReceiptImageStore,
    VerifyRequestBuilder,
    VerifyQueue,
    VerifyResultService,
    VerifyResultConsumer,
    AlertTrayService,
    AlertDetailService,
    AlertResolutionService,
    ExpenseReportSummaryService,
    ExpenseReportSubmissionService,
    ExpenseReportReviewService,
  ],
})
export class ReceiptsModule {}
