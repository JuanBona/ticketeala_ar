// HTTP endpoints of UC-08: management dashboards (read only).
import { Controller, Get, Query } from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CurrentEmployee, Roles } from '../auth/decorators.js';
import { DashboardFilters, MainDashboard } from './dto/main-dashboard.dto.js';
import { MainDashboardService } from './main-dashboard.service.js';

@Controller('dashboards')
export class DashboardsController {
  constructor(private readonly mainDashboard: MainDashboardService) {}

  // RN23: aprobador only passes if it heads an area (2a); the service checks it.
  @Roles('gerencia', 'contaduria', 'aprobador')
  @ApiForbiddenResponse({
    description:
      'No es jefe de área, o pidió un área que no está a su cargo (RN23).',
  })
  @Get('main')
  findMain(
    @CurrentEmployee() viewer: AuthenticatedEmployee,
    @Query() filters: DashboardFilters,
  ): Promise<MainDashboard> {
    return this.mainDashboard.build(viewer, filters);
  }
}
