const empInput = document.getElementById("empCodeInput");
const punchInBtn = document.getElementById("punchInBtn");
const punchOutBtn = document.getElementById("punchOutBtn");
const refreshBtn = document.getElementById("refreshBtn");
const statusMsg = document.getElementById("statusMsg");
const attendanceBody = document.getElementById("attendanceBody");
const logsBody = document.getElementById("logsBody");

async function sendPunch(action) {
  const emp_code = empInput.value.trim();
  if (!emp_code) {
    statusMsg.textContent = "Please enter Employee ID (example: EMP001).";
    return;
  }

  statusMsg.textContent = "Processing...";
  const res = await fetch("/.netlify/functions/attendance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ emp_code, action })
  });

  const data = await res.json();
  if (!res.ok) {
    statusMsg.textContent = "Error: " + (data.error || "Failed");
  } else {
    statusMsg.textContent = data.message;
    loadDashboard();
  }
}

async function loadDashboard() {
  const empCode = empInput.value.trim();
  const url = empCode
    ? `/.netlify/functions/attendance?emp_code=${encodeURIComponent(empCode)}`
    : "/.netlify/functions/attendance";

  const res = await fetch(url);
  const data = await res.json();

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
}

punchInBtn.addEventListener("click", () => sendPunch("punch_in"));
punchOutBtn.addEventListener("click", () => sendPunch("punch_out"));
refreshBtn.addEventListener("click", loadDashboard);

loadDashboard();