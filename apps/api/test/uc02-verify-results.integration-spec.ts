// UC-02 steps 5 to 9 (API side): the engine result is stored on the expense once, per status (D21, D23, D25).
import { randomUUID } from 'node:crypto';
import { SupplierCatalog } from '../src/administracion/supplier-catalog.service.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { EngineParametersService } from '../src/politicas/engine-parameters.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import type {
  ReadField,
  VerifyResult,
} from '../src/rendiciones/verify-result-rules.js';
import { VerifyResultService } from '../src/rendiciones/verify-result.service.js';
import {
  createBaseFixture,
  createParameterVersion,
  createSignalParameters,
  createTestClient,
  createTravelRequest,
  INITIAL_ENGINE_PARAMETERS,
  truncateAllTables,
} from './test-database.js';
import { resultContractErrors } from './verifier-contract.js';

const SYNTHETIC_CUIT = '30712345679';
const SYNTHETIC_DHASH = '0f0f0f0f0f0f0f0f';
const FIELD_NAMES = [
  'fecha',
  'cuit',
  'razon_social',
  'tipo_comprobante',
  'punto_venta',
  'numero_comprobante',
  'total',
  'neto',
  'iva',
  'no_gravado',
  'exento',
  'otros_tributos',
  'moneda',
  'cae',
  'cae_vencimiento',
  'id_fiscal_extranjero',
];
const READ_VALUES: Record<string, string> = {
  fecha: '2026-11-11',
  cuit: SYNTHETIC_CUIT,
  razon_social: 'Comercio Sintético SA',
  tipo_comprobante: '6',
  punto_venta: '3',
  numero_comprobante: '1234',
  total: '15000.50',
  moneda: 'ARS',
};

function readFields(): Record<string, ReadField> {
  return Object.fromEntries(
    FIELD_NAMES.map((name) => [
      name,
      { valor: READ_VALUES[name] ?? null, confianza: 0.95 },
    ]),
  );
}

function twelveSignals(): VerifyResult['senales'] {
  return Array.from({ length: 12 }, (_, index) => ({
    codigo: `S${String(index + 1).padStart(2, '0')}`,
    resultado: 'ok' as const,
    valor_observado: null,
    penalizacion: 0,
    detalle: 'Sin observaciones (sintético)',
  }));
}

