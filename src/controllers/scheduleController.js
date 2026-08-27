const db = require('../config/db');

const scheduleQuery = `
  SELECT s.id, s.route_id, r.route_name, r.start_location AS origin, r.end_location AS destination,
         s.departure_date AS travel_date, s.departure_time, s.arrival_time,
         s.price, s.bus_type, s.bus_id, COALESCE(NULLIF(s.total_seats, 0), 32) AS total_seats,
         s.status,
         GREATEST(0, COALESCE(NULLIF(s.total_seats, 0), 32) - COALESCE((
           SELECT SUM(CASE WHEN b.seat_number IS NOT NULL AND b.seat_number != ''
             THEN ARRAY_LENGTH(STRING_TO_ARRAY(b.seat_number, ','), 1) ELSE 1 END)
           FROM bookings b WHERE b.trip_id = s.id
             AND b.status IN ('paid', 'reserved', 'confirmed', 'booked')
         ), 0)) AS available_seats
  FROM schedules s JOIN routes r ON r.id = s.route_id
`;

const listSchedules = async (req, res) => {
  try {
    const result = await db.query(`${scheduleQuery} ORDER BY s.departure_date ASC, s.departure_time ASC`);
    res.json(result.rows);
  } catch (error) {
    console.error('Error listing schedules:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถโหลดตารางเดินรถได้' });
  }
};

const validate = (body) => {
  const { route_id, travel_date, departure_time, arrival_time, price, total_seats } = body;
  if (!route_id || !travel_date || !departure_time || !arrival_time || price === '' || price == null) return 'กรุณากรอกข้อมูลเที่ยวรถให้ครบถ้วน';
  if (Number(price) < 0 || Number(total_seats) <= 0) return 'ราคาและจำนวนที่นั่งต้องเป็นค่าที่ถูกต้อง';
  return null;
};

const saveSchedule = async (req, res) => {
  const message = validate(req.body);
  if (message) return res.status(400).json({ success: false, message });
  const { route_id, travel_date, departure_time, arrival_time, bus_type = 'ปกติ', bus_id, price, total_seats = 40, status = 'open' } = req.body;
  try {
    const result = await db.query(`
      INSERT INTO schedules (route_id, departure_date, departure_time, arrival_time, bus_type, bus_id, price, total_seats, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id
    `, [route_id, travel_date, departure_time, arrival_time, bus_type, bus_id || null, Number(price), Number(total_seats), status]);
    res.status(201).json({ id: result.rows[0].id });
  } catch (error) {
    console.error('Error saving schedule:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถบันทึกเที่ยวรถได้', error: error.message });
  }
};

const updateSchedule = async (req, res) => {
  const message = validate(req.body);
  if (message) return res.status(400).json({ success: false, message });
  const { route_id, travel_date, departure_time, arrival_time, bus_type = 'ปกติ', bus_id, price, total_seats = 40, status = 'open' } = req.body;
  try {
    const result = await db.query(`
      UPDATE schedules SET route_id = $1, departure_date = $2, departure_time = $3, arrival_time = $4,
        bus_type = $5, bus_id = $6, price = $7, total_seats = $8, status = $9 WHERE id = $10 RETURNING id
    `, [route_id, travel_date, departure_time, arrival_time, bus_type, bus_id || null, Number(price), Number(total_seats), status, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบเที่ยวรถนี้' });
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating schedule:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถแก้ไขเที่ยวรถได้', error: error.message });
  }
};

const deleteSchedule = async (req, res) => {
  try {
    const bookings = await db.query('SELECT COUNT(*)::int AS count FROM bookings WHERE trip_id = $1', [req.params.id]);
    if (bookings.rows[0].count > 0) return res.status(409).json({ success: false, message: 'เที่ยวรถนี้มีการจองแล้ว จึงลบไม่ได้' });
    const result = await db.query('DELETE FROM schedules WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบเที่ยวรถนี้' });
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting schedule:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถลบเที่ยวรถได้' });
  }
};

module.exports = { listSchedules, saveSchedule, updateSchedule, deleteSchedule };
