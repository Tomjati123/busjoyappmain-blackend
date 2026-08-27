const db = require('../config/db');

const ensureTable = () => db.query(`
  CREATE TABLE IF NOT EXISTS fleet_buses (
    id SERIAL PRIMARY KEY,
    bus_number VARCHAR(50) NOT NULL UNIQUE,
    bus_type VARCHAR(50) NOT NULL DEFAULT 'ปกติ',
    total_seats INTEGER NOT NULL DEFAULT 40 CHECK (total_seats > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
  )
`);

const listBuses = async (req, res) => {
  try {
    await ensureTable();
    const result = await db.query(`
      SELECT f.*, COUNT(s.id)::int AS schedule_count
      FROM fleet_buses f LEFT JOIN schedules s ON s.bus_id::text = f.id::text
      GROUP BY f.id ORDER BY f.bus_number ASC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error('Error listing buses:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถโหลดข้อมูลรถได้' });
  }
};

const validate = (body) => {
  if (!body.bus_number?.trim() || !body.bus_type?.trim()) return 'กรุณากรอกหมายเลขรถและประเภทรถ';
  if (!Number.isInteger(Number(body.total_seats)) || Number(body.total_seats) <= 0) return 'จำนวนที่นั่งต้องเป็นจำนวนเต็มมากกว่า 0';
  return null;
};

const createBus = async (req, res) => {
  const message = validate(req.body);
  if (message) return res.status(400).json({ success: false, message });
  const { bus_number, bus_type, total_seats, status = 'active' } = req.body;
  try {
    await ensureTable();
    const result = await db.query(`INSERT INTO fleet_buses (bus_number, bus_type, total_seats, status) VALUES ($1, $2, $3, $4) RETURNING *`, [bus_number.trim(), bus_type.trim(), Number(total_seats), status]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'หมายเลขรถนี้มีอยู่แล้ว' });
    console.error('Error creating bus:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถเพิ่มรถได้' });
  }
};

const updateBus = async (req, res) => {
  const message = validate(req.body);
  if (message) return res.status(400).json({ success: false, message });
  const { bus_number, bus_type, total_seats, status = 'active' } = req.body;
  try {
    await ensureTable();
    const result = await db.query(`UPDATE fleet_buses SET bus_number = $1, bus_type = $2, total_seats = $3, status = $4, updated_at = NOW() WHERE id = $5 RETURNING *`, [bus_number.trim(), bus_type.trim(), Number(total_seats), status, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบรถคันนี้' });
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'หมายเลขรถนี้มีอยู่แล้ว' });
    console.error('Error updating bus:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถแก้ไขข้อมูลรถได้' });
  }
};

const deleteBus = async (req, res) => {
  try {
    await ensureTable();
    const used = await db.query('SELECT COUNT(*)::int AS count FROM schedules WHERE bus_id::text = $1', [String(req.params.id)]);
    if (used.rows[0].count > 0) return res.status(409).json({ success: false, message: 'รถคันนี้ถูกใช้งานในตารางเดินรถ จึงลบไม่ได้' });
    const result = await db.query('DELETE FROM fleet_buses WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบรถคันนี้' });
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting bus:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถลบรถได้' });
  }
};

module.exports = { listBuses, createBus, updateBus, deleteBus };
