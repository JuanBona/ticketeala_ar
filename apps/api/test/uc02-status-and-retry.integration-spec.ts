// UC-02 steps 4 to 9 and 4a (API side): the employee sees the verification of a receipt and retakes a rejected photo (D21, D25).
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Role } from '../src/auth/role.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  ExpenseReportStatus,
  ExpenseVerificationStatus,
  TravelRequestStatus,
} from '../src/generated/prisma/enums.js';
import { IMAGE_REJECTED_MESSAGE } from '../src/rendiciones/expense-status-rules.js';
import { ReceiptImageStore } from '../src/rendiciones/receipt-image-store.js';
import { VerifyQueue } from '../src/rendiciones/verify-queue.js';
import type { VerifyRequest } from '../src/rendiciones/verify-request-rules.js';
import {
  createAuthTestApp,
  createSyntheticEmployee,
  SYNTHETIC_PASSWORD,
} from './auth-test-app.js';
import {
  createSignalParameters,
  createTestClient,
  truncateAllTables,
} from './test-database.js';

const OWNER_NUMBER = 3101;
const OTHER_EMPLOYEE_NUMBER = 3102;
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const NEW_JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x11]);
const MISSING_EXPENSE_ID = 999999;

/** Stands in for SeaweedFS: keeps the photos in memory and signs fake links. */
class InMemoryImageStore {
  readonly saved = new Map<string, Buffer>();

  async save(key: string, body: Buffer): Promise<void> {
    this.saved.set(key, body);
  }

  async signedUrl(key: string): Promise<string> {
    return `https://almacenamiento.sintetico/${key}?firma=sintetica`;
  }
}

/** Stands in for Redis: keeps the published jobs. */
class FakeVerifyQueue {
  readonly published: VerifyRequest[] = [];

  async publish(job: VerifyRequest): Promise<string> {
    this.published.push(job);
    return `${this.published.length}-0`;
  }
}

