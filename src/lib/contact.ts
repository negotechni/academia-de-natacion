/**
 * Helpers for 1-tap phone call (tel:) and WhatsApp (wa.me) links.
 * Safe for international or local numbers formatted with spaces, dashes, or parentheses.
 */
export function normalizePhoneDigits(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.replace(/[^\d]/g, "");
}

export function buildTelHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.trim().replace(/[^\d+]/g, "");
  return cleaned.length >= 6 ? `tel:${cleaned}` : null;
}

export function buildWhatsAppHref(
  phone: string | null | undefined,
  message?: string
): string | null {
  const digits = normalizePhoneDigits(phone);
  if (digits.length < 7) return null;
  const textParam = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${digits}${textParam}`;
}
