// Tests of the dashboard scope rules (UC-08 2a, RN23).
import {
  DashboardScopeError,
  resolveAreaScope,
  type Viewer,
} from './dashboard-scope.js';

function viewer(overrides: Partial<Viewer>): Viewer {
  return {
    employeeNumber: 1006,
    roles: ['empleado'],
    managedAreaIds: [],
    ...overrides,
  };
}

describe('resolveAreaScope (RN23, 2a)', () => {
  it('lets management see the whole Mutual', () => {
    expect(resolveAreaScope(viewer({ roles: ['gerencia'] }))).toBeNull();
  });

  it('lets management narrow to one area', () => {
    expect(resolveAreaScope(viewer({ roles: ['contaduria'] }), 3)).toEqual([3]);
  });

  it('limits an area head to the areas they manage', () => {
    const head = viewer({ roles: ['aprobador'], managedAreaIds: [2, 5] });

    expect(resolveAreaScope(head)).toEqual([2, 5]);
  });

  it('refuses an area head asking for another area', () => {
    const head = viewer({ roles: ['aprobador'], managedAreaIds: [2] });

    expect(() => resolveAreaScope(head, 9)).toThrow(DashboardScopeError);
  });

  it('refuses a viewer who heads no area', () => {
    expect(() => resolveAreaScope(viewer({ roles: ['aprobador'] }))).toThrow(
      DashboardScopeError,
    );
  });
});
