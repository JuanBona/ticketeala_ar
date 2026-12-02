// HTTP endpoints of UC-05 for Contaduría: the tray of receipts in alert and the evidence of each one.
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiNotFoundResponse } from '@nestjs/swagger';
import { Roles } from '../auth/decorators.js';
import { AlertDetailService } from './alert-detail.service.js';
import { AlertTrayService } from './alert-tray.service.js';
import { AlertDetailResponse } from './dto/alert-detail.responses.js';
import { AlertTrayItem } from './dto/alert-tray.responses.js';

@Controller('receipt-alerts')
export class ReceiptAlertsController {
  constructor(
    private readonly alertTray: AlertTrayService,
    private readonly alertDetail: AlertDetailService,
  ) {}

  // RN07: Contaduría has the final word on observed receipts; RN30 makes the role arrive with TOTP.
  @Roles('contaduria')
  @Get()
  listPending(): Promise<AlertTrayItem[]> {
    return this.alertTray.listPending();
  }

  @Roles('contaduria')
  @ApiNotFoundResponse({
    description: 'El gasto no existe o el motor no lo derivó a alerta.',
  })
  @Get(':expenseId')
  findDetail(
    @Param('expenseId', ParseIntPipe) expenseId: number,
  ): Promise<AlertDetailResponse> {
    return this.alertDetail.find(expenseId);
  }
}
