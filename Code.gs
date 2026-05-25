/**
 * Equipment Check-In / Check-Out Web App
 * Google Apps Script backend.
 *
 * Setup:
 * 1) Create Google Sheet > Extensions > Apps Script.
 * 2) Add Code.gs, Index.html, Style.html.
 * 3) Paste source.
 * 4) Run setup() once.
 * 5) Deploy as Web App.
 */

const CONFIG = {
  DB_SHEET_NAME: 'Records',
  SETTINGS_SHEET_NAME: 'Settings',
  ACTIVE_VIEW_SHEET_NAME: 'Active Items',
  CHECKED_OUT_VIEW_SHEET_NAME: 'Checked Out Items',
  DASHBOARD_SHEET_NAME: 'Dashboard',
  STATUS_IN_SHOP: 'In Shop',
  STATUS_CHECKED_OUT: 'Checked Out',
  PICKUP_LOCATIONS: ['Garland TX', 'Plano TX'],
  PAYMENT_METHODS: ['Cash', 'Check', 'Zelle', 'Credit', 'Other'],
  YES_NO_OPTIONS: ['Yes', 'No'],
  /** Set on each new check-in row. Use '' to leave blank for manual entry in the Sheet. */
  DEFAULT_SERVICE_COST: '$100',
  HEADERS: [
    'Record ID',
    'Check In Timestamp',
    'Session ID',
    'Name',
    'Phone Number',
    'Email',
    'Senior or Veteran',
    'Brand/Model',
    'Issue',
    'Pickup Location',
    'Service Cost',
    'Check Out Date',
    'Payment Method',
    'Status'
  ]
};

function doGet(e) {
  return HtmlService
    .createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Equipment Check In-Out')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Run once from Apps Script editor.
 */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Open this Apps Script project from a Google Sheet first.');
  }

  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());

  setupDatabaseSheet_(getOrCreateSheet_(ss, CONFIG.DB_SHEET_NAME));
  setupSettingsSheet_(getOrCreateSheet_(ss, CONFIG.SETTINGS_SHEET_NAME));
  setupActiveViewSheet_(getOrCreateSheet_(ss, CONFIG.ACTIVE_VIEW_SHEET_NAME));
  setupCheckedOutViewSheet_(getOrCreateSheet_(ss, CONFIG.CHECKED_OUT_VIEW_SHEET_NAME));
  setupDashboardSheet_(getOrCreateSheet_(ss, CONFIG.DASHBOARD_SHEET_NAME));

  SpreadsheetApp.flush();

  return { ok: true, message: 'Setup complete.' };
}

function getAppConfig() {
  return {
    ok: true,
    settings: getSettings_(),
    pickupLocations: CONFIG.PICKUP_LOCATIONS,
    paymentMethods: CONFIG.PAYMENT_METHODS,
    yesNoOptions: CONFIG.YES_NO_OPTIONS
  };
}

function createSessionId() {
  return Utilities.getUuid();
}

/**
 * Save one check-in record.
 * If payload.isFinal = true, sends one check-in receipt for all items in the same session.
 */
function saveCheckIn(payload) {
  payload = payload || {};

  const sessionId = String(payload.sessionId || '').trim() || Utilities.getUuid();
  const name = requireText_(payload.name, 'Name');
  const phoneDigits = normalizePhoneOrThrow_(payload.phone);
  const phone = formatPhoneForSheet_(phoneDigits);
  const email = requireEmail_(payload.email);
  const seniorVeteran = requireChoice_(payload.seniorVeteran, CONFIG.YES_NO_OPTIONS, 'Senior or Veteran');
  const brandModel = requireText_(payload.brandModel, 'Brand/Model');
  const issue = requireText_(payload.issue, 'Issue');
  const pickupLocation = requireChoice_(payload.pickupLocation, CONFIG.PICKUP_LOCATIONS, 'Pickup Location');
  const isFinal = payload.isFinal === true;

  const ss = getSpreadsheet_();
  const db = getDatabaseSheet_(ss);
  const now = new Date();
  const recordId = generateRecordId_();

  db.appendRow([
    recordId,
    now,
    sessionId,
    name,
    phone,
    email,
    seniorVeteran,
    brandModel,
    issue,
    pickupLocation,
    CONFIG.DEFAULT_SERVICE_COST,
    '',
    '',
    CONFIG.STATUS_IN_SHOP
  ]);

  const newRow = db.getLastRow();
  db.getRange(newRow, 2).setNumberFormat('yyyy-mm-dd hh:mm AM/PM');
  db.getRange(newRow, 12).setNumberFormat('yyyy-mm-dd hh:mm AM/PM');

  let receiptSent = false;
  if (isFinal) {
    receiptSent = sendCheckInReceipt_(sessionId, email);
  }

  return {
    ok: true,
    recordId,
    sessionId,
    receiptSent,
    message: isFinal ? 'Check-in saved and receipt sent.' : 'Item saved. Add another item.'
  };
}

