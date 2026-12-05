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

  try {
    const method = event.httpMethod;

    // GET: Fetch attendance rows, activity logs & registered employees from DB
    if (method === "GET") {
      const empCode = (event.queryStringParameters?.emp_code || "").trim().toUpperCase();

      let attQuery = `
        SELECT a.att_id, u.emp_code, u.name, a.work_date, a.punch_in, a.punch_out,
               a.total_hours, a.ot_hours, a.status
        FROM attendance a
        JOIN users u ON a.user_id = u.user_id
      `;
      const params = [];

      if (empCode) {
        attQuery += " WHERE u.emp_code = $1";
        params.push(empCode);
      }
      attQuery += " ORDER BY a.att_id DESC LIMIT 50";

      const attResult = await pool.query(attQuery, params);
      const logsResult = await pool.query(`
        SELECT l.log_id, u.emp_code, u.name, l.action_type, l.details, l.ip_address, l.created_at
        FROM activity_logs l
        LEFT JOIN users u ON l.user_id = u.user_id
        ORDER BY l.log_id DESC LIMIT 50
      `);
      const usersResult = await pool.query(`
        SELECT user_id, emp_code, name, email, role, shift_hours
        FROM users
        ORDER BY user_id ASC
      `);

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          attendance: attResult.rows,
          logs: logsResult.rows,
          employees: usersResult.rows
        })
      };
    }

    // POST: Add Employee, Punch In, or Punch Out
    if (method === "POST") {
      const body = JSON.parse(event.body || "{}");
      const { action } = body;
      const ip = event.headers["x-forwarded-for"] || event.headers["client-ip"] || "unknown";

      // 1. Add New Employee into users table
      if (action === "add_employee") {
        const code = (body.emp_code || "").trim().toUpperCase();
        const name = (body.name || "").trim();
        const email = (body.email || "").trim().toLowerCase();
        const shift = parseFloat(body.shift_hours || 8);

        if (!code || !name || !email) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({ error: "Emp Code, Name, and Email are required" })
          };
        }

        const shiftHours = Number.isFinite(shift) && shift > 0 ? shift : 8.0;

        const existingUser = await pool.query(
          "SELECT user_id FROM users WHERE emp_code = $1 OR email = $2",
          [code, email]
        );
        if (existingUser.rows.length > 0) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({ error: "Employee ID or Email already exists" })
          };
        }

        const inserted = await pool.query(
          `INSERT INTO users (emp_code, name, email, role, shift_hours)
           VALUES ($1, $2, $3, 'employee', $4)
           RETURNING user_id, emp_code, name, shift_hours`,
          [code, name, email, shiftHours]
        );

        const newUser = inserted.rows[0];
        await pool.query(
          `INSERT INTO activity_logs (user_id, action_type, details, ip_address)
           VALUES ($1, 'ADD_EMPLOYEE', $2, $3)`,
          [newUser.user_id, `Added ${newUser.name} (${newUser.emp_code}), Shift: ${newUser.shift_hours}h`, ip]
        );

        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({ message: `Employee ${newUser.name} (${newUser.emp_code}) added!` })
        };
      }

      // 2. Punch In or Punch Out
      const code = (body.emp_code || "").trim().toUpperCase();
      if (!code || !["punch_in", "punch_out"].includes(action)) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: "Valid emp_code and action (punch_in / punch_out) required" })
        };
      }

      const userRes = await pool.query("SELECT * FROM users WHERE emp_code = $1", [code]);
      if (userRes.rows.length === 0) {
        return {
          statusCode: 404,
          headers,
          body: JSON.stringify({ error: `Employee ID '${code}' not found. Add employee first.` })
        };
      }

      const user = userRes.rows[0];
      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);

      if (action === "punch_in") {
        const existing = await pool.query(
          "SELECT * FROM attendance WHERE user_id = $1 AND work_date = $2 ORDER BY att_id DESC LIMIT 1",
          [user.user_id, todayStr]
        );

        if (existing.rows.length > 0 && !existing.rows[0].punch_out) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({ error: "Already punched in today. Punch out first." })
          };
        }

        await pool.query(
          `INSERT INTO attendance (user_id, work_date, punch_in, status)
           VALUES ($1, $2, $3, 'Checked In')`,
          [user.user_id, todayStr, now.toISOString()]
        );

        await pool.query(
          `INSERT INTO activity_logs (user_id, action_type, details, ip_address)
           VALUES ($1, 'PUNCH_IN', $2, $3)`,
          [user.user_id, `${user.name} (${user.emp_code}) punched in`, ip]
        );

        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({ message: `Punch In recorded for ${user.name}` })
        };
      }

      if (action === "punch_out") {
        const openRowRes = await pool.query(
          `SELECT * FROM attendance
           WHERE user_id = $1 AND punch_out IS NULL
           ORDER BY att_id DESC LIMIT 1`,
          [user.user_id]
        );

        if (openRowRes.rows.length === 0) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({ error: "No active Punch In found to punch out" })
          };
        }

        const row = openRowRes.rows[0];
        const punchInTime = new Date(row.punch_in);
        const diffHours = Math.max(0, (now - punchInTime) / (1000 * 60 * 60));
        const shiftHours = parseFloat(user.shift_hours || 8);
        const totalHours = Number(diffHours.toFixed(2));
        const otHours = Number(Math.max(0, diffHours - shiftHours).toFixed(2));

        await pool.query(
          `UPDATE attendance
           SET punch_out = $1, total_hours = $2, ot_hours = $3, status = 'Completed'
           WHERE att_id = $4`,
          [now.toISOString(), totalHours, otHours, row.att_id]
        );

        await pool.query(
          `INSERT INTO activity_logs (user_id, action_type, details, ip_address)
           VALUES ($1, 'PUNCH_OUT', $2, $3)`,
          [user.user_id, `Total: ${totalHours}h, OT: ${otHours}h`, ip]
        );

        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({
            message: `Punch Out saved! Total: ${totalHours} hrs | OT: ${otHours} hrs`
          })
        };
      }
    }

    return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};