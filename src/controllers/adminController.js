const db = require('../config/db');

exports.getStats = async (req, res) => {
  try {
    const [summary, monthly, routes] = await Promise.all([
      db.query(`
        SELECT
          COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE) AS bookings_today,
          COALESCE(SUM(total_price) FILTER (
            WHERE created_at::date = CURRENT_DATE
              AND status IN ('paid', 'confirmed', 'booked', 'ยืนยันแล้ว')
          ), 0) AS revenue_today
        FROM bookings
      `),
      db.query(`
        SELECT
          TO_CHAR(month_start, 'Mon') AS month,
          COALESCE(SUM(b.total_price) FILTER (
            WHERE b.status IN ('paid', 'confirmed', 'booked', 'ยืนยันแล้ว')
          ), 0) AS revenue,
          COUNT(b.id) FILTER (
            WHERE b.status IN ('paid', 'reserved', 'confirmed', 'booked', 'ยืนยันแล้ว')
          ) AS bookings
        FROM generate_series(
          date_trunc('month', CURRENT_DATE) - INTERVAL '5 months',
          date_trunc('month', CURRENT_DATE),
          INTERVAL '1 month'
        ) AS month_start
        LEFT JOIN bookings b
          ON b.created_at >= month_start
         AND b.created_at < month_start + INTERVAL '1 month'
        GROUP BY month_start
        ORDER BY month_start
      `),
      db.query(`
        SELECT
          CONCAT(r.start_location, ' → ', r.end_location) AS route,
          COUNT(b.id) AS bookings
        FROM bookings b
        JOIN schedules s ON s.id = b.trip_id
        JOIN routes r ON r.id = s.route_id
        WHERE b.status IN ('paid', 'reserved', 'confirmed', 'booked', 'ยืนยันแล้ว')
        GROUP BY r.start_location, r.end_location
        ORDER BY bookings DESC
        LIMIT 5
      `),
    ]);

    const [seats, passengers] = await Promise.all([
      db.query(`
        SELECT COALESCE(SUM(COALESCE(NULLIF(total_seats, 0), 32)), 0) AS total_seats
        FROM schedules
        WHERE departure_date >= CURRENT_DATE
      `),
      db.query(`SELECT COUNT(*) AS total_passengers FROM users WHERE role = 'passenger'`),
    ]);

    const occupied = await db.query(`
      SELECT COALESCE(SUM(
        CASE
          WHEN b.seat_number IS NULL OR b.seat_number = '' THEN 1
          ELSE array_length(string_to_array(b.seat_number, ','), 1)
        END
      ), 0) AS occupied_seats
      FROM bookings b
      JOIN schedules s ON s.id = b.trip_id
      WHERE s.departure_date >= CURRENT_DATE
        AND b.status IN ('paid', 'reserved', 'confirmed', 'booked', 'ยืนยันแล้ว')
    `);

    const totalSeats = Number(seats.rows[0].total_seats) || 0;
    const occupiedSeats = Number(occupied.rows[0].occupied_seats) || 0;
    const summaryRow = summary.rows[0];

    return res.json({
      bookingsToday: Number(summaryRow.bookings_today) || 0,
      revenueToday: Number(summaryRow.revenue_today) || 0,
      availableSeats: Math.max(0, totalSeats - occupiedSeats),
      totalPassengers: Number(passengers.rows[0].total_passengers) || 0,
      monthlyStats: monthly.rows.map((row) => ({
        month: row.month,
        revenue: Number(row.revenue) || 0,
        bookings: Number(row.bookings) || 0,
      })),
      routeStats: routes.rows.map((row) => ({
        route: row.route,
        bookings: Number(row.bookings) || 0,
      })),
    });
  } catch (err) {
    console.error('Error in getStats:', err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถโหลดสถิติแดชบอร์ดได้', error: err.message });
  }
};