/**
 * Search Google Sheet by phone.
 * Returns only rows where Check Out Date is blank and status is not Checked Out.
 */
function searchOpenItemsByPhone(phoneInput) {
  const phone = normalizePhoneOrThrow_(phoneInput);
  const db = getDatabaseSheet_(getSpreadsheet_());
  const rows = getDataObjects_(db);

  const items = rows
    .filter(row => normalizePhone_(row['Phone Number']) === phone)
    .filter(row => isBlank_(row['Check Out Date']))
    .filter(row => String(row['Status'] || '').trim() !== CONFIG.STATUS_CHECKED_OUT)
    .map(row => ({
      recordId: String(row['Record ID'] || ''),
      checkInTimestamp: formatDateTime_(row['Check In Timestamp']),
      name: String(row['Name'] || ''),
      phoneNumber: String(row['Phone Number'] || ''),
      email: String(row['Email'] || ''),
      brandModel: String(row['Brand/Model'] || ''),
      issue: String(row['Issue'] || ''),
      pickupLocation: String(row['Pickup Location'] || ''),
      serviceCost: row['Service Cost'] === '' || row['Service Cost'] == null ? '' : String(row['Service Cost']),
      status: String(row['Status'] || CONFIG.STATUS_IN_SHOP)
    }));

  return { ok: true, phone, count: items.length, items };
}

/**
 * Update selected rows with checkout date, payment method, and status.
 */
function submitCheckOut(payload) {
  payload = payload || {};

  const phone = normalizePhoneOrThrow_(payload.phone);
  const inputItems = Array.isArray(payload.items) ? payload.items : [];

  const selected = inputItems
    .filter(item => String(item.checkOut || '').trim().toLowerCase() === 'yes')
    .map(item => ({
      recordId: requireText_(item.recordId, 'Record ID'),
      paymentMethod: requireChoice_(item.paymentMethod, CONFIG.PAYMENT_METHODS, 'Payment Method')
    }));

  if (!selected.length) {
    throw new Error('Please select at least one item to check out.');
  }

  const selectedMap = {};
  selected.forEach(item => selectedMap[item.recordId] = item.paymentMethod);

  const db = getDatabaseSheet_(getSpreadsheet_());
  const values = db.getDataRange().getValues();

  if (values.length < 2) throw new Error('No records found.');

  const headers = values[0].map(String);
  const idx = makeIndexMap_(headers);
  const now = new Date();
  const updatedItems = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const recordId = String(row[idx['Record ID']] || '').trim();
    const rowPhone = normalizePhone_(row[idx['Phone Number']]);
    const currentCheckoutDate = row[idx['Check Out Date']];
    const currentStatus = String(row[idx['Status']] || '').trim();

    if (
      selectedMap[recordId] &&
      rowPhone === phone &&
      isBlank_(currentCheckoutDate) &&
      currentStatus !== CONFIG.STATUS_CHECKED_OUT
    ) {
      const paymentMethod = selectedMap[recordId];
      const sheetRow = r + 1;

      db.getRange(sheetRow, idx['Check Out Date'] + 1).setValue(now);
      db.getRange(sheetRow, idx['Payment Method'] + 1).setValue(paymentMethod);
      db.getRange(sheetRow, idx['Status'] + 1).setValue(CONFIG.STATUS_CHECKED_OUT);

      updatedItems.push({
        recordId,
        checkInTimestamp: formatDateTime_(row[idx['Check In Timestamp']]),
        checkOutDate: formatDateTime_(now),
        name: String(row[idx['Name']] || ''),
        phoneNumber: String(row[idx['Phone Number']] || ''),
        email: String(row[idx['Email']] || ''),
        brandModel: String(row[idx['Brand/Model']] || ''),
        issue: String(row[idx['Issue']] || ''),
        pickupLocation: String(row[idx['Pickup Location']] || ''),
        serviceCost: row[idx['Service Cost']] === '' || row[idx['Service Cost']] == null ? '' : String(row[idx['Service Cost']]),
        paymentMethod
      });
    }
  }

  if (!updatedItems.length) {
    throw new Error('No matching open items were found. The item may already be checked out.');
  }

  sendCheckOutReceipt_(updatedItems);

  return {
    ok: true,
    updatedCount: updatedItems.length,
    receiptSent: true,
    message: `${updatedItems.length} item(s) checked out successfully.`
  };
}

