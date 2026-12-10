import type {
  AdminJobName,
  AdminJobRunResponse,
  AdminOverviewResponse,
  ApiErrorBody,
  AuthResponse,
  LoginRequest,
  MatchesResponse,
  MeResponse,
  PricesResponse,
  ProfilePutRequest,
  ProfilePutResponse,
  ProfileResponse,
  RegisterRequest,
  SyncRequest,
  SyncResponse,
  UserDeckResponse,
  UserListsResponse,
  UserProfile,
  UsersResponse,
} from '@mtg/shared';
import { logError } from '../errorLog.js';
import type { Decoder } from '../util/decode.js';
import { apiUrl } from './config.js';
import {
  decodeAdminJobRun,
  decodeAdminOverview,
  decodeAdminRevoke,
  decodeAuth,
  decodeErrorBody,
  decodeMatches,
  decodeMe,
  decodeOk,
  decodePrices,
  decodeProfile,
  decodeProfilePut,
  decodeSync,
  decodeUserDeck,
  decodeUserLists,
  decodeUsers,
} from './decode.js';

// Typed fetch wrapper for the accounts API. Every failure throws an ApiError:
// a non-2xx reply (whose `body.error` is a stable code the UI can branch on),
// a network failure, and a 2xx reply that is not what the endpoint is supposed
// to send. `friendlyMessage` is safe to show as-is.
//
// Nothing leaves this module as a cast: each call names the decoder for its
// reply (decode.ts), and `request` will not compile without one.

const UNREADABLE = 'The server sent a reply this app could not read. Try again, or update the app.';

export class ApiError extends Error {
  /** HTTP status; 0 = network failure (offline, server down). */
  status: number;
  body: ApiErrorBody | null;
  /**
   * Set when a 2xx reply could not be read: what was wrong with it ("not
   * JSON", or the field and what was expected there). Null otherwise.
   */
  malformed: string | null;

  constructor(status: number, body: ApiErrorBody | null, malformed: string | null = null) {
    super(malformed ? `Unreadable reply: ${malformed}` : (body?.message ?? `Request failed (${status})`));
    this.status = status;
    this.body = body;
    this.malformed = malformed;
  }

  get friendlyMessage(): string {
    if (this.status === 0) return 'Could not reach the server. Check your connection and try again.';
    if (this.malformed) return UNREADABLE;
    return this.body?.message ?? 'Something went wrong on the server. Try again later.';
  }
}

/** What to show for a failed call: the server's own words when it sent any. */
export function apiErrorText(err: unknown, fallback = 'Something went wrong.'): string {
  if (err instanceof ApiError) return err.friendlyMessage;
  return err instanceof Error && err.message ? err.message : fallback;
}

/** The last unreadable reply noted, so a sync retry loop writes one diagnostics line, not one per attempt. */
let lastNoted = '';

/** An unreadable 2xx reply: one line in the diagnostics log, and the error to throw. */
function unreadable(method: string, path: string, status: number, what: string): ApiError {
  const line = `${method} ${path} (${status}): ${what}`;
  if (line !== lastNoted) {
    lastNoted = line;
    logError('api', line);
  }
  return new ApiError(status, null, what);
}

/**
 * Told when the server answers 401 to a call that carried a token: that token
 * is dead, whichever screen happened to ask. One listener, the sync engine,
 * which has the account link end the session (sync/engine.ts). A wrong
 * password is a 401 too, but login carries no token, so it never lands here.
 */
let tokenRefused: (token: string) => void = () => {};

export function onTokenRefused(listener: (token: string) => void): void {
  tokenRefused = listener;
}

async function request<T>(
  path: string,
  decode: Decoder<T>,
  opts: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const method = opts.method ?? 'GET';
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, {
      method,
      headers: {
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, null);
  }
  if (!res.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = decodeErrorBody(await res.json());
    } catch {
      // non-JSON error page (proxy, etc.)
    }
    if (res.status === 401 && opts.token) tokenRefused(opts.token);
    throw new ApiError(res.status, body);
  }
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    // A captive portal or a proxy answering 200 with its own page.
    throw unreadable(method, path, res.status, 'not JSON');
  }
  try {
    return decode(raw);
  } catch (err) {
    throw unreadable(method, path, res.status, err instanceof Error ? err.message : 'unexpected shape');
  }
}

export function register(username: string, password: string, inviteCode: string): Promise<AuthResponse> {
  const body: RegisterRequest = { username, password, inviteCode };
  return request('/register', decodeAuth, { method: 'POST', body });
}

export function login(username: string, password: string): Promise<AuthResponse> {
  const body: LoginRequest = { username, password };
  return request('/login', decodeAuth, { method: 'POST', body });
}

export function logout(token: string): Promise<{ ok: boolean }> {
  return request('/logout', decodeOk, { method: 'POST', token, body: {} });
}

export function me(token: string): Promise<MeResponse> {
  return request('/me', decodeMe, { token });
}

export function deleteAccount(token: string): Promise<{ ok: boolean }> {
  return request('/account', decodeOk, { method: 'DELETE', token });
}

export function sync(token: string, body: SyncRequest): Promise<SyncResponse> {
  return request('/sync', decodeSync, { method: 'POST', token, body });
}

export function listUsers(token: string): Promise<UsersResponse> {
  return request('/users', decodeUsers, { token });
}

export function getUserLists(token: string, username: string): Promise<UserListsResponse> {
  return request(`/users/${encodeURIComponent(username)}/lists`, decodeUserLists, { token });
}

export function getUserProfile(token: string, username: string): Promise<ProfileResponse> {
  return request(`/users/${encodeURIComponent(username)}/profile`, decodeProfile, { token });
}

/** A user's favorited (= browsable) deck, read live from their synced rows. */
export function getUserDeck(token: string, username: string, deckId: string): Promise<UserDeckResponse> {
  return request(`/users/${encodeURIComponent(username)}/decks/${encodeURIComponent(deckId)}`, decodeUserDeck, { token });
}

export function putProfile(token: string, profile: UserProfile): Promise<ProfilePutResponse> {
  return request('/profile', decodeProfilePut, { method: 'PUT', token, body: { profile } satisfies ProfilePutRequest });
}

export function getMatches(token: string): Promise<MatchesResponse> {
  return request('/matches', decodeMatches, { token });
}

/** Server-archived daily price history for one printing (404 = none recorded). */
export function getPrices(token: string, scryfallId: string): Promise<PricesResponse> {
  return request(`/prices/${encodeURIComponent(scryfallId)}`, decodePrices, { token });
}

// --- Admin panel (operator accounts only; 403 for everyone else) -------------

export function adminOverview(token: string): Promise<AdminOverviewResponse> {
  return request('/admin/overview', decodeAdminOverview, { token });
}

export function adminRunJob(token: string, job: AdminJobName): Promise<AdminJobRunResponse> {
  return request(`/admin/jobs/${job}/run`, decodeAdminJobRun, { method: 'POST', token, body: {} });
}

export function adminRevokeTokens(token: string, username: string): Promise<{ ok: boolean; revoked: number }> {
  return request(`/admin/users/${encodeURIComponent(username)}/revoke-tokens`, decodeAdminRevoke, { method: 'POST', token, body: {} });
}

export function adminDeleteUser(token: string, username: string): Promise<{ ok: boolean }> {
  return request(`/admin/users/${encodeURIComponent(username)}`, decodeOk, { method: 'DELETE', token });
}
