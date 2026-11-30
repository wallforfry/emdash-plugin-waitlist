export const MAX_EMAIL_LENGTH = 254;
const EMAIL_SHAPE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** Trims, lowercases and validates an address. Returns null when it is not usable as a recipient. */
export const normalizeEmail = (raw: string): string | null => {
  const email = raw.trim().toLowerCase();
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_SHAPE.test(email) ? email : null;
};