function getDashboardSummary() {
  const rows = getDataObjects_(getDatabaseSheet_(getSpreadsheet_()));
  const total = rows.length;
  const inShop = rows.filter(r => String(r['Status'] || '') === CONFIG.STATUS_IN_SHOP && isBlank_(r['Check Out Date'])).length;
  const checkedOut = rows.filter(r => String(r['Status'] || '') === CONFIG.STATUS_CHECKED_OUT || !isBlank_(r['Check Out Date'])).length;
  return { ok: true, total, inShop, checkedOut };
}

/* ------------------------------ setup helpers ----------------------------- */

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);

  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('Spreadsheet not connected. Run setup() first.');
  return active;
}

function getDatabaseSheet_(ss) {
  const sheet = ss.getSheetByName(CONFIG.DB_SHEET_NAME);
  if (!sheet) throw new Error(`Missing sheet "${CONFIG.DB_SHEET_NAME}". Run setup() first.`);
  return sheet;
}

function getOrCreateSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function setupDatabaseSheet_(sheet) {
  sheet.getRange(1, 1, 1, CONFIG.HEADERS.length).setValues([CONFIG.HEADERS]);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, CONFIG.HEADERS.length).setFontWeight('bold').setBackground('#d9ead3');
  sheet.getRange('B:B').setNumberFormat('yyyy-mm-dd hh:mm AM/PM');
  sheet.getRange('L:L').setNumberFormat('yyyy-mm-dd hh:mm AM/PM');
  sheet.autoResizeColumns(1, CONFIG.HEADERS.length);

  const maxRows = Math.max(sheet.getMaxRows() - 1, 1);
  setColumnValidation_(sheet, 'G', CONFIG.YES_NO_OPTIONS, maxRows);
  setColumnValidation_(sheet, 'J', CONFIG.PICKUP_LOCATIONS, maxRows);
  setColumnValidation_(sheet, 'M', CONFIG.PAYMENT_METHODS, maxRows);
  setColumnValidation_(sheet, 'N', [CONFIG.STATUS_IN_SHOP, CONFIG.STATUS_CHECKED_OUT], maxRows);

  if (!sheet.getFilter()) {
    sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), CONFIG.HEADERS.length).createFilter();
  }
}

function setupSettingsSheet_(sheet) {
  const values = [
    ['Business Name', 'Equipment Service'],
    ['Logo URL', ''],
    ['Receipt From Name', 'Equipment Service'],
    ['Support Email', Session.getActiveUser().getEmail() || ''],
    ['Check-In Receipt Subject', 'Equipment check-in receipt'],
    ['Check-Out Receipt Subject', 'Equipment check-out receipt']
  ];

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, values.length, 2).setValues(values);
  }

  sheet.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#cfe2f3');
  sheet.autoResizeColumns(1, 2);
}

function setupActiveViewSheet_(sheet) {
  sheet.clear();
  sheet.getRange('A1').setFormula(
    `=QUERY('${CONFIG.DB_SHEET_NAME}'!A:N,"select A,B,D,E,F,G,H,I,J,K,L,M,N where N='${CONFIG.STATUS_IN_SHOP}'",1)`
  );
  sheet.setFrozenRows(1);
  sheet.getRange('A1:N1').setFontWeight('bold').setBackground('#d9ead3');
  sheet.autoResizeColumns(1, 14);
}

