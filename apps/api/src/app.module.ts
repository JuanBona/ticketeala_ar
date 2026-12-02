// Root module: business modules (auth, solicitudes, rendiciones…) get registered here as they are built.
import { Module } from '@nestjs/common';
import { AuditModule } from './auditoria/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { QuotesModule } from './cotizaciones/quotes.module.js';
import { ReceiptsModule } from './rendiciones/receipts.module.js';
import { ApprovalsModule } from './solicitudes/aprobacion/approvals.module.js';
import { TravelRequestsModule } from './solicitudes/travel-requests.module.js';
import { DashboardsModule } from './reportes/dashboards.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    AuthModule,
    TravelRequestsModule,
    QuotesModule,
    ApprovalsModule,
    ReceiptsModule,
    DashboardsModule,
  ],
})
export class AppModule {}
