// HTTP endpoints of UC-05 for Contaduría: the tray of receipts in alert.
import { Controller, Get } from '@nestjs/common';
import { Roles } from '../auth/decorators.js';
import { AlertTrayService } from './alert-tray.service.js';
import { AlertTrayItem } from './dto/alert-tray.responses.js';

@Controller('receipt-alerts')
export class ReceiptAlertsController {
  constructor(private readonly alertTray: AlertTrayService) {}

  // RN07: Contaduría has the final word on observed receipts; RN30 makes the role arrive with TOTP.
  @Roles('contaduria')
  @Get()
  listPending(): Promise<AlertTrayItem[]> {
    return this.alertTray.listPending();
  }
}
