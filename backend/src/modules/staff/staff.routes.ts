import { classStudentRoutes } from './staffData.routes';
import { financeRoutes } from './staffFinance.routes';
import { scheduleRoutes } from './staffSchedules.routes';

/** Khởi tạo và trả về tập hợp router quản lý dữ liệu lớp, tài chính và lịch chụp. */
export function staffRoutes() {
  return { ...classStudentRoutes(), ...financeRoutes(), schedules: scheduleRoutes() };
}
