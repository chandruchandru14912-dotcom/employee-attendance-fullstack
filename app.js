const empInput = document.getElementById("empCodeInput");
const punchInBtn = document.getElementById("punchInBtn");
const punchOutBtn = document.getElementById("punchOutBtn");
const refreshBtn = document.getElementById("refreshBtn");
const statusMsg = document.getElementById("statusMsg");
const attendanceBody = document.getElementById("attendanceBody");
const logsBody = document.getElementById("logsBody");
const employeesBody = document.getElementById("employeesBody");

const newEmpCode = document.getElementById("newEmpCode");
const newEmpName = document.getElementById("newEmpName");
const newEmpEmail = document.getElementById("newEmpEmail");
const newShiftHours = document.getElementById("newShiftHours");
const addEmpBtn = document.getElementById("addEmpBtn");

async function parseApiResponse(res) {
  const rawText = await res.text();
  if (!rawText) {
    return {
      ok: false,
      data: { error: `Empty response from server (HTTP ${res.status})` }
    };
  }
  try {
    const data = JSON.parse(rawText);
    return { ok: res.ok, data };
  } catch {
    return {
      ok: false,
      data: { error: `Invalid JSON (HTTP ${res.status}): ${rawText.slice(0, 120)}` }
    };
  }
}

async function addEmployee() {
  const emp_code = newEmpCode.value.trim();
  const name = newEmpName.value.trim();
  const email = newEmpEmail.value.trim();
  const shift_hours = newShiftHours.value.trim() || "8";

  if (!emp_code || !name || !email) {
    statusMsg.textContent = "Please fill Emp ID, Name, and Email.";
    return;
  }

  statusMsg.textContent = "Adding employee...";
  try {
    const res = await fetch("/.netlify/functions/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_employee",
        emp_code,
        name,
        email,
        shift_hours
      })
    });

    const { ok, data } = await parseApiResponse(res);
    if (!ok) {
      statusMsg.textContent = "Error: " + (data.error || "Failed to add employee");
      return;
    }

    statusMsg.textContent = data.message;
    empInput.value = emp_code.toUpperCase();
    newEmpCode.value = "";
    newEmpName.value = "";
    newEmpEmail.value = "";
    await loadDashboard();
  } catch (err) {
    statusMsg.textContent = "Network/Function Error: " + err.message;
  }
}

async function sendPunch(action) {
  const emp_code = empInput.value.trim();
  if (!emp_code) {
    statusMsg.textContent = "Please enter Employee ID (example: EMP001).";
    return;
  }

  statusMsg.textContent = "Processing...";
  try {
    const res = await fetch("/.netlify/functions/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emp_code, action })
    });

    const { ok, data } = await parseApiResponse(res);
    if (!ok) {
      statusMsg.textContent = "Error: " + (data.error || "Request failed");
      return;
    }

    statusMsg.textContent = data.message;
    await loadDashboard();
  } catch (err) {
    statusMsg.textContent = "Network/Function Error: " + err.message;
  }
}

async function loadDashboard() {
  try {
    const empCode = empInput.value.trim();
    const url = empCode
      ? `/.netlify/functions/attendance?emp_code=${encodeURIComponent(empCode)}`
      : "/.netlify/functions/attendance";

    const res = await fetch(url);
    const { ok, data } = await parseApiResponse(res);

    if (!ok) {
      statusMsg.textContent = "Load Error: " + (data.error || "Failed to fetch DB data");
      return;
    }

    employeesBody.innerHTML = (data.employees || [])
      .map(
        (e) => `
        <tr>
          <td>${e.emp_code}</td>
          <td>${e.name}</td>
          <td>${e.email}</td>
          <td>${e.shift_hours}</td>
        </tr>
      `
      )
      .join("");

    attendanceBody.innerHTML = (data.attendance || [])
      .map(
        (r) => `
        <tr>
          <td>${r.emp_code}</td>
          <td>${r.name}</td>
          <td>${r.work_date ? r.work_date.slice(0, 10) : "-"}</td>
          <td>${r.punch_in ? new Date(r.punch_in).toLocaleTimeString() : "-"}</td>
          <td>${r.punch_out ? new Date(r.punch_out).toLocaleTimeString() : "-"}</td>
          <td>${r.total_hours}</td>
          <td>${r.ot_hours}</td>
          <td>${r.status}</td>
        </tr>
      `
      )
      .join("");

    logsBody.innerHTML = (data.logs || [])
      .map(
        (l) => `
        <tr>
          <td>${new Date(l.created_at).toLocaleString()}</td>
          <td>${l.emp_code || "-"}</td>
          <td>${l.action_type}</td>
          <td>${l.details || "-"}</td>
          <td>${l.ip_address || "-"}</td>
        </tr>
      `
      )
      .join("");
  } catch (err) {
    statusMsg.textContent = "Load Error: " + err.message;
  }
}

addEmpBtn.addEventListener("click", addEmployee);
punchInBtn.addEventListener("click", () => sendPunch("punch_in"));
punchOutBtn.addEventListener("click", () => sendPunch("punch_out"));
refreshBtn.addEventListener("click", loadDashboard);

loadDashboard();