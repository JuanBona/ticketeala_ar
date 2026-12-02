// HTTP endpoints of UC-05 for Contaduría: the alert tray, the evidence of each receipt and its resolution.
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Audited, type AuditedChange } from '../auditoria/audited.decorator.js';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CurrentEmployee, Roles } from '../auth/decorators.js';
import { AlertDetailService } from './alert-detail.service.js';
import { AlertResolutionService } from './alert-resolution.service.js';
import { AlertTrayService } from './alert-tray.service.js';
import { AlertDetailResponse } from './dto/alert-detail.responses.js';
import {
  AcceptAlertRequest,
  InformationRequest,
  RejectAlertRequest,
} from './dto/alert-resolution.requests.js';
import { AlertTrayItem } from './dto/alert-tray.responses.js';

@Controller('receipt-alerts')
export class ReceiptAlertsController {
  constructor(
    private readonly alertTray: AlertTrayService,
    private readonly alertDetail: AlertDetailService,
    private readonly alertResolution: AlertResolutionService,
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

  // @Audited: the interceptor writes registro_auditoria with the review before and after (RNF11).
  @Roles('contaduria')
  @Audited({ entity: 'verificacion_comprobante', action: 'aceptar' })
  @ApiCreatedResponse({ type: AlertDetailResponse })
  @ApiNotFoundResponse({ description: 'El gasto no está en alerta.' })
  @ApiConflictResponse({
    description: 'La alerta ya fue resuelta o la rendición está aprobada.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Falta revisar una señal en falla (RN15) o una corrección es inválida.',
  })
  @Post(':expenseId/acceptance')
  accept(
    @CurrentEmployee() reviewer: AuthenticatedEmployee,
    @Param('expenseId', ParseIntPipe) expenseId: number,
    @Body() request: AcceptAlertRequest,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    return this.alertResolution.accept(
      reviewer.employeeNumber,
      expenseId,
      request,
    );
  }

  @Roles('contaduria')
  @Audited({ entity: 'verificacion_comprobante', action: 'rechazar' })
  @ApiCreatedResponse({ type: AlertDetailResponse })
  @ApiNotFoundResponse({ description: 'El gasto no está en alerta.' })
  @ApiConflictResponse({
    description: 'La alerta ya fue resuelta o la rendición está aprobada.',
  })
  @Post(':expenseId/rejection')
  reject(
    @CurrentEmployee() reviewer: AuthenticatedEmployee,
    @Param('expenseId', ParseIntPipe) expenseId: number,
    @Body() request: RejectAlertRequest,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    return this.alertResolution.reject(
      reviewer.employeeNumber,
      expenseId,
      request.reason,
    );
  }

  @Roles('contaduria')
  @Audited({ entity: 'rendicion', action: 'observar' })
  @ApiCreatedResponse({ type: AlertDetailResponse })
  @ApiNotFoundResponse({ description: 'El gasto no está en alerta.' })
  @ApiConflictResponse({
    description: 'La alerta ya fue resuelta o la rendición está aprobada.',
  })
  @Post(':expenseId/information-request')
  requestInformation(
    @Param('expenseId', ParseIntPipe) expenseId: number,
    @Body() request: InformationRequest,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    return this.alertResolution.requestInformation(expenseId, request.message);
  }
}
