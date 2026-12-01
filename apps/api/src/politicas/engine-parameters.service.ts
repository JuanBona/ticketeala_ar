// Engine parameters (UC-07): reads the version in force of the verification engine and its signal rows (D23, D24).
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class EngineParametersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * D23, D24: versions are immutable and a change inserts a newer one, so the one in force is the
   * highest number. Throws if none exists: without parameters the engine cannot run.
   */
  async findInForce() {
    const version = await this.prisma.parameterVersion.findFirst({
      orderBy: { number: 'desc' },
      include: { signals: { orderBy: { code: 'asc' } } },
    });
    if (!version) {
      throw new InternalServerErrorException(
        'No hay versión de parámetros del motor cargada (D24): correr el seed o cargarla en UC-07',
      );
    }
    return version;
  }

  /**
   * D23: each verification stores the version it used, so its signal rows are looked up in that
   * version, not in the one in force. Returns signal code (S01..S12) -> parametro_senal id.
   */
  async findSignalIds(versionNumber: number): Promise<Map<string, number>> {
    const signals = await this.prisma.signalParameter.findMany({
      where: { version: versionNumber },
      select: { id: true, code: true },
    });
    return new Map(signals.map((signal) => [signal.code, signal.id]));
  }
}
