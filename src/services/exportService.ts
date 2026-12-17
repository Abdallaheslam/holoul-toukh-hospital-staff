import * as XLSX from 'xlsx';
import { DEPARTMENTS, type DepartmentCode, type StaffRegistration } from '../types';

export const EXPORT_HEADERS = [
  'Registration ID',
  'Full Name',
  'National ID',
  'Phone',
  'Job Title',
  'Staff Category',
  'Department',
  'Hospital',
  'Registration Date',
  'Approval Status',
  'Account Creation Status',
] as const;

export function formatRegistrationDate(ts: StaffRegistration['createdAt']): string {
  if (!ts) return '';
  const date = ts instanceof Date ? ts : typeof (ts as { toDate?: () => Date }).toDate === 'function' ? (ts as { toDate: () => Date }).toDate() : new Date();
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function toExportRow(reg: StaffRegistration): Record<(typeof EXPORT_HEADERS)[number], string> {
  return {
    'Registration ID': reg.registrationId,
    'Full Name': reg.fullName,
    'National ID': reg.nationalId,
    Phone: reg.phone,
    'Job Title': reg.jobTitle,
    'Staff Category': reg.staffCategory,
    Department: reg.department,
    Hospital: reg.hospital,
    'Registration Date': formatRegistrationDate(reg.createdAt),
    'Approval Status': reg.approvalStatus,
    'Account Creation Status': reg.accountCreationStatus,
  };
}

function buildWorksheet(records: StaffRegistration[]): XLSX.WorkSheet {
  const rows = records.map(toExportRow);
  const ws = XLSX.utils.json_to_sheet(rows, {
    header: [...EXPORT_HEADERS],
  });

  // Ensure National ID and Phone columns remain text strings in Excel
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:K1');
  for (let rowIdx = 1; rowIdx <= range.e.r; rowIdx++) {
    const nidCell = ws[XLSX.utils.encode_cell({ r: rowIdx, c: 2 })];
    if (nidCell) nidCell.t = 's';
    const phoneCell = ws[XLSX.utils.encode_cell({ r: rowIdx, c: 3 })];
    if (phoneCell) phoneCell.t = 's';
  }

  ws['!cols'] = [
    { wch: 20 },
    { wch: 28 },
    { wch: 18 },
    { wch: 15 },
    { wch: 24 },
    { wch: 15 },
    { wch: 13 },
    { wch: 16 },
    { wch: 21 },
    { wch: 16 },
    { wch: 23 },
  ];

  return ws;
}

export function exportApprovedToXlsx(registrations: StaffRegistration[]): number {
  const approved = registrations.filter((r) => r.approvalStatus === 'APPROVED');
  if (approved.length === 0) {
    throw new Error('NO_APPROVED_RECORDS');
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildWorksheet(approved), 'ALL STAFF');

  for (const dept of DEPARTMENTS) {
    const deptRecords = approved.filter((r) => r.department === dept);
    XLSX.utils.book_append_sheet(wb, buildWorksheet(deptRecords), dept);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `HOLOUL_Toukh_Hospital_Approved_Staff_${stamp}.xlsx`);
  return approved.length;
}

export function exportAllRosterToXlsx(registrations: StaffRegistration[]): number {
  if (registrations.length === 0) {
    throw new Error('NO_RECORDS');
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildWorksheet(registrations), 'ALL STAFF');

  for (const dept of DEPARTMENTS) {
    const deptRecords = registrations.filter((r) => r.department === dept);
    XLSX.utils.book_append_sheet(wb, buildWorksheet(deptRecords), dept);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `HOLOUL_Toukh_Hospital_Full_Roster_${stamp}.xlsx`);
  return registrations.length;
}

function escapeCsvCell(val: string): string {
  const safe = val.replace(/"/g, '""');
  return `"${safe}"`;
}

export function exportApprovedToCsv(
  registrations: StaffRegistration[],
  departmentFilter: DepartmentCode | 'ALL' = 'ALL'
): number {
  const approved = registrations.filter(
    (r) => r.approvalStatus === 'APPROVED' && (departmentFilter === 'ALL' || r.department === departmentFilter)
  );
  if (approved.length === 0) {
    throw new Error('NO_APPROVED_RECORDS');
  }

  const lines: string[] = [EXPORT_HEADERS.map((h) => escapeCsvCell(h)).join(',')];
  for (const reg of approved) {
    const row = toExportRow(reg);
    lines.push(EXPORT_HEADERS.map((h) => escapeCsvCell(row[h])).join(','));
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `HOLOUL_Toukh_Hospital_${departmentFilter}_${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return approved.length;
}

export function buildHandoverReportHtml(
  registrations: StaffRegistration[],
  actorEmail: string
): string {
  const approved = registrations.filter((r) => r.approvalStatus === 'APPROVED');
  const generatedAt = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC';

  const deptSummaryRows = DEPARTMENTS.map((dept) => {
    const list = approved.filter((r) => r.department === dept);
    const doctors = list.filter((r) => r.staffCategory === 'Doctor').length;
    const nursing = list.filter((r) => r.staffCategory === 'Nursing').length;
    const notCreated = list.filter((r) => r.accountCreationStatus === 'NOT_CREATED').length;
    const active = list.filter((r) => r.accountCreationStatus === 'ACTIVE').length;
    return `<tr>
      <td><strong>${dept}</strong></td>
      <td>${doctors}</td>
      <td>${nursing}</td>
      <td>${list.length}</td>
      <td>${notCreated}</td>
      <td>${active}</td>
    </tr>`;
  }).join('');

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const rosterRows = approved
    .map(
      (r) => `<tr>
      <td style="font-family:monospace;">${escapeHtml(r.registrationId)}</td>
      <td>${escapeHtml(r.fullName)}</td>
      <td style="font-family:monospace;">${escapeHtml(r.nationalId)}</td>
      <td style="font-family:monospace;">${escapeHtml(r.phone)}</td>
      <td>${escapeHtml(r.jobTitle)}</td>
      <td>${escapeHtml(r.staffCategory)}</td>
      <td><strong>${escapeHtml(r.department)}</strong></td>
      <td>${escapeHtml(r.accountCreationStatus)}</td>
    </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>HOLOUL Toukh Hospital - Consolidated Employee Handover Report</title>
<style>
  body { font-family: 'Plus Jakarta Sans', Arial, sans-serif; color: #0f172a; margin: 32px; line-height: 1.5; }
  h1 { margin: 0 0 4px; font-size: 22px; color: #0f766e; }
  .meta { font-size: 13px; color: #475569; margin-bottom: 24px; }
  .notice { background: #f8fafc; border: 1px solid #cbd5e1; padding: 12px 16px; border-radius: 6px; font-size: 12px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 28px; font-size: 12px; }
  th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; color: #1e293b; }
  h2 { font-size: 15px; margin: 24px 0 10px; color: #0f172a; }
</style>
</head>
<body>
  <h1>HOLOUL Company — Toukh Hospital Staff Handover Report</h1>
  <div class="meta">
    Target Platform: HOLOUL HOSPITAL OPS · Prepared By: ${escapeHtml(actorEmail)} · Generated: ${escapeHtml(generatedAt)} · Approved Staff Count: ${approved.length}
  </div>
  <div class="notice">
    <strong>Security & Provisioning Policy:</strong> No passwords or temporary credentials are included in this handover package. The authorized company administrator creates usernames and temporary passwords manually inside HOLOUL HOSPITAL OPS.
  </div>
  <h2>01. Department Handover Summary</h2>
  <table>
    <thead>
      <tr>
        <th>Department</th>
        <th>Doctors</th>
        <th>Nursing</th>
        <th>Total Approved</th>
        <th>OPS Pending Creation</th>
        <th>OPS Active</th>
      </tr>
    </thead>
    <tbody>${deptSummaryRows}</tbody>
  </table>
  <h2>02. Approved Staff Roster (ALL STAFF)</h2>
  <table>
    <thead>
      <tr>
        <th>Registration ID</th>
        <th>Full Name</th>
        <th>National ID</th>
        <th>Phone</th>
        <th>Job Title</th>
        <th>Category</th>
        <th>Dept</th>
        <th>OPS Account Status</th>
      </tr>
    </thead>
    <tbody>${rosterRows}</tbody>
  </table>
</body>
</html>`;
}

export function downloadHandoverReportFile(
  registrations: StaffRegistration[],
  actorEmail: string
): number {
  const approved = registrations.filter((r) => r.approvalStatus === 'APPROVED');
  if (approved.length === 0) {
    throw new Error('NO_APPROVED_RECORDS');
  }
  const html = buildHandoverReportHtml(registrations, actorEmail);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `HOLOUL_Toukh_Hospital_Handover_Report_${stamp}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return approved.length;
}
