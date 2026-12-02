// UC-05 steps 5 to 7, 6a and 6b (API side): Contaduría resolves a receipt in alert (RN15, RN16, D44).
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

const TRAVELER_NUMBER = 5301;
const ACCOUNTANT_NUMBER = 5302;

/** Stands in for SeaweedFS: signs fake links. */
class FakeImageStore {
  async signedUrl(key: string): Promise<string> {
    return `https://almacenamiento.sintetico/${key}?firma=sintetica`;
  }
}

describe('UC-05 resolve an alert', () => {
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

  /** The verification the result consumer leaves: S04 ok, S05 and S08 in failure. */
  async function verifyAsAlert(expenseId: number): Promise<void> {
    const parameters = await client.signalParameter.findMany({
      where: { version: 1, code: { in: ['S04', 'S05', 'S08'] } },
    });
    const byCode = new Map(parameters.map((row) => [row.code, row.id]));
    await client.receiptVerification.create({
      data: {
        expenseId,
        parameterVersion: 1,
        imageQuality: '72.00',
        score: 30,
        decision: VerificationDecision.ALERT,
        reviewStatus: ReviewStatus.PENDING,
        signals: {
          create: [
            { parameterId: byCode.get('S04')!, result: 'OK' },
            { parameterId: byCode.get('S05')!, result: 'FAILURE' },
            { parameterId: byCode.get('S08')!, result: 'FAILURE' },
          ],
        },
      },
    });
  }

  async function createAlert(): Promise<number> {
    const expenseId = await createExpense('rendiciones/1/alerta.jpg');
    await verifyAsAlert(expenseId);
    return expenseId;
  }

  function post(token: string, path: string, body: object) {
    return request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  const BOTH_REVIEWED = {
    signalReviews: [
      { code: 'S05', review: 'descartada' },
      { code: 'S08', review: 'confirmada' },
    ],
    corrections: [],
  };

  function findVerification(expenseId: number) {
    return client.receiptVerification.findUniqueOrThrow({
      where: { expenseId },
      include: { signals: { include: { parameter: true } } },
    });
  }

  function reviewsByCode(
    verification: Awaited<ReturnType<typeof findVerification>>,
  ): Record<string, string | null> {
    return Object.fromEntries(
      verification.signals.map((signal) => [
        signal.parameter.code,
        signal.review,
      ]),
    );
  }

  function findReport() {
    return client.expenseReport.findUniqueOrThrow({
      where: { id: expenseReportId },
    });
  }

  it('step 7: accepting closes the alert with each failed signal reviewed (RN15)', async () => {
    const expenseId = await createAlert();

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/acceptance`,
      BOTH_REVIEWED,
    );

    expect(response.status).toBe(201);
    expect(response.body.reviewStatus).toBe('resuelta');
    const verification = await findVerification(expenseId);
    expect(verification).toMatchObject({
      reviewStatus: 'RESOLVED',
      reviewOutcome: 'ACCEPTED',
      reviewerEmployeeNumber: ACCOUNTANT_NUMBER,
    });
    expect(reviewsByCode(verification)).toEqual({
      S04: null,
      S05: 'DISMISSED',
      S08: 'CONFIRMED',
    });
  });

  it('step 7: a correction changes the expense and is recorded with origin contaduria', async () => {
    const expenseId = await createAlert();

    await post(accountantToken, `/receipt-alerts/${expenseId}/acceptance`, {
      ...BOTH_REVIEWED,
      corrections: [{ field: 'amount', value: '16000.00' }],
    });

    const expense = await client.expense.findUniqueOrThrow({
      where: { id: expenseId },
      include: { corrections: true },
    });
    expect(expense.amount.toFixed(2)).toBe('16000.00');
    expect(expense.corrections).toMatchObject([
      {
        field: 'amount',
        suggestedValue: '15400.50',
        finalValue: '16000.00',
        origin: 'ACCOUNTING',
        employeeNumber: ACCOUNTANT_NUMBER,
      },
    ]);
  });

  it('step 7: the report total is recalculated with the corrected amount', async () => {
    const expenseId = await createAlert();

    await post(accountantToken, `/receipt-alerts/${expenseId}/acceptance`, {
      ...BOTH_REVIEWED,
      corrections: [{ field: 'amount', value: '16000.00' }],
    });

    expect((await findReport()).total.toFixed(2)).toBe('16000.00');
  });

  it('RNF11: the acceptance lands in the audit log with the review before and after', async () => {
    const expenseId = await createAlert();
    const { id } = await findVerification(expenseId);

    await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/acceptance`,
      BOTH_REVIEWED,
    );

    const entry = await client.auditLog.findFirstOrThrow({
      where: { entity: 'verificacion_comprobante', entityId: String(id) },
    });
    expect(entry).toMatchObject({
      action: 'aceptar',
      employeeNumber: ACCOUNTANT_NUMBER,
      previousValue: { estado_revision: 'pendiente' },
      newValue: { estado_revision: 'resuelta', resultado_revision: 'aceptado' },
    });
  });

  it('RN15: accepting without reviewing every failed signal is refused', async () => {
    const expenseId = await createAlert();

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/acceptance`,
      {
        signalReviews: [{ code: 'S05', review: 'descartada' }],
        corrections: [],
      },
    );

    expect(response.status).toBe(422);
    expect(response.body.message).toContain('S08');
  });

  it('an invalid correction is refused and nothing changes', async () => {
    const expenseId = await createAlert();

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/acceptance`,
      { ...BOTH_REVIEWED, corrections: [{ field: 'cae', value: '123' }] },
    );

    expect(response.status).toBe(422);
    expect((await findVerification(expenseId)).reviewStatus).toBe('PENDING');
  });

  it('an alert already resolved cannot be resolved again', async () => {
    const expenseId = await createAlert();
    const path = `/receipt-alerts/${expenseId}/acceptance`;
    await post(accountantToken, path, BOTH_REVIEWED);

    const response = await post(accountantToken, path, BOTH_REVIEWED);

    expect(response.status).toBe(409);
  });

  it('6a: rejecting keeps the reason, confirms every failed signal and leaves the expense out of the total', async () => {
    const otherId = await createAlert();
    const expenseId = await createAlert();
    await post(
      accountantToken,
      `/receipt-alerts/${otherId}/acceptance`,
      BOTH_REVIEWED,
    );

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/rejection`,
      { reason: 'El CAE no corresponde al comercio' },
    );

    expect(response.status).toBe(201);
    const verification = await findVerification(expenseId);
    expect(verification).toMatchObject({
      reviewOutcome: 'REJECTED',
      rejectionReason: 'El CAE no corresponde al comercio',
    });
    expect(reviewsByCode(verification)).toMatchObject({
      S05: 'CONFIRMED',
      S08: 'CONFIRMED',
    });
    expect((await findReport()).total.toFixed(2)).toBe('15400.50');
  });

  it('D44: a rejected expense stays active so its fiscal key keeps blocking duplicates', async () => {
    const expenseId = await createAlert();

    await post(accountantToken, `/receipt-alerts/${expenseId}/rejection`, {
      reason: 'Comprobante adulterado',
    });

    const expense = await client.expense.findUniqueOrThrow({
      where: { id: expenseId },
    });
    expect(expense.active).toBe(true);
  });

  it('RN16: the employee reads the rejection reason on the expense', async () => {
    const expenseId = await createAlert();
    await post(accountantToken, `/receipt-alerts/${expenseId}/rejection`, {
      reason: 'Comprobante adulterado',
    });

    const response = await request(app.getHttpServer())
      .get(`/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${travelerToken}`);

    expect(response.body.verification).toMatchObject({
      reviewOutcome: 'rechazado',
      rejectionReason: 'Comprobante adulterado',
    });
  });

  it('RN16: rejecting without a reason is refused', async () => {
    const expenseId = await createAlert();

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/rejection`,
      { reason: '' },
    );

    expect(response.status).toBe(400);
  });

  it('RN16: the database refuses a rejection without reason', async () => {
    const expenseId = await createAlert();

    const update = client.receiptVerification.update({
      where: { expenseId },
      data: { reviewOutcome: 'REJECTED' },
    });

    await expect(update).rejects.toThrow();
  });

  it('6b: asking the employee leaves the alert pending and the report observada', async () => {
    const expenseId = await createAlert();

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/information-request`,
      { message: 'Mandá una foto con el CAE visible' },
    );

    expect(response.status).toBe(201);
    expect((await findVerification(expenseId)).reviewStatus).toBe('PENDING');
    expect(await findReport()).toMatchObject({
      status: 'OBSERVED',
      remark: 'Mandá una foto con el CAE visible',
    });
  });

  it('an approved report has frozen totals: its alerts cannot be resolved', async () => {
    const expenseId = await createAlert();
    await client.expenseReport.update({
      where: { id: expenseReportId },
      // D45: an approved report always names its approver.
      data: {
        status: 'APPROVED',
        approverEmployeeNumber: ACCOUNTANT_NUMBER,
        approvedAt: new Date(),
      },
    });

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/rejection`,
      { reason: 'Comprobante adulterado' },
    );

    expect(response.status).toBe(409);
  });

  it('a receipt the engine did not send to alert cannot be resolved', async () => {
    const expenseId = await createExpense('rendiciones/1/sin-alerta.jpg');

    const response = await post(
      accountantToken,
      `/receipt-alerts/${expenseId}/rejection`,
      { reason: 'Comprobante adulterado' },
    );

    expect(response.status).toBe(404);
  });

  it('RN07: an employee without the Contaduría role cannot resolve alerts', async () => {
    const expenseId = await createAlert();

    const response = await post(
      travelerToken,
      `/receipt-alerts/${expenseId}/rejection`,
      { reason: 'Comprobante adulterado' },
    );

    expect(response.status).toBe(403);
  });
});
