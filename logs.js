const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  };

  if (event.httpMethod !== "GET") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "Only GET method is allowed" })
    };
  }

  try {
    const empCode = (event.queryStringParameters?.emp_code || "").trim().toUpperCase();
    const limitParam = parseInt(event.queryStringParameters?.limit || "50", 10);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 50;

    let query = `
      SELECT
        l.log_id,
        u.emp_code,
        u.name,
        l.action_type,
        l.details,
        l.ip_address,
        l.created_at
      FROM activity_logs l
      LEFT JOIN users u ON l.user_id = u.user_id
    `;
    const params = [];

    if (empCode) {
      query += " WHERE u.emp_code = $1";
      params.push(empCode);
    }

    query += ` ORDER BY l.log_id DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await pool.query(query, params);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        count: result.rows.length,
        logs: result.rows
      })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};