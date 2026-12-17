export const APPS_SCRIPT_CODE_GS = `/**
 * HOLOUL Company - Toukh Hospital Staff Onboarding Backend (Google Apps Script)
 * Deploy as Web App:
 *   - Execute as: Me (Authorized HOLOUL Administrator)
 *   - Who has access: Only myself (or private via shared secret from AI Studio Express backend)
 *
 * Script Properties required (Project Settings -> Script Properties):
 *   - SPREADSHEET_ID: Target private Google Sheet ID
 *   - SHARED_SECRET: Random 32+ char secret matching APPS_SCRIPT_SECRET in AI Studio
 *
 * SECURITY POLICY:
 *   - No passwords or temporary credentials are ever accepted or stored in Google Sheets.
 *   - Only APPROVED records from Toukh Hospital are accepted.
 */

const SHEET_NAMES = ['ALL STAFF', 'ICU1', 'ICU2', 'ICU3', 'CCU', 'NICU'];
const HEADERS = [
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
  'Account Creation Status'
];

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Empty request body' }, 400);
    }

    const props = PropertiesService.getScriptProperties();
    const expectedSecret = props.getProperty('SHARED_SECRET');
    const spreadsheetId = props.getProperty('SPREADSHEET_ID');

    if (!expectedSecret || !spreadsheetId) {
      return jsonResponse({ ok: false, error: 'Script properties not configured' }, 500);
    }

    const payload = JSON.parse(e.postData.contents);
    if (!payload || payload.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized request' }, 401);
    }

    const records = Array.isArray(payload.records) ? payload.records : [];
    const ss = SpreadsheetApp.openById(spreadsheetId);
    ensureWorkbookStructure_(ss);

    const approvedRecords = records.filter(function (r) {
      return r && r.approvalStatus === 'APPROVED' && !r.password && !r.temporaryPassword;
    });

    const masterRows = approvedRecords.map(toSheetRow_);
    rewriteSheetRows_(ss.getSheetByName('ALL STAFF'), masterRows);

    ['ICU1', 'ICU2', 'ICU3', 'CCU', 'NICU'].forEach(function (dept) {
      const deptRows = approvedRecords
        .filter(function (r) { return r.department === dept; })
        .map(toSheetRow_);
      rewriteSheetRows_(ss.getSheetByName(dept), deptRows);
    });

    appendAuditLog_(ss, payload.actorEmail || 'system', approvedRecords.length);

    return jsonResponse({
      ok: true,
      syncedCount: approvedRecords.length,
      updatedAt: new Date().toISOString()
    }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
}

function ensureWorkbookStructure_(ss) {
  SHEET_NAMES.forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
    headerRange.setValues([HEADERS]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#0F766E');
    headerRange.setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  });

  let auditSheet = ss.getSheetByName('AUDIT LOG');
  if (!auditSheet) {
    auditSheet = ss.insertSheet('AUDIT LOG');
    auditSheet.getRange(1, 1, 1, 4).setValues([
      ['Timestamp', 'Actor Email', 'Action', 'Details']
    ]).setFontWeight('bold');
    auditSheet.setFrozenRows(1);
  }
}

function toSheetRow_(r) {
  return [
    String(r.registrationId || ''),
    String(r.fullName || ''),
    "'" + String(r.nationalId || ''), // Preserve leading digits as text
    "'" + String(r.phone || ''),      // Preserve leading 0 in Egyptian mobile numbers
    String(r.jobTitle || ''),
    String(r.staffCategory || ''),
    String(r.department || ''),
    'Toukh Hospital',
    String(r.registrationDate || ''),
    String(r.approvalStatus || ''),
    String(r.accountCreationStatus || 'NOT_CREATED')
  ];
}

function rewriteSheetRows_(sheet, rows) {
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, HEADERS.length).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
  }
}

function appendAuditLog_(ss, actorEmail, count) {
  const auditSheet = ss.getSheetByName('AUDIT LOG');
  auditSheet.appendRow([
    new Date().toISOString(),
    String(actorEmail),
    'SHEETS_SYNC',
    'Synced ' + count + ' approved Toukh Hospital records (no passwords stored).'
  ]);
}

function jsonResponse(obj, statusCode) {
  return ContentService
    .createTextOutput(JSON.stringify(Object.assign({ statusCode: statusCode }, obj)))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
