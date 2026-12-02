// UC-05 steps 3 and 4 (API side): the evidence of one receipt in alert, for Contaduría (D08, D43, RNF08).
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Role } from '../src/auth/role.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  ExpenseVerificationStatus,
  ReviewStatus,
  TravelRequestStatus,
  VerificationDecision,
} from '../src/generated/prisma/enums.js';
import { ReceiptImageStore } from '../src/rendiciones/receipt-image-store.js';
import {
  createAuthTestApp,
  createSyntheticEmployee,
  currentCode,
  enrollSecondFactor,
  SYNTHETIC_PASSWORD,
} from './auth-test-app.js';
import {
  createSignalParameters,
  createTestClient,
  truncateAllTables,
} from './test-database.js';

const TRAVELER_NUMBER = 5201;
const ACCOUNTANT_NUMBER = 5202;
const MISSING_EXPENSE_ID = 999999;

/** Stands in for SeaweedFS: signs fake links. */
class FakeImageStore {
  async signedUrl(key: string): Promise<string> {
    return `https://almacenamiento.sintetico/${key}?firma=sintetica`;
  }
}

describe('UC-05 alert detail', () => {
  let client: PrismaClient;
  let app: INestApplication;
  let accountantToken: string;
  let travelerToken: string;
  let expenseReportId: number;

  beforeAll(() => {
    client = createTestClient();
  });

  beforeEach(async () => {
    await truncateAllTables(client);
    app = await createAuthTestApp(client, [
      { provide: ReceiptImageStore, useValue: new FakeImageStore() },
    ]);
    travelerToken = await passwordLogin(TRAVELER_NUMBER, ['empleado']);
    accountantToken = await accountantLogin();
    await createParameterVersionOne();
    expenseReportId = await createExpenseReport();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await client.$disconnect();
  });

  async function passwordLogin(
    employeeNumber: number,
    roles: Role[],
  ): Promise<string> {
    const employee = await createSyntheticEmployee(client, {
      employeeNumber,
      roles,
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: employee.email, password: SYNTHETIC_PASSWORD });
    return login.body.accessToken ?? login.body.challengeToken;
  }

  /** Contaduría holds an RN30 role: password plus TOTP code. */
  async function accountantLogin(): Promise<string> {
    const challengeToken = await passwordLogin(ACCOUNTANT_NUMBER, [
      'contaduria',
    ]);
    const secret = await enrollSecondFactor(client, ACCOUNTANT_NUMBER);
    const verified = await request(app.getHttpServer())
      .post('/auth/totp/verify')
      .send({ challengeToken, code: await currentCode(secret) });
    return verified.body.accessToken;
  }

  async function createParameterVersionOne(): Promise<void> {
    await client.parameterVersion.create({
      data: {
        number: 1,
        reason: 'Versión sintética',
        approvedByEmployeeNumber: ACCOUNTANT_NUMBER,
        acceptanceThreshold: 80,
        alertThreshold: 50,
        maximumImageAttempts: 3,
        maximumQueueRetries: 3,
      },
    });
    await createSignalParameters(client, 1);
  }

  /** A synthetic approved request of the traveler with its open report, written directly. */
  async function createExpenseReport(): Promise<number> {
    const traveler = await client.employee.findUniqueOrThrow({
      where: { employeeNumber: TRAVELER_NUMBER },
    });
    const destination = await client.destination.create({
      data: { city: 'Córdoba', country: 'Argentina' },
    });
    const policy = await client.expensePolicy.create({
      data: {
        categoryId: traveler.categoryId,
        destinationId: destination.id,
        amountCap: '250000.00',
        version: 1,
        authorEmployeeNumber: TRAVELER_NUMBER,
      },
    });
    const travelRequest = await client.travelRequest.create({
      data: {
        employeeNumber: TRAVELER_NUMBER,
        destinationId: destination.id,
        policyId: policy.id,
        status: TravelRequestStatus.APPROVED,
        startDate: new Date('2026-11-10'),
        endDate: new Date('2026-11-12'),
      },
    });
    const report = await client.expenseReport.create({
      data: { travelRequestId: travelRequest.id },
    });
    return report.id;
  }

  async function createExpense(receiptUrl: string): Promise<number> {
    const expense = await client.expense.create({
      data: {
        expenseReportId,
        issuedOn: new Date('2026-11-11'),
        amount: '15400.50',
        receiptUrl,
        latitude: '-31.41350000',
        longitude: '-64.18105000',
        capturedAt: new Date('2026-11-11T14:30:00Z'),
        verificationStatus: ExpenseVerificationStatus.VERIFIED,
      },
    });
    return expense.id;
  }

  /** The verification the result consumer leaves, with S08 in failure. */
  async function verify(
    expenseId: number,
    decision: VerificationDecision,
    similarExpenseId: number | null,
  ): Promise<void> {
    const s08 = await client.signalParameter.findFirstOrThrow({
      where: { version: 1, code: 'S08' },
    });
    await client.receiptVerification.create({
      data: {
        expenseId,
        parameterVersion: 1,
        imageQuality: '72.00',
        score: 30,
        decision,
        reviewStatus:
          decision === VerificationDecision.ALERT
            ? ReviewStatus.PENDING
            : ReviewStatus.NOT_REQUIRED,
        qrData: { ver: 1, cuit: 30712345678 },
        similarExpenseId,
        signals: {
          create: [
            {
              parameterId: s08.id,
              result: 'FAILURE',
              observedValue: '4',
              penalty: 40,
              detail: 'Imagen parecida a otro comprobante',
            },
          ],
        },
      },
    });
  }

  function getDetail(token: string, expenseId: number) {
    return request(app.getHttpServer())
      .get(`/receipt-alerts/${expenseId}`)
      .set('Authorization', `Bearer ${token}`);
  }

  it('step 4: shows photo, read fields, QR, each signal explained and the capture place', async () => {
    const expenseId = await createExpense('rendiciones/1/alerta.jpg');
    await verify(expenseId, VerificationDecision.ALERT, null);

    const response = await getDetail(accountantToken, expenseId);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      expenseId,
      employeeNumber: TRAVELER_NUMBER,
      destination: 'Córdoba, Argentina',
      reviewStatus: 'pendiente',
      imageUrl:
        'https://almacenamiento.sintetico/rendiciones/1/alerta.jpg?firma=sintetica',
      fields: { amount: '15400.50', currency: 'ARS', issuedOn: '2026-11-11' },
      qr: { ver: 1, cuit: 30712345678 },
      verification: {
        score: 30,
        decision: 'alerta',
        signals: [
          {
            code: 'S08',
            result: 'falla',
            detail: 'Imagen parecida a otro comprobante',
          },
        ],
      },
      capture: {
        latitude: '-31.4135',
        longitude: '-64.18105',
        capturedAt: '2026-11-11T14:30:00.000Z',
      },
      similarExpense: null,
    });
  });

  it('step 4 (D43): shows the original of the possible duplicate with its photo', async () => {
    const originalId = await createExpense('rendiciones/1/original.jpg');
    const expenseId = await createExpense('rendiciones/1/alerta.jpg');
    await verify(expenseId, VerificationDecision.ALERT, originalId);

    const response = await getDetail(accountantToken, expenseId);

    expect(response.body.similarExpense).toEqual({
      expenseId: originalId,
      imageUrl:
        'https://almacenamiento.sintetico/rendiciones/1/original.jpg?firma=sintetica',
      issuedOn: '2026-11-11',
      amount: '15400.50',
      currency: 'ARS',
    });
  });

  it('D08: a receipt the engine did not send to alert is not found', async () => {
    const expenseId = await createExpense('rendiciones/1/aceptado.jpg');
    await verify(expenseId, VerificationDecision.ACCEPTED, null);

    const response = await getDetail(accountantToken, expenseId);

    expect(response.status).toBe(404);
  });

  it('an expense that does not exist is not found', async () => {
    const response = await getDetail(accountantToken, MISSING_EXPENSE_ID);

    expect(response.status).toBe(404);
  });

  it('RN07: an employee without the Contaduría role cannot see the evidence', async () => {
    const expenseId = await createExpense('rendiciones/1/alerta.jpg');
    await verify(expenseId, VerificationDecision.ALERT, null);

    const response = await getDetail(travelerToken, expenseId);

    expect(response.status).toBe(403);
  });
});
