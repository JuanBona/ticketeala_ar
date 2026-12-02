// UC-08 steps 1 to 4, 2a and 4a (API side): the main dashboard with filters and scope (RN23, RN24, D46).
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Role } from '../src/auth/role.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  ExpenseCategory,
  ExpenseReportStatus,
  ExpenseVerificationStatus,
  TravelRequestStatus,
} from '../src/generated/prisma/enums.js';
import {
  createAuthTestApp,
  createSyntheticEmployee,
  currentCode,
  enrollSecondFactor,
  SYNTHETIC_PASSWORD,
} from './auth-test-app.js';
import { createTestClient, truncateAllTables } from './test-database.js';

const TOURISM_TRAVELER = 5501;
const QUALITY_TRAVELER = 5502;
const MANAGER_NUMBER = 5503;
const AREA_HEAD_NUMBER = 5504;
const PLAIN_EMPLOYEE_NUMBER = 5505;
const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };

describe('UC-08 main dashboard', () => {
  let client: PrismaClient;
  let app: INestApplication;
  let managerToken: string;
  let areaHeadToken: string;
  let employeeToken: string;
  let tourismAreaId: number;
  let qualityAreaId: number;

  beforeAll(() => {
    client = createTestClient();
  });

  beforeEach(async () => {
    await truncateAllTables(client);
    app = await createAuthTestApp(client);
    await createSyntheticEmployee(client, {
      employeeNumber: TOURISM_TRAVELER,
      roles: ['empleado'],
    });
    await createSyntheticEmployee(client, {
      employeeNumber: QUALITY_TRAVELER,
      roles: ['empleado'],
    });
    tourismAreaId = await areaOf(TOURISM_TRAVELER);
    qualityAreaId = await areaOf(QUALITY_TRAVELER);
    managerToken = await passwordLogin(MANAGER_NUMBER, ['gerencia']);
    employeeToken = await passwordLogin(PLAIN_EMPLOYEE_NUMBER, ['empleado']);
    areaHeadToken = await areaHeadLogin();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await client.$disconnect();
  });

  async function areaOf(employeeNumber: number): Promise<number> {
    const employee = await client.employee.findUniqueOrThrow({
      where: { employeeNumber },
    });
    return employee.areaId;
  }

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

  /** An aprobador (RN30: password plus TOTP) who manages the tourism area (2a). */
  async function areaHeadLogin(): Promise<string> {
    const challengeToken = await passwordLogin(AREA_HEAD_NUMBER, ['aprobador']);
    await client.area.update({
      where: { id: tourismAreaId },
      data: { managerEmployeeNumber: AREA_HEAD_NUMBER },
    });
    const secret = await enrollSecondFactor(client, AREA_HEAD_NUMBER);
    const verified = await request(app.getHttpServer())
      .post('/auth/totp/verify')
      .send({ challengeToken, code: await currentCode(secret) });
    return verified.body.accessToken;
  }

  interface ApprovedTrip {
    employeeNumber: number;
    amount: string;
    approvedAt: string;
    overCap?: boolean;
  }

  /** A synthetic approved trip with one verified meal expense and its report approved at `approvedAt`. */
  async function createApprovedTrip(trip: ApprovedTrip): Promise<void> {
    const employee = await client.employee.findUniqueOrThrow({
      where: { employeeNumber: trip.employeeNumber },
    });
    const destination = await client.destination.create({
      data: { city: 'Córdoba', country: 'Argentina' },
    });
    const policy = await client.expensePolicy.create({
      data: {
        categoryId: employee.categoryId,
        destinationId: destination.id,
        amountCap: '250000.00',
        version: 1,
        authorEmployeeNumber: trip.employeeNumber,
      },
    });
    const travelRequest = await client.travelRequest.create({
      data: {
        employeeNumber: trip.employeeNumber,
        destinationId: destination.id,
        policyId: policy.id,
        status: TravelRequestStatus.APPROVED,
        requestedAt: new Date(trip.approvedAt),
        startDate: new Date('2026-11-10'),
        endDate: new Date('2026-11-12'),
        overCapJustification: trip.overCap ? 'Única tarifa disponible' : null,
      },
    });
    await client.expenseReport.create({
      data: {
        travelRequestId: travelRequest.id,
        status: ExpenseReportStatus.APPROVED,
        submittedOn: new Date('2026-11-15'),
        approvedAt: new Date(trip.approvedAt),
        approverEmployeeNumber: MANAGER_NUMBER,
        expenses: {
          create: {
            category: ExpenseCategory.MEALS,
            issuedOn: new Date('2026-11-11'),
            amount: trip.amount,
            verificationStatus: ExpenseVerificationStatus.VERIFIED,
          },
        },
      },
    });
  }

  function getDashboard(token: string, query: Record<string, string | number>) {
    return request(app.getHttpServer())
      .get('/dashboards/main')
      .query(query)
      .set('Authorization', `Bearer ${token}`);
  }

  it('shows management the spend of the whole Mutual by area', async () => {
    await createApprovedTrip({
      employeeNumber: TOURISM_TRAVELER,
      amount: '1000.00',
      approvedAt: '2026-11-20T15:00:00Z',
    });
    await createApprovedTrip({
      employeeNumber: QUALITY_TRAVELER,
      amount: '3000.00',
      approvedAt: '2026-11-21T15:00:00Z',
      overCap: true,
    });

    const response = await getDashboard(managerToken, NOVEMBER);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ...NOVEMBER,
      hasData: true,
      totalSpend: '4000.00',
      policyDeviations: 1,
      averageReportDays: 3,
    });
    expect(
      response.body.spendByArea.map((area: { areaId: number }) => area.areaId),
    ).toEqual([qualityAreaId, tourismAreaId]);
  });

  it('compares with the previous period of the same length', async () => {
    await createApprovedTrip({
      employeeNumber: TOURISM_TRAVELER,
      amount: '1500.00',
      approvedAt: '2026-11-20T15:00:00Z',
    });
    await createApprovedTrip({
      employeeNumber: TOURISM_TRAVELER,
      amount: '1000.00',
      approvedAt: '2026-10-20T15:00:00Z',
    });

    const response = await getDashboard(managerToken, NOVEMBER);

    expect(response.body).toMatchObject({
      previousTotalSpend: '1000.00',
      spendVariationPercent: 50,
    });
  });

  it('counts a report approved late at night in Argentina on that day', async () => {
    // 2026-12-01 01:00 UTC is still 30 November at 22:00 in Argentina.
    await createApprovedTrip({
      employeeNumber: TOURISM_TRAVELER,
      amount: '700.00',
      approvedAt: '2026-12-01T01:00:00Z',
    });

    const response = await getDashboard(managerToken, NOVEMBER);

    expect(response.body.totalSpend).toBe('700.00');
  });

  it('shows an area head only their area (2a)', async () => {
    await createApprovedTrip({
      employeeNumber: TOURISM_TRAVELER,
      amount: '1000.00',
      approvedAt: '2026-11-20T15:00:00Z',
    });
    await createApprovedTrip({
      employeeNumber: QUALITY_TRAVELER,
      amount: '3000.00',
      approvedAt: '2026-11-21T15:00:00Z',
    });

    const response = await getDashboard(areaHeadToken, NOVEMBER);

    expect(response.body.totalSpend).toBe('1000.00');
  });

  it('forbids an area head from asking for another area (RN23)', async () => {
    const response = await getDashboard(areaHeadToken, {
      ...NOVEMBER,
      areaId: qualityAreaId,
    });

    expect(response.status).toBe(403);
  });

  it('filters by expense type', async () => {
    await createApprovedTrip({
      employeeNumber: TOURISM_TRAVELER,
      amount: '1000.00',
      approvedAt: '2026-11-20T15:00:00Z',
    });

    const response = await getDashboard(managerToken, {
      ...NOVEMBER,
      expenseType: 'alojamiento',
    });

    expect(response.body.totalSpend).toBe('0.00');
  });

  it('says there is no data and keeps the filters (4a)', async () => {
    const response = await getDashboard(managerToken, {
      ...NOVEMBER,
      areaId: qualityAreaId,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ...NOVEMBER,
      hasData: false,
      totalSpend: '0.00',
    });
  });

  it('rejects a period that ends before it starts', async () => {
    const response = await getDashboard(managerToken, {
      from: '2026-11-20',
      to: '2026-11-10',
    });

    expect(response.status).toBe(400);
  });

  it('does not show dashboards to a plain employee', async () => {
    const response = await getDashboard(employeeToken, NOVEMBER);

    expect(response.status).toBe(403);
  });
});
