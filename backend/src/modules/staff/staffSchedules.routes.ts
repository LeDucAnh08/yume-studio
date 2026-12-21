import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  calendar,
  getCustomerSchedule,
  getSchedule,
  getScheduleContract,
  getSchedules,
  postSchedule,
  putSchedule,
  removeSchedule,
} from './staffSchedules.controller';

/** Khởi tạo router quản lý lịch chụp và lịch cá nhân của thợ chụp. */
export function scheduleRoutes() {
  const schedules = Router();
  schedules.use(sqlProtect);
  schedules.get('/mine/calendar', roles(3), calendar(true));
  schedules.get('/photographer/:photographerId/calendar', roles(1, 7), calendar(false));
  schedules.get('/', roles(1, 3, 7), getSchedules);
  schedules.get('/customer/:customer', roles(1, 3, 7), getCustomerSchedule);
  schedules.get('/:id/contract', roles(1, 7), getScheduleContract);
  schedules.get('/:id', roles(1, 3, 7), getSchedule);
  schedules.post('/', roles(1), postSchedule);
  schedules.put('/:id', roles(1, 7), putSchedule);
  schedules.delete('/:id', roles(1), removeSchedule);
  return schedules;
}