describe('UC-02 verification results', () => {
  let client: PrismaClient;
  let service: VerifyResultService;
  let expenseId: number;
  let jobId: string;

  beforeAll(() => {
    client = createTestClient();
    // The real services on the test database: the test client has the same API as PrismaService.
    const prisma = client as unknown as PrismaService;
    service = new VerifyResultService(
      prisma,
      new SupplierCatalog(prisma),
      new EngineParametersService(prisma),
    );
  });

  beforeEach(async () => {
    await truncateAllTables(client);
    const base = await createBaseFixture(client);
    await createParameterVersion(client, base, INITIAL_ENGINE_PARAMETERS);
    await createSignalParameters(client, 1);
    const travelRequestId = await createTravelRequest(client, base);
    const report = await client.expenseReport.create({
      data: { travelRequestId },
    });
    jobId = randomUUID();
    const expense = await client.expense.create({
      data: {
        expenseReportId: report.id,
        issuedOn: new Date('2026-12-01'),
        amount: '0.00',
        receiptUrl: 'rendiciones/1/sintetico.jpg',
        verificationJobId: jobId,
      },
    });
    expenseId = expense.id;
  });

  afterAll(async () => {
    await client.$disconnect();
  });

  function verifiedResult(): VerifyResult {
    return {
      job_id: jobId,
      gasto_id: expenseId,
      estado: 'verificado',
      version_parametros: 1,
      calidad_imagen: { nitidez: 72.5, iluminacion: 140, forzada: false },
      dhash: SYNTHETIC_DHASH,
      campos: readFields(),
      qr: null,
      senales: twelveSignals(),
      puntaje: 90,
      decision: 'aceptado',
      respuesta_ocr: null,
    };
  }

  function findExpense() {
    return client.expense.findUniqueOrThrow({
      where: { id: expenseId },
      include: { verification: { include: { signals: true } } },
    });
  }

  it('the synthetic results of these tests follow the verifier contract', () => {
    expect(resultContractErrors(verifiedResult())).toEqual([]);
  });

  it('UC-02 step 6: a verified result replaces the provisional fields with the read ones', async () => {
    await service.apply(verifiedResult());

    const expense = await findExpense();
    expect(expense.verificationStatus).toBe('VERIFIED');
    expect(expense.amount.toFixed(2)).toBe('15000.50');
    expect(expense.issuedOn).toEqual(new Date('2026-11-11T00:00:00Z'));
    expect(expense.receiptNumber).toBe(1234n);
    expect(expense.dhash).toBe(SYNTHETIC_DHASH);
    expect(expense.imageAttempts).toBe(1);
  });

  it('UC-02 steps 8 and 9: stores score, decision and the twelve signals with the version used', async () => {
    await service.apply(verifiedResult());

    const { verification } = await findExpense();
    expect(verification).toMatchObject({
      score: 90,
      decision: 'ACCEPTED',
      parameterVersion: 1,
    });
    expect(verification!.signals).toHaveLength(12);
  });

  it('UC-05 precondition: an alerta is left pending for Contaduría', async () => {
    await service.apply({
      ...verifiedResult(),
      puntaje: 30,
      decision: 'alerta',
    });

    const { verification } = await findExpense();
    expect(verification!.reviewStatus).toBe('PENDING');
  });

  it('D43: stores the expense the engine named as similar when S08 fails', async () => {
    const { expenseReportId } = await findExpense();
    const original = await client.expense.create({
      data: {
        expenseReportId,
        issuedOn: new Date('2026-11-01'),
        amount: '9000.00',
      },
    });
    const result = { ...verifiedResult(), similar_a: original.id };
    expect(resultContractErrors(result)).toEqual([]);

    await service.apply(result);

    const { verification } = await findExpense();
    expect(verification!.similarExpenseId).toBe(original.id);
  });

  it('an aceptado needs no review', async () => {
    await service.apply(verifiedResult());

    const { verification } = await findExpense();
    expect(verification!.reviewStatus).toBe('NOT_REQUIRED');
  });

  it('registers the supplier read on the receipt in the catalog', async () => {
    await service.apply(verifiedResult());

    const supplier = await client.supplier.findUnique({
      where: { cuit: SYNTHETIC_CUIT },
    });
    expect(supplier?.legalName).toBe('Comercio Sintético SA');
    expect((await findExpense()).supplierCuit).toBe(SYNTHETIC_CUIT);
  });

  it('D21: a rejected image counts an attempt and creates no verification', async () => {
    const result: VerifyResult = {
      job_id: jobId,
      gasto_id: expenseId,
      estado: 'imagen_rechazada',
      version_parametros: 1,
      calidad_imagen: { nitidez: 10, iluminacion: 40, forzada: false },
      detalle: 'La foto salió borrosa: sacala de nuevo con más luz',
    };
    expect(resultContractErrors(result)).toEqual([]);

    await service.apply(result);

    const expense = await findExpense();
    expect(expense.verificationStatus).toBe('IMAGE_REJECTED');
    expect(expense.imageAttempts).toBe(1);
    expect(expense.verification).toBeNull();
  });

  it('D25: a fiscal duplicate is kept with logical deletion', async () => {
    const result: VerifyResult = {
      job_id: jobId,
      gasto_id: expenseId,
      estado: 'duplicado_rechazado',
      version_parametros: 1,
      senales: [
        {
          codigo: 'S07',
          resultado: 'falla',
          valor_observado: null,
          penalizacion: 0,
          detalle: 'Este comprobante ya fue rendido',
        },
      ],
      duplicado_de: expenseId + 1,
    };
    expect(resultContractErrors(result)).toEqual([]);

    await service.apply(result);

    const expense = await findExpense();
    expect(expense.verificationStatus).toBe('DUPLICATE_REJECTED');
    expect(expense.active).toBe(false);
    expect(expense.verification).toBeNull();
  });

  it('D21: an engine error is not an image attempt', async () => {
    const result: VerifyResult = {
      job_id: jobId,
      gasto_id: expenseId,
      estado: 'error',
      detalle: 'OCR no disponible (sintético)',
    };
    expect(resultContractErrors(result)).toEqual([]);

    await service.apply(result);

    const expense = await findExpense();
    expect(expense.verificationStatus).toBe('ERROR');
    expect(expense.imageAttempts).toBe(0);
  });

  it('D23: a result delivered twice is stored once', async () => {
    await service.apply(verifiedResult());

    const appliedAgain = await service.apply(verifiedResult());

    expect(appliedAgain).toBe(false);
    expect(await client.verificationSignal.count()).toBe(12);
  });

  it('D23: a result of a job the expense no longer waits for changes nothing', async () => {
    const stale = { ...verifiedResult(), job_id: randomUUID() };

    const applied = await service.apply(stale);

    expect(applied).toBe(false);
    expect((await findExpense()).verificationStatus).toBe('PENDING');
  });

  it('a result for an expense that does not exist is discarded', async () => {
    const applied = await service.apply({
      ...verifiedResult(),
      gasto_id: expenseId + 99,
    });

    expect(applied).toBe(false);
  });
});
