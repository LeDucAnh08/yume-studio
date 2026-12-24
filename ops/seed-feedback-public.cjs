const path = require('node:path');
require(require.resolve('dotenv', { paths: [path.resolve(__dirname, '../backend')] })).config({
  path: path.resolve(__dirname, '../backend/.env'),
  override: false,
});
const mysql = require(require.resolve('mysql2/promise', {
  paths: [path.resolve(__dirname, '../backend')],
}));

(async () => {
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    ssl: process.env.MYSQL_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  await connection.beginTransaction();
  try {
    const [countRows] = await connection.execute(
      "SELECT COUNT(*) AS total FROM feedback WHERE target_name LIKE 'Demo:%'",
    );
    const before = Number(countRows[0].total);
    if (before < 3) {
      const now = new Date();
      const samples = [
        {
          targetType: 'studio',
          targetName: 'Studio Yume',
          content:
            'Ekip rất chuyên nghiệp, hướng dẫn pose tự nhiên và hỗ trợ khách hàng tận tình từ lúc chuẩn bị đến khi nhận ảnh.',
          rating: 5,
          order: 10,
        },
        {
          targetType: 'concept',
          targetName: 'Gói Cặp đôi',
          content:
            'Ánh sáng và góc chụp đẹp, hai người thoải mái nên bộ ảnh vừa chân thực vừa sang trọng.',
          rating: 5,
          order: 20,
        },
        {
          targetType: 'package',
          targetName: 'Gói Kỷ yếu Trọn gói',
          content:
            'Chụp đúng lịch, phối hợp các hoạt động mượt mà. Album in chất lượng cao, cả lớp đều hài lòng.',
          rating: 5,
          order: 30,
        },
      ];
      for (const sample of samples) {
        await connection.execute(
          `INSERT INTO feedback
            (phone,target_type,target_id,target_name,rating,comment,content,suggestion,image_url,is_read,is_published,display_order,submitted_at,created_at,updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 1, ?, ?, ?, ?)`,
          [
            null,
            sample.targetType,
            null,
            sample.targetName,
            sample.rating,
            sample.content,
            sample.content,
            null,
            sample.order,
            now,
            now,
            now,
          ],
        );
      }
    }
    await connection.execute(
      "UPDATE feedback SET target_name='Studio Yume' WHERE target_name='Demo: Studio Yume'",
    );
    await connection.execute(
      "UPDATE feedback SET target_name='Gói Cặp đôi' WHERE target_name='Demo: Gói Cặp đôi'",
    );
    await connection.execute(
      "UPDATE feedback SET target_name='Gói Kỷ yếu Trọn gói' WHERE target_name='Demo: Gói Kỷ yếu Trọn gói'",
    );
    await connection.commit();
    const [rows] = await connection.execute(
      'SELECT id,target_name,rating,is_published,display_order FROM feedback WHERE is_published=1 ORDER BY display_order DESC,created_at DESC LIMIT 10',
    );
    console.log(JSON.stringify({ before, after: rows.length, published: rows }));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
