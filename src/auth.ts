/**
 * Staff emails allowed to use billing at staff.xzecure.com.
 * These match identities already used in the marketing site's Admin UI
 * and Firestore rules. Update this list (or switch to Firebase custom
 * claims) when the staff roster changes.
 */
export const ALLOWED_STAFF_EMAILS = [
  "xzecure2022@gmail.com",
  "kenil0703@gmail.com",
  "xzebitop@xzecure.com",
  "xzecurestaff@xzecure.com",
];

export function isAllowedStaffEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ALLOWED_STAFF_EMAILS.includes(email.trim().toLowerCase());
}
