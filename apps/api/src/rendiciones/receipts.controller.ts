// HTTP endpoints of UC-02 for the employee: upload a receipt photo, see its verification and retake it.
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadGatewayResponse,
  ApiConflictResponse,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiPayloadTooLargeResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CurrentEmployee, Roles } from '../auth/decorators.js';
import { ExpenseStatusResponse } from './dto/expense-status.responses.js';
import { ReceiptUploadResponse } from './dto/receipt-upload.responses.js';
import { UploadReceiptRequest } from './dto/upload-receipt.request.js';
import { MAXIMUM_IMAGE_BYTES } from './receipt-image-rules.js';
import { ExpenseStatusService } from './expense-status.service.js';
import { ReceiptUploadService } from './receipt-upload.service.js';

const IMAGE_PART_NAME = 'image';

@Controller('expenses')
export class ReceiptsController {
  constructor(
    private readonly receiptUploads: ReceiptUploadService,
    private readonly expenseStatus: ExpenseStatusService,
  ) {}

  // UC-02's primary actor is the employee; the file is capped by multer before it reaches the service.
  @Roles('empleado')
  @ApiConsumes('multipart/form-data')
  @ApiForbiddenResponse({ description: 'La solicitud no es del empleado.' })
  @ApiUnprocessableEntityResponse({
    description: 'La solicitud no está aprobada (UC-02, precondición).',
  })
  @ApiConflictResponse({
    description:
      'La rendición ya no admite comprobantes (presentada o aprobada).',
  })
  @ApiUnsupportedMediaTypeResponse({
    description: 'El archivo no es una foto JPEG o PNG.',
  })
  @ApiPayloadTooLargeResponse({ description: 'La foto pesa más de 10 MB.' })
  @ApiBadGatewayResponse({
    description:
      'No se pudo encolar la verificación: el gasto queda pendiente para reintentar.',
  })
  @UseInterceptors(
    FileInterceptor(IMAGE_PART_NAME, {
      limits: { fileSize: MAXIMUM_IMAGE_BYTES },
    }),
  )
  @Post()
  upload(
    @CurrentEmployee() employee: AuthenticatedEmployee,
    @Body() request: UploadReceiptRequest,
    @UploadedFile() image: Express.Multer.File | undefined,
  ): Promise<ReceiptUploadResponse> {
    // The uploader is always the logged-in employee, never a number sent in the body.
    return this.receiptUploads.upload(employee.employeeNumber, request, image);
  }

  // UC-02 steps 4 to 9: the apps ask until the status stops being "pendiente".
  @Roles('empleado')
  @ApiForbiddenResponse({ description: 'El gasto no es del empleado.' })
  @ApiNotFoundResponse({ description: 'El gasto no existe.' })
  @Get(':expenseId')
  findStatus(
    @CurrentEmployee() employee: AuthenticatedEmployee,
    // ParseIntPipe: the id in the URL arrives as text; a non-number answers 400.
    @Param('expenseId', ParseIntPipe) expenseId: number,
  ): Promise<ExpenseStatusResponse> {
    return this.expenseStatus.findForEmployee(
      employee.employeeNumber,
      expenseId,
    );
  }

  // UC-02 4a: a new photo for the same expense after "imagen_rechazada".
  @Roles('empleado')
  @ApiConsumes('multipart/form-data')
  @ApiForbiddenResponse({ description: 'El gasto no es del empleado.' })
  @ApiNotFoundResponse({ description: 'El gasto no existe.' })
  @ApiConflictResponse({
    description:
      'La foto del gasto no fue rechazada, o la rendición ya no admite comprobantes.',
  })
  @ApiUnsupportedMediaTypeResponse({
    description: 'El archivo no es una foto JPEG o PNG.',
  })
  @ApiPayloadTooLargeResponse({ description: 'La foto pesa más de 10 MB.' })
  @ApiBadGatewayResponse({
    description:
      'No se pudo encolar la verificación: el gasto queda pendiente para reintentar.',
  })
  @UseInterceptors(
    FileInterceptor(IMAGE_PART_NAME, {
      limits: { fileSize: MAXIMUM_IMAGE_BYTES },
    }),
  )
  @Post(':expenseId/image')
  replaceImage(
    @CurrentEmployee() employee: AuthenticatedEmployee,
    @Param('expenseId', ParseIntPipe) expenseId: number,
    @UploadedFile() image: Express.Multer.File | undefined,
  ): Promise<ReceiptUploadResponse> {
    return this.receiptUploads.replaceImage(
      employee.employeeNumber,
      expenseId,
      image,
    );
  }
}