function setupCheckedOutViewSheet_(sheet) {
  sheet.clear();
  sheet.getRange('A1').setFormula(
    `=QUERY('${CONFIG.DB_SHEET_NAME}'!A:N,"select A,B,D,E,F,G,H,I,J,K,L,M,N where N='${CONFIG.STATUS_CHECKED_OUT}'",1)`
  );
  sheet.setFrozenRows(1);
  sheet.getRange('A1:N1').setFontWeight('bold').setBackground('#f4cccc');
  sheet.autoResizeColumns(1, 14);
}

function setupDashboardSheet_(sheet) {
  sheet.clear();
  const rows = [
    ['Metric', 'Value'],
    ['Total Records', `=COUNTA('${CONFIG.DB_SHEET_NAME}'!A2:A)`],
    ['Currently In Shop', `=COUNTIF('${CONFIG.DB_SHEET_NAME}'!N:N,"${CONFIG.STATUS_IN_SHOP}")`],
    ['Checked Out', `=COUNTIF('${CONFIG.DB_SHEET_NAME}'!N:N,"${CONFIG.STATUS_CHECKED_OUT}")`],
    ['Missing Service Cost', `=COUNTIFS('${CONFIG.DB_SHEET_NAME}'!N:N,"${CONFIG.STATUS_IN_SHOP}",'${CONFIG.DB_SHEET_NAME}'!K:K,"")`]
  ];
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  sheet.getRange('A1:B1').setFontWeight('bold').setBackground('#cfe2f3');
  sheet.autoResizeColumns(1, 2);
}

function setColumnValidation_(sheet, columnLetter, options, maxRows) {
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(options, true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(`${columnLetter}2:${columnLetter}${maxRows + 1}`).setDataValidation(rule);
}

/* ------------------------------ data helpers ------------------------------ */

function getDataObjects_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(String);
  return values.slice(1)
    .filter(row => row.some(cell => !isBlank_(cell)))
    .map(row => {
      const obj = {};
      headers.forEach((h, i) => obj[h] = row[i]);
      return obj;
    });
}

function makeIndexMap_(headers) {
  const idx = {};
  headers.forEach((h, i) => idx[String(h).trim()] = i);
  CONFIG.HEADERS.forEach(h => {
    if (idx[h] == null) throw new Error(`Required column "${h}" is missing. Run setup() again.`);
  });
  return idx;
}

function getSettings_() {
  const fallback = {
    businessName: 'Equipment Service',
    logoUrl: '',
    receiptFromName: 'Equipment Service',
    supportEmail: '',
    checkInReceiptSubject: 'Equipment check-in receipt',
    checkOutReceiptSubject: 'Equipment check-out receipt'
  };

  try {
    const sheet = getSpreadsheet_().getSheetByName(CONFIG.SETTINGS_SHEET_NAME);
    if (!sheet || sheet.getLastRow() < 1) return fallback;

    const rows = sheet.getRange(1, 1, sheet.getLastRow(), 2).getValues();
    const map = {};
    rows.forEach(([k, v]) => map[String(k || '').trim()] = String(v || '').trim());

    return {
      businessName: map['Business Name'] || fallback.businessName,
      logoUrl: normalizeLogoUrl_(map['Logo URL'] || fallback.logoUrl),
      receiptFromName: map['Receipt From Name'] || fallback.receiptFromName,
      supportEmail: map['Support Email'] || fallback.supportEmail,
      checkInReceiptSubject: map['Check-In Receipt Subject'] || fallback.checkInReceiptSubject,
      checkOutReceiptSubject: map['Check-Out Receipt Subject'] || fallback.checkOutReceiptSubject
    };
  } catch (err) {
    return fallback;
  }
}

/* ---------------------------- validation helpers --------------------------- */

