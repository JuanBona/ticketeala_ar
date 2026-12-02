// UC-04 steps 1, 2 and 6 (API side): the report summary for its employee and for Contaduría.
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

const TRAVELER_NUMBER = 5201;
const OTHER_EMPLOYEE_NUMBER = 5202;
const ACCOUNTANT_NUMBER = 5203;

describe('UC-04 report summary', () => {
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
        decision: reviewOutcome
          ? VerificationDecision.ALERT
          : VerificationDecision.ACCEPTED,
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

  function getSummary(token: string, id = expenseReportId) {
    return request(app.getHttpServer())
      .get(`/expense-reports/${id}`)
      .set('Authorization', `Bearer ${token}`);
  }

  it('shows the employee the total, advance and estimated balance', async () => {
    await createVerifiedExpense('1200.00');
    await createVerifiedExpense('800.00');

    const response = await getSummary(travelerToken);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'borrador',
      total: '2000.00',
      advancedAmount: '5000.00',
      estimatedBalance: '3000.00',
    });
    expect(response.body.expenses).toHaveLength(2);
  });

  it('leaves an expense rejected by Contaduría out of the total (RN14)', async () => {
    await createVerifiedExpense('1200.00');
    await createVerifiedExpense('800.00', ReviewOutcome.REJECTED);

    const response = await getSummary(travelerToken);

    expect(response.body.total).toBe('1200.00');
  });

  it('lets Contaduría see any report (step 6)', async () => {
    const response = await getSummary(accountantToken);

    expect(response.status).toBe(200);
  });

  it('forbids another employee from seeing the report', async () => {
    const response = await getSummary(otherToken);

    expect(response.status).toBe(403);
  });

  it('answers 404 for a report that does not exist', async () => {
    const response = await getSummary(travelerToken, expenseReportId + 1000);

    expect(response.status).toBe(404);
  });
});
