// UC-04 steps 6 to 9, 7a and 8a (API side): Contaduría's tray, observation and approval (RN12, RN13, D45).
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Role } from '../src/auth/role.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  ExpenseCategory,
  ExpenseVerificationStatus,
  ReviewOutcome,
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
import { createTestClient, truncateAllTables } from './test-database.js';

const TRAVELER_NUMBER = 5401;
const OTHER_EMPLOYEE_NUMBER = 5402;
const ACCOUNTANT_NUMBER = 5403;

describe('UC-04 Contaduría review', () => {
  let client: PrismaClient;
  let app: INestApplication;
  let travelerToken: string;
  let otherToken: string;
  let accountantToken: string;
  let expenseReportId: number;

  beforeAll(() => {
    client = createTestClient();
  });

  beforeEach(async () => {
    await truncateAllTables(client);
    app = await createAuthTestApp(client);
    travelerToken = await passwordLogin(TRAVELER_NUMBER, ['empleado']);
    otherToken = await passwordLogin(OTHER_EMPLOYEE_NUMBER, ['empleado']);
    accountantToken = await accountantLogin();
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

  /** A synthetic approved request with a 5000 advance and its open report. */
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
    await client.travelAllowance.create({
      data: { travelRequestId: travelRequest.id, advancedAmount: '5000.00' },
    });
    const report = await client.expenseReport.create({
      data: { travelRequestId: travelRequest.id },
    });
    return report.id;
  }

  async function createVerifiedExpense(
    amount: string,
    reviewOutcome?: ReviewOutcome,
    decision?: VerificationDecision,
  ) {
    const parameterVersion = await ensureParameterVersion();
    const expense = await client.expense.create({
      data: {
        expenseReportId,
        category: ExpenseCategory.MEALS,
        issuedOn: new Date('2026-11-11'),
        amount,
        verificationStatus: ExpenseVerificationStatus.VERIFIED,
      },
    });
    await client.receiptVerification.create({
      data: {
        expenseId: expense.id,
        parameterVersion,
        imageQuality: '72.00',
        score: reviewOutcome ? 40 : 90,
        decision:
          decision ??
          (reviewOutcome
            ? VerificationDecision.ALERT
            : VerificationDecision.ACCEPTED),
        reviewStatus: reviewOutcome
          ? ReviewStatus.RESOLVED
          : ReviewStatus.NOT_REQUIRED,
        reviewOutcome,
        rejectionReason: reviewOutcome
          ? 'Comprobante sintético ilegible'
          : undefined,
      },
    });
  }

  async function ensureParameterVersion(): Promise<number> {
    await client.parameterVersion.upsert({
      where: { number: 1 },
      update: {},
      create: {
        number: 1,
        reason: 'Versión sintética',
        approvedByEmployeeNumber: ACCOUNTANT_NUMBER,
        acceptanceThreshold: 80,
        alertThreshold: 50,
        maximumImageAttempts: 3,
        maximumQueueRetries: 3,
      },
    });
    return 1;
  }

  function post(path: string, token: string, body?: object) {
    return request(app.getHttpServer())
      .post(`/expense-reports/${expenseReportId}/${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  async function submitWith(...amounts: string[]): Promise<void> {
    for (const amount of amounts) {
      await createVerifiedExpense(amount);
    }
    const submitted = await post('submission', travelerToken);
    expect(submitted.status).toBe(201);
  }

  async function addPendingAlert(): Promise<void> {
    await createVerifiedExpense(
      '300.00',
      undefined,
      VerificationDecision.ALERT,
    );
    await client.receiptVerification.updateMany({
      where: { decision: VerificationDecision.ALERT },
      data: { reviewStatus: ReviewStatus.PENDING },
    });
  }

  it("lists submitted reports in Contaduría's tray (step 6)", async () => {
    await submitWith('1200.00');

    const response = await request(app.getHttpServer())
      .get('/expense-reports/submitted')
      .set('Authorization', `Bearer ${accountantToken}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      expect.objectContaining({
        expenseReportId,
        total: '1200.00',
        pendingAlerts: 0,
      }),
    ]);
  });

  it('does not show the tray to an employee', async () => {
    const response = await request(app.getHttpServer())
      .get('/expense-reports/submitted')
      .set('Authorization', `Bearer ${travelerToken}`);

    expect(response.status).toBe(403);
  });

  it('approves: freezes the total, updates the allowance and records the approver (step 9, D45)', async () => {
    await submitWith('1200.00', '800.00');

    const response = await post('approval', accountantToken);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      status: 'aprobada',
      total: '2000.00',
    });
    const report = await client.expenseReport.findUniqueOrThrow({
      where: { id: expenseReportId },
    });
    expect([report.approverEmployeeNumber, report.approvedAt !== null]).toEqual(
      [ACCOUNTANT_NUMBER, true],
    );
    const allowance = await client.travelAllowance.findFirstOrThrow();
    expect(allowance.reportedAmount.toFixed(2)).toBe('2000.00');
  });

  it('writes the approval to the audit log (RNF11)', async () => {
    await submitWith('1200.00');

    await post('approval', accountantToken);

    const log = await client.auditLog.findFirstOrThrow({
      where: { action: 'aprobar' },
    });
    expect(log.newValue).toMatchObject({
      estado: 'aprobada',
      total: '1200.00',
    });
  });

  it('refuses to approve with a pending alert and keeps it submitted (RN13, 8a)', async () => {
    await submitWith('1200.00');
    await addPendingAlert();

    const response = await post('approval', accountantToken);

    expect(response.status).toBe(422);
    const report = await client.expenseReport.findUniqueOrThrow({
      where: { id: expenseReportId },
    });
    expect(report.status).toBe('SUBMITTED');
  });

  it('observes with a reason the employee reads (7a)', async () => {
    await submitWith('1200.00');

    const response = await post('observation', accountantToken, {
      reason: 'Falta el ticket del taxi',
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      status: 'observada',
      remark: 'Falta el ticket del taxi',
    });
  });

  it('requires a reason to observe', async () => {
    await submitWith('1200.00');

    const response = await post('observation', accountantToken, { reason: '' });

    expect(response.status).toBe(400);
  });

  it('refuses to approve a report that is not submitted', async () => {
    await createVerifiedExpense('1200.00');

    const response = await post('approval', accountantToken);

    expect(response.status).toBe(409);
  });

  it('does not let an employee approve', async () => {
    await submitWith('1200.00');

    const response = await post('approval', travelerToken);

    expect(response.status).toBe(403);
  });
});
