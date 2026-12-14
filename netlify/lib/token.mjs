// Unguessable per-booking token for the guest's cancel link: HMAC of the booking id.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const tokenFor = (secret, id) => createHmac('sha256', secret).update(id).digest('base64url').slice(0, 24);

export function tokenOk(secret, id, token) {
  const want = Buffer.from(tokenFor(secret, id));
  const got = Buffer.from(String(token));
  return want.length === got.length && timingSafeEqual(want, got);
}