function requireText_(value, label) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} is required.`);
  return text;
}

function requireEmail_(value) {
  const email = requireText_(value, 'Email');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }
  return email;
}

function requireChoice_(value, allowed, label) {
  const text = requireText_(value, label);
  if (!allowed.includes(text)) throw new Error(`${label} must be one of: ${allowed.join(', ')}.`);
  return text;
}

function normalizePhone_(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits;
}

function normalizePhoneOrThrow_(phone) {
  const digits = normalizePhone_(phone);
  if (digits.length !== 10) throw new Error('Please enter a valid 10-digit phone number.');
  return digits;
}

/** Store phone in Sheet as xxx-xxx-xxxx; search still uses normalizePhone_. */
function formatPhoneForSheet_(digits10) {
  const digits = normalizePhone_(digits10);
  if (digits.length !== 10) throw new Error('Please enter a valid 10-digit phone number.');
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function isBlank_(value) {
  return value === '' || value == null || String(value).trim() === '';
}

/* ------------------------------ email helpers ------------------------------ */

function sendCheckInReceipt_(sessionId, email) {
  const rows = getDataObjects_(getDatabaseSheet_(getSpreadsheet_()));
  const settings = getSettings_();

  const items = rows
    .filter(r => String(r['Session ID'] || '') === sessionId)
    .filter(r => String(r['Email'] || '').trim().toLowerCase() === String(email || '').trim().toLowerCase())
    .map(r => ({
      recordId: String(r['Record ID'] || ''),
      checkInTimestamp: formatDateTime_(r['Check In Timestamp']),
      name: String(r['Name'] || ''),
      phoneNumber: String(r['Phone Number'] || ''),
      email: String(r['Email'] || ''),
      brandModel: String(r['Brand/Model'] || ''),
      issue: String(r['Issue'] || ''),
      pickupLocation: String(r['Pickup Location'] || ''),
      status: String(r['Status'] || CONFIG.STATUS_IN_SHOP)
    }));

  if (!items.length) return false;

  MailApp.sendEmail({
    to: email,
    subject: settings.checkInReceiptSubject || 'Equipment check-in receipt',
    htmlBody: buildCheckInReceiptHtml_(items, settings),
    body: buildCheckInReceiptPlain_(items, settings),
    name: settings.receiptFromName || settings.businessName || 'Equipment Service'
  });

  return true;
}

function sendCheckOutReceipt_(items) {
  if (!items || !items.length) return false;

  const settings = getSettings_();
  const groups = {};

  items.forEach(item => {
    const email = String(item.email || '').trim();
    if (!groups[email]) groups[email] = [];
    groups[email].push(item);
  });

  Object.keys(groups).forEach(email => {
    if (!email) return;
    MailApp.sendEmail({
      to: email,
      subject: settings.checkOutReceiptSubject || 'Equipment check-out receipt',
      htmlBody: buildCheckOutReceiptHtml_(groups[email], settings),
      body: buildCheckOutReceiptPlain_(groups[email], settings),
      name: settings.receiptFromName || settings.businessName || 'Equipment Service'
    });
  });

  return true;
}

function buildCheckInReceiptHtml_(items, settings) {
  const customer = items[0] || {};
  const rows = items.map(item => `
    <tr>
      <td>${escapeHtml_(item.recordId)}</td>
      <td>${escapeHtml_(item.brandModel)}</td>
      <td>${escapeHtml_(item.issue)}</td>
      <td>${escapeHtml_(item.pickupLocation)}</td>
      <td>${escapeHtml_(item.checkInTimestamp)}</td>
      <td>${escapeHtml_(item.status)}</td>
    </tr>
  `).join('');

  return `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#222;">
      ${settings.logoUrl ? `<img src="${escapeHtml_(settings.logoUrl)}" alt="Logo" style="max-width:220px;margin-bottom:16px;">` : ''}
      <h2>${escapeHtml_(settings.businessName || 'Equipment Service')}</h2>
      <p>Hi ${escapeHtml_(customer.name)},</p>
      <p>Thank you. We received the following item(s):</p>
      <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:900px;">
        <thead>
          <tr style="background:#f2f2f2;">
            <th>Record ID</th>
            <th>Brand/Model</th>
            <th>Issue</th>
            <th>Pickup Location</th>
            <th>Check-In Date</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p>Phone: ${escapeHtml_(customer.phoneNumber)}</p>
      <p>If you have questions, please contact us${settings.supportEmail ? ` at ${escapeHtml_(settings.supportEmail)}` : ''}.</p>
    </div>
  `;
}

function buildCheckInReceiptPlain_(items, settings) {
  const lines = [
    `${settings.businessName || 'Equipment Service'} - Check-In Receipt`,
    '',
    `Customer: ${items[0].name}`,
    `Phone: ${items[0].phoneNumber}`,
    '',
    'Items:'
  ];
  items.forEach(item => lines.push(`- ${item.recordId} | ${item.brandModel} | ${item.issue} | ${item.pickupLocation} | ${item.checkInTimestamp}`));
  return lines.join('\n');
}

function buildCheckOutReceiptHtml_(items, settings) {
  const customer = items[0] || {};
  const rows = items.map(item => `
    <tr>
      <td>${escapeHtml_(item.recordId)}</td>
      <td>${escapeHtml_(item.brandModel)}</td>
      <td>${escapeHtml_(item.serviceCost || 'Not entered')}</td>
      <td>${escapeHtml_(item.paymentMethod)}</td>
      <td>${escapeHtml_(item.checkOutDate)}</td>
    </tr>
  `).join('');

  return `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#222;">
      ${settings.logoUrl ? `<img src="${escapeHtml_(settings.logoUrl)}" alt="Logo" style="max-width:220px;margin-bottom:16px;">` : ''}
      <h2>${escapeHtml_(settings.businessName || 'Equipment Service')}</h2>
      <p>Hi ${escapeHtml_(customer.name)},</p>
      <p>Your selected item(s) have been checked out:</p>
      <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:900px;">
        <thead>
          <tr style="background:#f2f2f2;">
            <th>Record ID</th>
            <th>Brand/Model</th>
            <th>Service Cost</th>
            <th>Payment Method</th>
            <th>Check-Out Date</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p>Thank you.</p>
    </div>
  `;
}

function buildCheckOutReceiptPlain_(items, settings) {
  const lines = [
    `${settings.businessName || 'Equipment Service'} - Check-Out Receipt`,
    '',
    `Customer: ${items[0].name}`,
    `Phone: ${items[0].phoneNumber}`,
    '',
    'Checked-out items:'
  ];
  items.forEach(item => lines.push(`- ${item.recordId} | ${item.brandModel} | Cost: ${item.serviceCost || 'Not entered'} | ${item.paymentMethod} | ${item.checkOutDate}`));
  return lines.join('\n');
}

/* ------------------------------- misc helpers ------------------------------ */

function generateRecordId_() {
  const ts = Utilities.formatDate(new Date(), getTimeZone_(), 'yyyyMMdd-HHmmss');
  const random = Math.floor(1000 + Math.random() * 9000);
  return `EQ-${ts}-${random}`;
}

function formatDateTime_(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return String(value);
  return Utilities.formatDate(date, getTimeZone_(), 'yyyy-MM-dd hh:mm a');
}

function getTimeZone_() {
  return Session.getScriptTimeZone() || 'America/Chicago';
}

/**
 * Turn Google Drive share links into a URL that works in <img> tags.
 * Paste any of these in Settings > Logo URL:
 * - Full share link (drive.google.com/file/d/...)
 * - File ID only
 * - Direct image URL (https://...png/jpg)
 */
function normalizeLogoUrl_(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';

  if (/^[a-zA-Z0-9_-]{20,}$/.test(raw) && !raw.includes('://')) {
    return driveImageUrl_(raw);
  }

  if (!/^https?:\/\//i.test(raw)) return raw;

  const fileId = extractDriveFileId_(raw);
  if (fileId) return driveImageUrl_(fileId);

  return raw;
}

function extractDriveFileId_(url) {
  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]+)/i,
    /\/d\/([a-zA-Z0-9_-]+)/i,
    /[?&]id=([a-zA-Z0-9_-]+)/i
  ];
  for (let i = 0; i < patterns.length; i++) {
    const match = url.match(patterns[i]);
    if (match) return match[1];
  }
  return '';
}

function driveImageUrl_(fileId) {
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
}

function escapeHtml_(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
