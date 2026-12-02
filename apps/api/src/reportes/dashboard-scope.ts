// Pure rules of who sees which areas in the dashboards (UC-08 2a, RN23).
import type { Role } from '../auth/role.js';

/** RN23: these roles see the whole Mutual. */
const WHOLE_MUTUAL_ROLES: readonly Role[] = ['gerencia', 'contaduria'];

/** null means every area; a list restricts the data to those areas. */
export type AreaScope = number[] | null;

export class DashboardScopeError extends Error {}

export interface Viewer {
  employeeNumber: number;
  roles: Role[];
  /** Areas whose manager (`area.legajo_gerente`) is the viewer. */
  managedAreaIds: number[];
}

/** RN23, 2a: whole Mutual for management and accounting, own areas for an area head, nothing otherwise. */
export function resolveAreaScope(
  viewer: Viewer,
  requestedAreaId?: number,
): AreaScope {
  if (viewer.roles.some((role) => WHOLE_MUTUAL_ROLES.includes(role))) {
    return requestedAreaId ? [requestedAreaId] : null;
  }
  if (viewer.managedAreaIds.length === 0) {
    throw new DashboardScopeError(
      `El empleado ${viewer.employeeNumber} no es jefe de ningún área: no tiene tableros`,
    );
  }
  if (requestedAreaId === undefined) {
    return viewer.managedAreaIds;
  }
  if (!viewer.managedAreaIds.includes(requestedAreaId)) {
    throw new DashboardScopeError(
      `El área ${requestedAreaId} no está a cargo del empleado ${viewer.employeeNumber}`,
    );
  }
  return [requestedAreaId];
}
