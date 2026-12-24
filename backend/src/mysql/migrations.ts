import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { json, readJson, type SqlUnit } from './database';

// SQL migrations intentionally contain plain SQL, no DELIMITER/procedures.
// Split only outside quoted strings/comments; never enable multipleStatements.
/** Tách tệp SQL thuần thành danh sách từng câu lệnh độc lập ngoài chuỗi và chú thích. */
export function splitSql(source: string): string[] {
  const result: string[] = [];
  let statement = '',
    quote = '',
    lineComment = false,
    blockComment = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i],
      next = source[i + 1];
    if (lineComment) {
      if (c === '\n') {
        lineComment = false;
        statement += '\n';
      }
      continue;
    }
    if (blockComment) {
      if (c === '*' && next === '/') {
        blockComment = false;
        i++;
        statement += ' ';
      }
      continue;
    }
    if (quote) {
      statement += c;
      if (c === '\\') {
        if (next !== undefined) statement += source[++i];
      } else if (c === quote) {
        if (next === quote) statement += source[++i];
        else quote = '';
      }
      continue;
    }
    if ((c === '-' && next === '-' && /\s/.test(source[i + 2] || '')) || c === '#') {
      lineComment = true;
      if (c === '-') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      blockComment = true;
      i++;
      continue;
    }
    if (["'", '"', '`'].includes(c)) {
      quote = c;
      statement += c;
      continue;
    }
    if (c === ';') {
      if (statement.trim()) result.push(statement.trim());
      statement = '';
      continue;
    }
    statement += c;
  }
  if (quote || blockComment) throw new Error('Unterminated SQL quote or comment');
  if (statement.trim()) result.push(statement.trim());
  return result;
}
/** Đọc file SQL migration trong `docs/database/mysql`, tính SHA-256 và tách thành danh sách câu lệnh. */
export function migrationSource(
  name:
    | '001-initial-schema.sql'
    | '002-source-compatibility.sql'
    | '003-sale-proposals.sql'
    | '004-print-orders.sql'
    | '005-class-crm-contracts.sql'
    | '006-class-feedback-token.sql'
    | '007-costume-compensation-price.sql'
    | '008-class-deposit-package.sql'
    | '009-feedback-public-gallery.sql'
    | '004-service-email.sql'
    | '005-order-state-email.sql',
) {
  const file = path.resolve(__dirname, '../../../docs/database/mysql', name);
  const text = fs.readFileSync(file, 'utf8');
  return {
    name,
    text,
    sha256: createHash('sha256').update(text).digest('hex'),
    statements: splitSql(text),
  };
}

/** Chạy migration bổ sung schema email (`004`, `005`), kiểm tra checksum và lưu trạng thái vào `seed_markers`. */
export async function upgradeEmailSchema(unit: SqlUnit) {
  for (const [name, key] of [
    ['004-service-email.sql', 'codex:mysql:schema:004'],
    ['005-order-state-email.sql', 'codex:mysql:schema:005'],
  ] as const) {
    const source = migrationSource(name);
    const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
    if (found) {
      const saved = readJson<any>(found.payload, {});
      if (saved.sha256 !== source.sha256) throw new Error('Email migration checksum differs');
      if (saved.status === 'complete') continue;
    }
    // One atomic ALTER; safe to repeat if the process stopped before recording its receipt.
    for (const statement of source.statements) await unit.connection.query(statement);
    await unit.execute(
      'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
      [key, json({ sha256: source.sha256, status: 'complete' })],
    );
  }
}