describe('UC-02 receipt status and retake', () => {
  let client: PrismaClient;
  let app: INestApplication;
  let imageStore: InMemoryImageStore;
  let verifyQueue: FakeVerifyQueue;
  let ownerToken: string;
  let otherToken: string;
  let travelRequestId: number;

  beforeAll(() => {
    client = createTestClient();
  });

  beforeEach(async () => {
    await truncateAllTables(client);
    imageStore = new InMemoryImageStore();
    verifyQueue = new FakeVerifyQueue();
    app = await createAuthTestApp(client, [
      { provide: ReceiptImageStore, useValue: imageStore },
      { provide: VerifyQueue, useValue: verifyQueue },
    ]);
    ownerToken = await loginAs(OWNER_NUMBER, ['empleado']);
    otherToken = await loginAs(OTHER_EMPLOYEE_NUMBER, ['empleado']);
    await createParameterVersionOne();
    travelRequestId = await createApprovedTravelRequest();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await client.$disconnect();
  });

  async function loginAs(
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
    return login.body.accessToken;
  }

  async function createParameterVersionOne(): Promise<void> {
    await client.parameterVersion.create({
      data: {
        number: 1,
        reason: 'Versión sintética',
        approvedByEmployeeNumber: OWNER_NUMBER,
        acceptanceThreshold: 80,
        alertThreshold: 50,
        maximumImageAttempts: 3,
        maximumQueueRetries: 3,
      },
    });
    await createSignalParameters(client, 1);
  }

  /** A synthetic approved request of the owner, written directly: UC-01 has its own tests. */
  async function createApprovedTravelRequest(): Promise<number> {
    const owner = await client.employee.findUniqueOrThrow({
      where: { employeeNumber: OWNER_NUMBER },
    });
    const destination = await client.destination.create({
      data: { city: 'Córdoba', country: 'Argentina' },
    });
    const policy = await client.expensePolicy.create({
      data: {
        categoryId: owner.categoryId,
        destinationId: destination.id,
        amountCap: '250000.00',
        version: 1,
        authorEmployeeNumber: OWNER_NUMBER,
      },
    });
    const created = await client.travelRequest.create({
      data: {
        employeeNumber: OWNER_NUMBER,
        destinationId: destination.id,
        policyId: policy.id,
        status: TravelRequestStatus.APPROVED,
        startDate: new Date('2026-11-10'),
        endDate: new Date('2026-11-12'),
      },
    });
    return created.id;
  }

  /** Uploads one receipt through POST /expenses and returns its expense id. */
  async function uploadReceipt(): Promise<number> {
    const response = await request(app.getHttpServer())
      .post('/expenses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('travelRequestId', String(travelRequestId))
      .field('expenseType', 'comida')
      .attach('image', JPEG_BYTES, {
        filename: 'comprobante.jpg',
        contentType: 'image/jpeg',
      });
    return response.body.expenseId;
  }

  /** What the result consumer leaves after an "imagen_rechazada" (D21, D25). */
  async function markImageRejected(
    expenseId: number,
    imageAttempts: number,
  ): Promise<void> {
    await client.expense.update({
      where: { id: expenseId },
      data: {
        verificationStatus: ExpenseVerificationStatus.IMAGE_REJECTED,
        imageAttempts,
      },
    });
  }

  /** What the result consumer leaves after a "verificado" with decision aceptado. */
  async function markVerified(expenseId: number): Promise<void> {
    await client.expense.update({
      where: { id: expenseId },
      data: {
        verificationStatus: ExpenseVerificationStatus.VERIFIED,
        amount: '15400.50',
      },
    });
    const signal = await client.signalParameter.findFirstOrThrow({
      where: { version: 1, code: 'S01' },
    });
    await client.receiptVerification.create({
      data: {
        expenseId,
        parameterVersion: 1,
        imageQuality: '72.00',
        score: 86,
        decision: 'ACCEPTED',
        signals: {
          create: [{ parameterId: signal.id, result: 'OK', detail: 'Nítida' }],
        },
      },
    });
  }

  function findStatus(expenseId: number, token = ownerToken) {
    return request(app.getHttpServer())
      .get(`/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${token}`);
  }

  function replaceImage(expenseId: number, token = ownerToken) {
    return request(app.getHttpServer())
      .post(`/expenses/${expenseId}/image`)
      .set('Authorization', `Bearer ${token}`)
      .attach('image', NEW_JPEG_BYTES, {
        filename: 'comprobante-2.jpg',
        contentType: 'image/jpeg',
      });
  }

  it('UC-02 step 4: shows a just-uploaded receipt as pendiente with a signed photo link', async () => {
    const expenseId = await uploadReceipt();

    const response = await findStatus(expenseId);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      expenseId,
      verificationStatus: 'pendiente',
      imageAttempts: 0,
      fields: null,
      verification: null,
    });
    expect(response.body.imageUrl).toContain('firma=sintetica');
  });

  it('UC-02 step 9: shows the read fields, score and signals of a verified receipt', async () => {
    const expenseId = await uploadReceipt();
    await markVerified(expenseId);

    const response = await findStatus(expenseId);

    expect(response.body.fields.amount).toBe('15400.50');
    expect(response.body.verification).toMatchObject({
      score: 86,
      decision: 'aceptado',
      signals: [{ code: 'S01', result: 'ok', detail: 'Nítida' }],
    });
  });

  it('UC-02 4a: tells the employee to retake a rejected photo', async () => {
    const expenseId = await uploadReceipt();
    await markImageRejected(expenseId, 1);

    const response = await findStatus(expenseId);

    expect(response.body.verificationStatus).toBe('imagen_rechazada');
    expect(response.body.rejectionMessage).toBe(IMAGE_REJECTED_MESSAGE);
  });

  it('does not show an expense of another employee', async () => {
    const expenseId = await uploadReceipt();

    const response = await findStatus(expenseId, otherToken);

    expect(response.status).toBe(403);
  });

  it('answers 404 for an expense that does not exist', async () => {
    const response = await findStatus(MISSING_EXPENSE_ID);

    expect(response.status).toBe(404);
  });

  it('UC-02 4a: stores the new photo and puts the same expense back to pendiente', async () => {
    const expenseId = await uploadReceipt();
    await markImageRejected(expenseId, 1);

    const response = await replaceImage(expenseId);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      expenseId,
      verificationStatus: 'pendiente',
      imageAttempts: 1,
    });
    const expense = await client.expense.findUniqueOrThrow({
      where: { id: expenseId },
    });
    expect(expense.verificationStatus).toBe('PENDING');
    expect(imageStore.saved.get(expense.receiptUrl!)).toEqual(NEW_JPEG_BYTES);
  });

  it('D21: queues the retake with the next attempt number and a new job', async () => {
    const expenseId = await uploadReceipt();
    await markImageRejected(expenseId, 2);

    await replaceImage(expenseId);

    const [firstJob, retakeJob] = verifyQueue.published;
    expect(retakeJob.intento).toBe(3);
    expect(retakeJob.job_id).not.toBe(firstJob.job_id);
    const expense = await client.expense.findUniqueOrThrow({
      where: { id: expenseId },
    });
    expect(expense.verificationJobId).toBe(retakeJob.job_id);
    expect(retakeJob.imagen.clave).toBe(expense.receiptUrl);
  });

  it('UC-02 4a: refuses a new photo when the first one was not rejected', async () => {
    const expenseId = await uploadReceipt();

    const response = await replaceImage(expenseId);

    expect(response.status).toBe(409);
    expect(response.body.message).toContain('pendiente');
  });

  it('refuses a new photo for an expense of another employee', async () => {
    const expenseId = await uploadReceipt();
    await markImageRejected(expenseId, 1);

    const response = await replaceImage(expenseId, otherToken);

    expect(response.status).toBe(403);
  });

  it('refuses a new photo once the report was submitted', async () => {
    const expenseId = await uploadReceipt();
    await markImageRejected(expenseId, 1);
    await client.expenseReport.updateMany({
      data: { status: ExpenseReportStatus.SUBMITTED },
    });

    const response = await replaceImage(expenseId);

    expect(response.status).toBe(409);
  });
});
