// Management dashboards module (UC-08): reads other modules' tables, never writes (D46).
import { Module } from '@nestjs/common';
import { DashboardQueries } from './dashboard-queries.js';
import { DashboardsController } from './dashboards.controller.js';
import { MainDashboardService } from './main-dashboard.service.js';

@Module({
  controllers: [DashboardsController],
  providers: [DashboardQueries, MainDashboardService],
})
export class DashboardsModule {}