/** Áp dụng migration bổ sung bảng và cột cho luồng đề xuất Sale (003). */
export async function upgradeSaleSchema(unit: SqlUnit) {
  const source = migrationSource('003-sale-proposals.sql');
  const key = 'codex:mysql:schema:003';
  const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256) throw new Error('Sale migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  for (const statement of source.statements) await unit.connection.query(statement);
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Áp dụng migration bổ sung bảng danh mục và đơn đặt in ấn (004). */
export async function upgradePrintSchema(unit: SqlUnit) {
  const source = migrationSource('004-print-orders.sql');
  // Email already uses receipt 004 on the configured database. Keep that receipt
  // and also recognize databases which applied the original print migration.
  const key = 'codex:mysql:schema:004-print-orders';
  let found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (!found) {
    const legacy = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [
      'codex:mysql:schema:004',
    ]);
    if (legacy && readJson<any>(legacy.payload, {}).sha256 === source.sha256) found = legacy;
  }
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256) throw new Error('Print migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  for (const statement of source.statements) await unit.connection.query(statement);
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Áp dụng migration bổ sung thông tin hợp đồng và CRM lớp học (005). */
export async function upgradeClassCrmSchema(unit: SqlUnit) {
  const source = migrationSource('005-class-crm-contracts.sql');
  const key = 'codex:mysql:schema:005-class-crm';
  const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256) throw new Error('Class CRM migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  for (const statement of source.statements) await unit.connection.query(statement);
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Áp dụng migration bổ sung token phản hồi công khai cho lớp học (006). */
export async function upgradeClassFeedbackSchema(unit: SqlUnit) {
  const source = migrationSource('006-class-feedback-token.sql');
  const key = 'codex:mysql:schema:006-class-feedback';
  const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256)
      throw new Error('Class feedback migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  for (const statement of source.statements) await unit.connection.query(statement);
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Áp dụng migration bổ sung cột giá đền bù cho trang phục nếu chưa tồn tại (007). */
export async function upgradeCostumeCompensationSchema(unit: SqlUnit) {
  const source = migrationSource('007-costume-compensation-price.sql');
  const key = 'codex:mysql:schema:007-costume-compensation';
  const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256)
      throw new Error('Costume compensation migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  const existingColumn = await unit.one(
    "SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='costumes' AND column_name='compensation_price'",
  );
  if (!existingColumn) {
    for (const statement of source.statements) await unit.connection.query(statement);
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Áp dụng migration bổ sung thông tin gói và đặt cọc cho lớp học (008). */
export async function upgradeClassDepositPackageSchema(unit: SqlUnit) {
  const source = migrationSource('008-class-deposit-package.sql');
  const key = 'codex:mysql:schema:008-class-deposit-package';
  const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256)
      throw new Error('Class deposit package migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  for (const statement of source.statements) await unit.connection.query(statement);
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Áp dụng migration thêm target, ảnh và trạng thái xuất bản cho feedback công khai. */
export async function upgradeFeedbackPublicGallerySchema(unit: SqlUnit) {
  const source = migrationSource('009-feedback-public-gallery.sql');
  const key = 'codex:mysql:schema:009-feedback-public-gallery';
  const found = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (found) {
    const saved = readJson<any>(found.payload, {});
    if (saved.sha256 !== source.sha256)
      throw new Error('Feedback public gallery migration checksum differs');
    if (saved.status === 'complete') return;
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)',
    [key, json({ sha256: source.sha256, status: 'started' })],
  );
  const columns: Array<[string, string]> = [
    ['target_type', 'VARCHAR(20) NULL'],
    ['target_id', 'VARCHAR(64) NULL'],
    ['target_name', 'VARCHAR(255) NULL'],
    ['image_url', 'TEXT NULL'],
    ['is_published', 'BOOLEAN NOT NULL DEFAULT FALSE'],
    ['display_order', 'INT NOT NULL DEFAULT 0'],
  ];
  for (const [name, definition] of columns) {
    const existing = await unit.one(
      'SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
      ['feedback', name],
    );
    if (!existing)
      await unit.connection.query(`ALTER TABLE feedback ADD COLUMN ${name} ${definition}`);
  }
  await unit.execute(
    'INSERT INTO seed_markers(marker_key,payload,completed_at) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),completed_at=VALUES(completed_at)',
    [key, json({ sha256: source.sha256, status: 'complete' })],
  );
}
/** Thống kê số bảng, foreign key, ràng buộc `CHECK` và generated column của schema hiện tại. */
export async function schemaFacts(unit: SqlUnit) {
  const counts = await unit.one<{
    tables: number;
    foreign_keys: number;
    checks: number;
    generated_columns: number;
  }>(`SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()) AS tables,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND constraint_type='FOREIGN KEY') AS foreign_keys,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND constraint_type='CHECK' AND enforced='YES') AS checks,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND generation_expression<>'') AS generated_columns`);
  return counts!;
}
/** Khởi tạo toàn bộ schema MySQL từ đầu trên cơ sở dữ liệu trống và kiểm tra thông số. */
export async function applyFreshSchema(unit: SqlUnit) {
  const existing = await unit.rows(
    'SELECT table_name FROM information_schema.tables WHERE table_schema=DATABASE()',
  );
  if (existing.length)
    throw new Error('Fresh schema requires an empty, explicitly selected database');
  for (const name of ['001-initial-schema.sql', '002-source-compatibility.sql'] as const) {
    const migration = migrationSource(name);
    for (const [index, statement] of migration.statements.entries()) {
      try {
        await unit.connection.query(statement);
      } catch (error) {
        throw new Error(
          `Migration ${name} stopped at statement ${index + 1}; database may be partially migrated. No automatic DROP or replay. SQL code: ${(error as { code?: string }).code || 'unknown'}`,
        );
      }
    }
  }
  const facts = await schemaFacts(unit);
  if (
    Number(facts.tables) !== 57 ||
    Number(facts.foreign_keys) !== 103 ||
    Number(facts.checks) !== 197 ||
    Number(facts.generated_columns) !== 7
  )
    throw new Error('Unexpected schema facts after migration');
  return facts;
}

/** Nâng cấp schema baseline `001` đang trống bằng migration `002-source-compatibility.sql` và ghi tiến trình vào `seed_markers`. */
export async function upgradeEmptyBaseline(unit: SqlUnit) {
  const migration = migrationSource('002-source-compatibility.sql'),
    key = 'codex:mysql:schema:002';
  const marker = await unit.one('SELECT payload FROM seed_markers WHERE marker_key=?', [key]);
  if (marker) {
    const state = readJson<Record<string, any>>(marker.payload, {});
    if (state.sha256 !== migration.sha256)
      throw new Error('Applied migration checksum differs from source');
    if (state.status !== 'complete')
      throw new Error('Interrupted DDL requires schema inspection; no automatic replay');
    return schemaFacts(unit);
  }
  const facts = await schemaFacts(unit),
    business = await unit.one(
      'SELECT (SELECT COUNT(*) FROM users) AS users,(SELECT COUNT(*) FROM orders) AS orders',
    );
  if (Number(business!.users) || Number(business!.orders))
    throw new Error('Baseline upgrade requires the explicitly selected empty business database');
  if (
    Number(facts.tables) !== 57 ||
    Number(facts.foreign_keys) !== 102 ||
    Number(facts.checks) !== 194 ||
    Number(facts.generated_columns) !== 7
  )
    throw new Error('Target does not match the original 001 baseline');
  await unit.execute('INSERT INTO seed_markers (marker_key,payload) VALUES (?,?)', [
    key,
    json({
      sha256: migration.sha256,
      status: 'started',
      startedAt: new Date().toISOString(),
      lastCompletedStatement: 0,
    }),
  ]);
  for (const [index, statement] of migration.statements.entries()) {
    try {
      await unit.connection.query(statement);
      await unit.execute('UPDATE seed_markers SET payload=? WHERE marker_key=?', [
        json({ sha256: migration.sha256, status: 'started', lastCompletedStatement: index + 1 }),
        key,
      ]);
    } catch {
      throw new Error(
        `002 stopped at statement ${index + 1}; inspect target before resuming, no automatic replay`,
      );
    }
  }
  const latest = await schemaFacts(unit);
  if (
    Number(latest.tables) !== 57 ||
    Number(latest.foreign_keys) !== 103 ||
    Number(latest.checks) !== 197 ||
    Number(latest.generated_columns) !== 7
  )
    throw new Error('Compatibility migration schema verification failed');
  await unit.execute(
    'UPDATE seed_markers SET payload=?,completed_at=UTC_TIMESTAMP(3) WHERE marker_key=?',
    [
      json({
        sha256: migration.sha256,
        status: 'complete',
        statements: migration.statements.length,
      }),
      key,
    ],
  );
  return latest;
}
