// UC-04 steps 3 to 5 and 4a (API side): the employee submits the report.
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

const TRAVELER_NUMBER = 5301;
const OTHER_EMPLOYEE_NUMBER = 5302;
const ACCOUNTANT_NUMBER = 5303;

describe('UC-04 report submission', () => {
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

  function submit(token: string, id = expenseReportId) {
    return request(app.getHttpServer())
      .post(`/expense-reports/${id}/submission`)
      .set('Authorization', `Bearer ${token}`);
  }

  it('submits a draft report with its date and total (step 5)', async () => {
    await createVerifiedExpense('1200.00');

    const response = await submit(travelerToken);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      status: 'presentada',
      total: '1200.00',
    });
    expect(response.body.submittedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const stored = await client.expenseReport.findUniqueOrThrow({
      where: { id: expenseReportId },
    });
    expect(stored.total.toFixed(2)).toBe('1200.00');
  });

  it('resubmits an observed report (7a back to step 1)', async () => {
    await createVerifiedExpense('1200.00');
    await client.expenseReport.update({
      where: { id: expenseReportId },
      data: { status: 'OBSERVED', remark: 'Falta el ticket del taxi' },
    });

    const response = await submit(travelerToken);

    expect(response.status).toBe(201);
  });

  it('refuses while an expense is in review and names it (4a)', async () => {
    await createVerifiedExpense('1200.00');
    await createVerifiedExpense(
      '300.00',
      undefined,
      VerificationDecision.REVIEW,
    );

    const response = await submit(travelerToken);

    expect(response.status).toBe(422);
    expect(response.body.message).toMatch(/en revisión/);
  });

  it('refuses while an expense is still being verified', async () => {
    await client.expense.create({
      data: {
        expenseReportId,
        issuedOn: new Date('2026-11-11'),
        amount: '0.00',
      },
    });

    const response = await submit(travelerToken);

    expect(response.status).toBe(422);
  });

  it('refuses a report without expenses', async () => {
    const response = await submit(travelerToken);

    expect(response.status).toBe(422);
  });

  it('refuses a report already submitted', async () => {
    await createVerifiedExpense('1200.00');
    await submit(travelerToken);

    const response = await submit(travelerToken);

    expect(response.status).toBe(409);
  });

  it('forbids another employee from submitting it', async () => {
    await createVerifiedExpense('1200.00');

    const response = await submit(otherToken);

    expect(response.status).toBe(403);
  });

  it('does not let Contaduría submit for the employee', async () => {
    const response = await submit(accountantToken);

    expect(response.status).toBe(403);
  });
});
