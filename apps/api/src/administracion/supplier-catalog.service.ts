// Supplier catalog: checks CUITs given by the agency (UC-10) and registers suppliers read on receipts (UC-02).
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class SupplierCatalog {
  constructor(private readonly prisma: PrismaService) {}

  /** D31: CUITs are stored as 11 digits without dashes, so the lookup uses that form. */
  async exists(cuit: string): Promise<boolean> {
    const supplier = await this.prisma.supplier.findUnique({ where: { cuit } });
    return supplier !== null;
  }

  /**
   * UC-02 step 6: `gasto.cuit_proveedor` points to this catalog, so a supplier first seen on a
   * receipt is registered with the legal name read from it. An existing supplier is left as is.
   */
  async registerFromReceipt(cuit: string, legalName: string): Promise<void> {
    await this.prisma.supplier.upsert({
      where: { cuit },
      create: { cuit, legalName },
      update: {},
    });
  }
}
