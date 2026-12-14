import type { ClassPipelineStage } from '../types';

export const CLASS_PIPELINE_STEPS: Array<{
  key: ClassPipelineStage;
  order: number;
  label: string;
}> = [
  { key: 'not_started', order: 1, label: 'Chưa làm việc' },
  { key: 'contacting', order: 2, label: 'Bắt đầu liên hệ' },
  { key: 'contacted', order: 3, label: 'Đã liên hệ' },
  { key: 'deposited', order: 4, label: 'Đã cọc' },
  { key: 'not_shot', order: 5, label: 'Chưa chụp' },
  { key: 'shot', order: 6, label: 'Đã chụp' },
  { key: 'printing_pending', order: 7, label: 'Chưa trả ảnh in' },
  { key: 'completed', order: 8, label: 'Hoàn thành' },
];

export const CLASS_PIPELINE_LABELS: Record<ClassPipelineStage, string> = {
  not_started: 'Chưa làm việc',
  contacting: 'Bắt đầu liên hệ',
  contacted: 'Đã liên hệ',
  deposited: 'Đã cọc',
  not_shot: 'Chưa chụp',
  shot: 'Đã chụp',
  printing_pending: 'Chưa trả ảnh in',
  completed: 'Hoàn thành',
  lost: 'Không chốt',
  deposit_cancelled: 'Lớp huỷ cọc',
};

export const CLASS_NEXT_STAGE: Partial<Record<ClassPipelineStage, ClassPipelineStage>> = {
  not_started: 'contacting',
  contacting: 'contacted',
  contacted: 'deposited',
  deposited: 'not_shot',
  not_shot: 'shot',
  shot: 'printing_pending',
  printing_pending: 'completed',
};

export const CLASS_PRE_DEPOSIT_STAGES: ReadonlySet<ClassPipelineStage> = new Set([
  'not_started',
  'contacting',
  'contacted',
]);

export const CLASS_POST_DEPOSIT_STAGES: ReadonlySet<ClassPipelineStage> = new Set([
  'deposited',
  'not_shot',
  'shot',
  'printing_pending',
  'completed',
]);

export const CLASS_DEPOSIT_CANCELLABLE_STAGES: ReadonlySet<ClassPipelineStage> = new Set([
  'deposited',
  'not_shot',
]);

export const CLASS_AFTER_SHOOT_STAGES: ReadonlySet<ClassPipelineStage> = new Set([
  'shot',
  'printing_pending',
  'completed',
]);

export const CONTRACT_ELIGIBLE_STAGES: ReadonlySet<ClassPipelineStage> = new Set([
  'deposited',
  'not_shot',
  'shot',
  'printing_pending',
  'completed',
]);
