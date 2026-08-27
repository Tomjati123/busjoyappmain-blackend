const db = require('../config/db');

const listRoutes = async (req, res) => {
  try {
    const result = await db.query(`
      SELECT r.id, r.route_name, r.start_location, r.end_location,
             COALESCE(r.distance, 0) AS distance, COALESCE(r.status, 'active') AS status,
             COUNT(DISTINCT s.id)::int AS schedule_count
      FROM routes r
      LEFT JOIN schedules s ON s.route_id = r.id
      GROUP BY r.id
      ORDER BY CASE WHEN r.status = 'active' THEN 0 ELSE 1 END, r.route_name ASC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error('Error listing routes:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถโหลดข้อมูลเส้นทางได้' });
  }
};

const saveRoute = async (req, res) => {
  const { route_name, start_location, end_location, distance, status = 'active' } = req.body;
  if (!route_name?.trim() || !start_location?.trim() || !end_location?.trim()) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกชื่อเส้นทาง ต้นทาง และปลายทาง' });
  }
  if (Number(distance) < 0 || Number.isNaN(Number(distance))) {
    return res.status(400).json({ success: false, message: 'ระยะทางต้องเป็นตัวเลขที่ไม่ติดลบ' });
  }

  try {
    const result = await db.query(`
      INSERT INTO routes (route_name, start_location, end_location, distance, status)
      VALUES ($1, $2, $3, $4, $5) RETURNING *
    `, [route_name.trim(), start_location.trim(), end_location.trim(), Number(distance) || 0, status]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error saving route:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถบันทึกเส้นทางได้' });
  }
};

const updateRoute = async (req, res) => {
  const { route_name, start_location, end_location, distance, status = 'active' } = req.body;
  if (!route_name?.trim() || !start_location?.trim() || !end_location?.trim()) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }
  try {
    const result = await db.query(`
      UPDATE routes SET route_name = $1, start_location = $2, end_location = $3,
        distance = $4, status = $5 WHERE id = $6 RETURNING *
    `, [route_name.trim(), start_location.trim(), end_location.trim(), Number(distance) || 0, status, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบเส้นทางนี้' });
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating route:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถแก้ไขเส้นทางได้' });
  }
};

const deleteRoute = async (req, res) => {
  try {
    const used = await db.query('SELECT COUNT(*)::int AS count FROM schedules WHERE route_id = $1', [req.params.id]);
    if (used.rows[0].count > 0) return res.status(409).json({ success: false, message: 'เส้นทางนี้มีตารางเดินรถอยู่ จึงลบไม่ได้' });
    const result = await db.query('DELETE FROM routes WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบเส้นทางนี้' });
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting route:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถลบเส้นทางได้' });
  }
};

module.exports = { listRoutes, saveRoute, updateRoute, deleteRoute };
