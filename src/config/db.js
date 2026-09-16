const { Pool } = require('pg');
require('dotenv').config();

const poolConfig = process.env.DATABASE_URL
  ? (() => {
      // pg 8.22 handles Neon channel binding through this option. Remove the
      // libpq-only query flags so they cannot override node-postgres' SSL
      // configuration while parsing DATABASE_URL.
      const connectionUrl = new URL(process.env.DATABASE_URL);
      connectionUrl.searchParams.delete('sslmode');
      connectionUrl.searchParams.delete('channel_binding');

      return {
        connectionString: connectionUrl.toString(),
        ssl: { rejectUnauthorized: false },
        enableChannelBinding: true,
      };
    })()
  : {
      user: process.env.DB_USER,
      host: process.env.DB_HOST,
      database: process.env.DB_NAME,
      password: process.env.DB_PASSWORD,
      port: process.env.DB_PORT,
    };

const pool = new Pool({
  ...poolConfig,
  // Fail fast when the database host is unreachable instead of hanging
  // startup or requests forever.
  connectionTimeoutMillis: 30000,
  idleTimeoutMillis: 30000,
  max: 10,
  // Neon can return both IPv4 and IPv6 addresses. On networks where IPv6 is
  // advertised but not actually routable, Node may time out before using the
  // working IPv4 address.
  family: 4,
});

// Do not let a network/database outage terminate the whole Node process.
// Requests will receive an error while PostgreSQL is unavailable, and the
// server can recover automatically when the pool reconnects.
pool.on('error', (error) => {
  console.error('PostgreSQL pool error:', error.message);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
};
