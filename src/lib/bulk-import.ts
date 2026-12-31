// Parsing and validation for the bulk customer upload.

export interface BulkRow {
  rowNum: number; // row number as seen in the spreadsheet
  name: string;
  email: string;
  phone: string;
  password: string;
  expat_type: 'new' | 'existing';
  allocated_car: string;
  car_registration_number: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  errors: string[];
}

// CSV/Excel column aliases (case-insensitive)
const COL_MAP: Record<string, string> = {
  name: 'name', 'full name': 'name', fullname: 'name',
  email: 'email', 'e-mail': 'email',
  phone: 'phone', mobile: 'phone', 'phone number': 'phone',
  password: 'password', pass: 'password',
  expat: 'expat_type', 'expat type': 'expat_type', expattype: 'expat_type',
  'allocated car': 'allocated_car', allocatedcar: 'allocated_car', car: 'allocated_car',
  'registration number': 'car_registration_number', 'car registration number': 'car_registration_number',
  registration: 'car_registration_number', 'reg number': 'car_registration_number',
  'start date': 'start_date', startdate: 'start_date', start: 'start_date',
  'end date': 'end_date', enddate: 'end_date', end: 'end_date',
  'active status': 'is_active', active: 'is_active', status: 'is_active', isactive: 'is_active',
};

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  text = text.replace(/^\uFEFF/, ''); // Excel adds a byte-order mark
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') { cell += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      row.push(cell); cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c.trim())) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) { row.push(cell); if (row.some(c => c.trim())) rows.push(row); }
  return rows;
}

// Excel stores dates as days since 1899-12-30
function toDate(value: unknown): string {
  if (typeof value === 'number') {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000).toISOString().slice(0, 10);
  }
  return String(value ?? '').trim();
}

const isValidDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

/** Turns raw sheet rows (header row first) into validated customer rows. */
export function toBulkRows(sheet: unknown[][], existingEmails: string[]): BulkRow[] {
  if (sheet.length < 2) return [];
  const headers = sheet[0].map(h => COL_MAP[String(h).trim().toLowerCase()]);
  const seen = new Set(existingEmails.map(e => e.toLowerCase()));

  return sheet.slice(1)
    .map((cells, i) => ({ cells, rowNum: i + 2 }))
    .filter(({ cells }) => cells.some(c => String(c ?? '').trim()))
    .map(({ cells, rowNum }) => {
      const raw: Record<string, unknown> = {};
      headers.forEach((key, i) => { if (key) raw[key] = cells[i]; });
      const text = (key: string) => String(raw[key] ?? '').trim();

      const row: BulkRow = {
        rowNum,
        name: text('name'),
        email: text('email'),
        phone: text('phone'),
        password: text('password'),
        expat_type: text('expat_type').toLowerCase() === 'new' ? 'new' : 'existing',
        allocated_car: text('allocated_car'),
        car_registration_number: text('car_registration_number'),
        start_date: toDate(raw.start_date),
        end_date: toDate(raw.end_date),
        is_active: !['false', '0', 'no', 'n', 'inactive'].includes(text('is_active').toLowerCase()),
        errors: [],
      };

      if (!row.name) row.errors.push('Name required');
      if (!row.email) row.errors.push('Email required');
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) row.errors.push('Invalid email');
      else if (seen.has(row.email.toLowerCase())) row.errors.push('Duplicate email');
      else seen.add(row.email.toLowerCase());
      if (!row.phone) row.errors.push('Phone required');
      if ((row.password || row.phone).length < 6) row.errors.push('Password/phone must be at least 6 characters');
      if (row.start_date && !isValidDate(row.start_date)) row.errors.push('Start date must be YYYY-MM-DD');
      if (row.end_date && !isValidDate(row.end_date)) row.errors.push('End date must be YYYY-MM-DD');

      return row;
    });
}
