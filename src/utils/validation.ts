const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeDigits(raw: string): string {
  return raw
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .replace(/[\s\-()]/g, '')
    .trim();
}

export interface NationalIdValidationResult {
  valid: boolean;
  normalized: string;
  errorCode?: 'REQUIRED' | 'LENGTH' | 'FORMAT' | 'DATE';
}

const VALID_EGYPT_GOV_CODES = new Set([
  '01', '02', '03', '04', '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '22', '23', '24', '25', '26', '27', '28', '29', '31', '32', '33', '34', '35', '88',
]);

export function validateEgyptianNationalId(raw: string): NationalIdValidationResult {
  const normalized = normalizeDigits(raw);
  if (!normalized) {
    return { valid: false, normalized, errorCode: 'REQUIRED' };
  }
  if (normalized.length !== 14) {
    return { valid: false, normalized, errorCode: 'LENGTH' };
  }
  if (!/^[23]\d{13}$/.test(normalized)) {
    return { valid: false, normalized, errorCode: 'FORMAT' };
  }

  const month = Number(normalized.slice(3, 5));
  const day = Number(normalized.slice(5, 7));
  const govCode = normalized.slice(7, 9);

  if (month < 1 || month > 12 || day < 1 || day > 31 || !VALID_EGYPT_GOV_CODES.has(govCode)) {
    return { valid: false, normalized, errorCode: 'DATE' };
  }

  return { valid: true, normalized };
}

export function validateEgyptianPhone(raw: string): { valid: boolean; normalized: string } {
  let normalized = normalizeDigits(raw);
  if (normalized.startsWith('+20')) {
    normalized = '0' + normalized.slice(3);
  } else if (normalized.startsWith('0020')) {
    normalized = '0' + normalized.slice(4);
  } else if (normalized.startsWith('20') && normalized.length === 12) {
    normalized = '0' + normalized.slice(2);
  }
  return {
    valid: /^01[0125]\d{8}$/.test(normalized),
    normalized,
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(value);
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateRegistrationId(): string {
  const year = new Date().getFullYear();
  const randomBuffer = new Uint32Array(1);
  window.crypto.getRandomValues(randomBuffer);
  const num = 10000 + (randomBuffer[0] % 90000);
  return `HL-TKH-${year}-${num}`;
}

export function maskNationalId(nationalId: string): string {
  if (!nationalId || nationalId.length < 4) return '••••••••••••••';
  return `••••••••••${nationalId.slice(-4)}`;
}

export function maskPhone(phone: string): string {
  if (!phone || phone.length < 7) return '•••••••••••';
  return `${phone.slice(0, 3)}••••${phone.slice(-4)}`;
}
