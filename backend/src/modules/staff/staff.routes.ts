import { classStudentRoutes } from './staffData.routes';
import { financeRoutes } from './staffFinance.routes';
import { scheduleRoutes } from './staffSchedules.routes';

export function staffRoutes() {
  return { ...classStudentRoutes(), ...financeRoutes(), schedules: scheduleRoutes() };
}
