// UC-05 steps 1 and 2 and 2a (API side): Contaduría's tray of receipts in alert (D08, RN07, RN15).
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

const TRAVELER_NUMBER = 5101;
const ACCOUNTANT_NUMBER = 5102;

interface AlertSetup {
  score: number;
  verifiedAt: string;
  decision?: VerificationDecision;
  reviewStatus?: ReviewStatus;
  active?: boolean;
}

describe('UC-05 alert tray', () => {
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
    app = await createAuthTestApp(client);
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

  /** A verified expense as the result consumer leaves it, with S04 ok and S05 in failure. */
  async function createVerifiedExpense(setup: AlertSetup): Promise<number> {
    const expense = await client.expense.create({
      data: {
        expenseReportId,
        issuedOn: new Date('2026-11-11'),
        amount: '15400.50',
        verificationStatus: ExpenseVerificationStatus.VERIFIED,
        active: setup.active ?? true,
      },
    });
    const parameters = await client.signalParameter.findMany({
      where: { version: 1, code: { in: ['S04', 'S05'] } },
    });
    const byCode = new Map(parameters.map((row) => [row.code, row.id]));
    await client.receiptVerification.create({
      data: {
        expenseId: expense.id,
        parameterVersion: 1,
        verifiedAt: new Date(setup.verifiedAt),
        imageQuality: '72.00',
        score: setup.score,
        decision: setup.decision ?? VerificationDecision.ALERT,
        reviewStatus: setup.reviewStatus ?? ReviewStatus.PENDING,
        signals: {
          create: [
            { parameterId: byCode.get('S04')!, result: 'OK', detail: 'Cuadra' },
            {
              parameterId: byCode.get('S05')!,
              result: 'FAILURE',
              detail: 'CAE vencido',
            },
          ],
        },
      },
    });
    return expense.id;
  }

  function getTray(token: string) {
    return request(app.getHttpServer())
      .get('/receipt-alerts')
      .set('Authorization', `Bearer ${token}`);
  }

  it('step 2: lists a pending alert with employee, trip, amount and failed signals', async () => {
    const expenseId = await createVerifiedExpense({
      score: 30,
      verifiedAt: '2026-11-20T10:00:00Z',
    });

    const response = await getTray(accountantToken);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      {
        expenseId,
        travelRequestId: expect.any(Number),
        employeeNumber: TRAVELER_NUMBER,
        employeeName: `Empleado ${TRAVELER_NUMBER} (sintético)`,
        destination: 'Córdoba, Argentina',
        amount: '15400.50',
        currency: 'ARS',
        score: 30,
        verifiedAt: '2026-11-20T10:00:00.000Z',
        failedSignals: [
          { code: 'S05', result: 'falla', detail: 'CAE vencido' },
        ],
      },
    ]);
  });

  it('step 2: orders by score ascending and then by age', async () => {
    const newerLow = await createVerifiedExpense({
      score: 20,
      verifiedAt: '2026-11-22T10:00:00Z',
    });
    const higher = await createVerifiedExpense({
      score: 40,
      verifiedAt: '2026-11-19T10:00:00Z',
    });
    const olderLow = await createVerifiedExpense({
      score: 20,
      verifiedAt: '2026-11-21T10:00:00Z',
    });

    const response = await getTray(accountantToken);

    expect(
      response.body.map((item: { expenseId: number }) => item.expenseId),
    ).toEqual([olderLow, newerLow, higher]);
  });

  it('D08: leaves out resolved alerts, other decisions and inactive expenses', async () => {
    await createVerifiedExpense({
      score: 30,
      verifiedAt: '2026-11-20T10:00:00Z',
      reviewStatus: ReviewStatus.RESOLVED,
    });
    await createVerifiedExpense({
      score: 60,
      verifiedAt: '2026-11-20T10:00:00Z',
      decision: VerificationDecision.REVIEW,
      reviewStatus: ReviewStatus.NOT_REQUIRED,
    });
    await createVerifiedExpense({
      score: 30,
      verifiedAt: '2026-11-20T10:00:00Z',
      active: false,
    });

    const response = await getTray(accountantToken);

    expect(response.body).toEqual([]);
  });

  it('2a: with no pending alerts the tray is empty', async () => {
    const response = await getTray(accountantToken);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('RN07: an employee without the Contaduría role cannot open the tray', async () => {
    const response = await getTray(travelerToken);

    expect(response.status).toBe(403);
  });
});
