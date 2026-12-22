import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  getClass,
  getClasses,
  getClassFeedbackLink,
  getClassPublicLink,
  getClassStudents,
  getStudent,
  getStudents,
  postClass,
  postClassContract,
  postClassFolder,
  postClassNote,
  postClassStage,
  postStudent,
  putClass,
  putOrDeleteStudent,
  removeClass,
} from './staffData.controller';

/** Khởi tạo router quản lý hồ sơ lớp học và học sinh. */
export function classStudentRoutes() {
  const customers = Router(),
    students = Router();
  customers.use(sqlProtect, roles(1, 7));
  students.use(sqlProtect, roles(1));

  customers.get('/', getClasses);
  customers.get('/:id/students', getClassStudents);
  customers.get('/:id/public-link', getClassPublicLink);
  customers.get('/:id/feedback-link', getClassFeedbackLink);
  customers.get('/:id', getClass);
  customers.post('/', postClass);
  customers.put('/:id', putClass);
  customers.post('/:id/stage', postClassStage);
  customers.post('/:id/notes', postClassNote);
  customers.post('/:id/folder', postClassFolder);
  customers.post('/:id/contract', postClassContract);
  customers.delete('/:id', removeClass);

  students.get('/', getStudents);
  students.get('/:id', getStudent);
  students.post('/', postStudent);
  students.put('/:id', putOrDeleteStudent('put'));
  students.delete('/:id', putOrDeleteStudent('delete'));

  return { customers, students };
}
