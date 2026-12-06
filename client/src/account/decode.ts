import {
  sanitizeAvatar,
  sanitizeDeckLines,
  sanitizeProfile,
  type AdminJobRunResponse,
  type AdminJobStatus,
  type AdminOverviewResponse,
  type AdminUserRow,
  type ApiErrorBody,
  type AuthResponse,
  type MatchCard,
  type MatchesResponse,
  type MeResponse,
  type MonthlyReadings,
  type PricesResponse,
  type ProfilePutResponse,
  type ProfileResponse,
  type SyncChange,
  type SyncResponse,
  type SyncTable,
  type UserDeckResponse,
  type UserListsResponse,
  type UsersResponse,
} from '@mtg/shared';
import { sanitizePublicTradelist, sanitizePublicWishlist } from '../trade/validate.js';
import { absent, arr, bool, list, Malformed, num, orNull, rec, str, type Decoder } from '../util/decode.js';

// One decoder per reply the accounts API sends. `request` in api.ts takes one
// as a required argument, so no call site can read a reply without it.
//
// Two rules, by who wrote the data:
//   - What the server builds itself (envelopes, counts, cursors, the admin
//     view) is strict: a missing or mistyped field throws Malformed and the
//     whole reply is refused. Guessing a default for a sync cursor is how rows
//     get lost.
//   - What another user wrote (published lists, profiles, deck lines) goes
//     through the shared sanitizers, which drop a bad entry and keep the rest,
//     the same as a trade offer from a stranger.
//
// Decoders build a new object from the fields they know, so a key this build
// has never heard of is dropped here and cannot surprise anything downstream.

const TOP = 'reply';

/** The server's own error codes. A Record so a code added to the type has to be added here. */
const ERROR_CODES: Record<ApiErrorBody['error'], true> = {
  bad_request: true,
  invalid_credentials: true,
  invalid_invite: true,
  username_taken: true,
  unauthorized: true,
  forbidden: true,
  job_failed: true,
  not_found: true,
  rate_limited: true,
  registration_closed: true,
  too_large: true,
  server_error: true,
};

/**
 * The body of a non-2xx reply, or null when it is not one of ours (a proxy's
 * error page). A code this build does not know reads as server_error; its
 * message is still the server's own words.
 */
export function decodeErrorBody(raw: unknown): ApiErrorBody | null {
  if (!raw || typeof raw !== 'object') return null;
  const { error, message } = raw as { error?: unknown; message?: unknown };
  if (typeof message !== 'string' || !message) return null;
  const known = typeof error === 'string' && Object.hasOwn(ERROR_CODES, error);
  return { error: known ? (error as ApiErrorBody['error']) : 'server_error', message: message.slice(0, 500) };
}

export const decodeAuth: Decoder<AuthResponse> = (raw) => {
  const r = rec(raw, TOP);
  const token = str(r.token, 'token');
  const username = str(r.username, 'username');
  if (!token) throw new Malformed('token', 'a token');
  if (!username) throw new Malformed('username', 'a username');
  return { token, username };
};

export const decodeOk: Decoder<{ ok: boolean }> = (raw) => ({ ok: bool(rec(raw, TOP).ok, 'ok') });

export const decodeMe: Decoder<MeResponse> = (raw) => {
  const r = rec(raw, TOP);
  const me: MeResponse = { username: str(r.username, 'username') };
  // Absent on servers that predate row sync.
  if (!absent(r.sync)) {
    const s = rec(r.sync, 'sync');
    me.sync = { seq: num(s.seq, 'sync.seq') };
    if (!absent(s.usage)) {
      const u = rec(s.usage, 'sync.usage');
      me.sync.usage = { rows: num(u.rows, 'sync.usage.rows'), bytes: num(u.bytes, 'sync.usage.bytes') };
    }
  }
  if (r.admin === true) me.admin = true;
  return me;
};

function syncChange(v: unknown, path: string): SyncChange {
  const c = rec(v, path);
  const change: SyncChange = {
    // Not checked against SYNC_TABLES, on purpose: a table added after this
    // build has to reach the engine, which stops its cursor just short of the
    // change so the row is still there to pull after an update.
    tbl: str(c.tbl, `${path}.tbl`) as SyncTable,
    rowId: str(c.rowId, `${path}.rowId`),
    updatedAt: num(c.updatedAt, `${path}.updatedAt`),
  };
  if (c.deleted === true) change.deleted = true;
  // The row itself stays opaque here; the engine sanitizes it per table on apply.
  if (c.row !== undefined) change.row = c.row;
  // Absent from servers older than v0.135.5.
  if (typeof c.seq === 'number') change.seq = c.seq;
  return change;
}

export const decodeSync: Decoder<SyncResponse> = (raw) => {
  const r = rec(raw, TOP);
  const res: SyncResponse = { cursor: num(r.cursor, 'cursor'), changes: list(r.changes, 'changes', syncChange) };
  if (r.hasMore === true) res.hasMore = true;
  if (r.resync === true) res.resync = true;
  return res;
};

export const decodeUsers: Decoder<UsersResponse> = (raw) => ({
  users: list(rec(raw, TOP).users, 'users', (v, path) => {
    const u = rec(v, path);
    return {
      username: str(u.username, `${path}.username`),
      updatedAt: num(u.updatedAt, `${path}.updatedAt`),
      tradelistCount: num(u.tradelistCount, `${path}.tradelistCount`),
      wishlistCount: num(u.wishlistCount, `${path}.wishlistCount`),
      avatar: sanitizeAvatar(u.avatar),
    };
  }),
});

export const decodeUserLists: Decoder<UserListsResponse> = (raw) => {
  const r = rec(raw, TOP);
  return {
    username: str(r.username, 'username'),
    updatedAt: num(r.updatedAt, 'updatedAt'),
    tradelist: sanitizePublicTradelist(arr(r.tradelist, 'tradelist')),
    wishlist: sanitizePublicWishlist(arr(r.wishlist, 'wishlist')),
  };
};

export const decodeProfile: Decoder<ProfileResponse> = (raw) => {
  const r = rec(raw, TOP);
  return {
    username: str(r.username, 'username'),
    updatedAt: num(r.updatedAt, 'updatedAt'),
    profile: sanitizeProfile(rec(r.profile, 'profile')),
  };
};

export const decodeProfilePut: Decoder<ProfilePutResponse> = (raw) => ({
  updatedAt: num(rec(raw, TOP).updatedAt, 'updatedAt'),
});

export const decodeUserDeck: Decoder<UserDeckResponse> = (raw) => {
  const r = rec(raw, TOP);
  const deck: UserDeckResponse = {
    username: str(r.username, 'username'),
    name: str(r.name, 'name').slice(0, 80),
    format: str(r.format, 'format').slice(0, 20),
    updatedAt: num(r.updatedAt, 'updatedAt'),
    lines: sanitizeDeckLines(arr(r.lines, 'lines')),
  };
  if (typeof r.description === 'string' && r.description) deck.description = r.description.slice(0, 1000);
  return deck;
};

function matchCard(v: unknown, path: string): MatchCard {
  const c = rec(v, path);
  return { oracleId: str(c.oracleId, `${path}.oracleId`), name: str(c.name, `${path}.name`) };
}

export const decodeMatches: Decoder<MatchesResponse> = (raw) => ({
  matches: list(rec(raw, TOP).matches, 'matches', (v, path) => {
    const m = rec(v, path);
    return {
      username: str(m.username, `${path}.username`),
      updatedAt: num(m.updatedAt, `${path}.updatedAt`),
      theyWant: list(m.theyWant, `${path}.theyWant`, matchCard),
      iWant: list(m.iWant, `${path}.iWant`, matchCard),
      signature: str(m.signature, `${path}.signature`),
    };
  }),
});

// --- Prices -----------------------------------------------------------------

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
/** Fifty years of months; nothing on record reaches back a tenth of that. */
const MAX_MONTHS = 600;

/** One reading: whole cents, or null for "no reading" and for anything else. */
const cents = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;

/** An optional lane: left out when missing or not a list. */
function lane(v: unknown, max = Infinity): (number | null)[] | undefined {
  return Array.isArray(v) ? v.slice(0, max).map(cents) : undefined;
}

/** The monthly deep history, or undefined when absent or unusable (the daily lanes still stand). */
function monthly(v: unknown): MonthlyReadings | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const m = v as Record<string, unknown>;
  if (typeof m.startMonth !== 'string' || !MONTH_RE.test(m.startMonth)) return undefined;
  const out: MonthlyReadings = { startMonth: m.startMonth };
  for (const key of ['eur', 'usd', 'eurFoil', 'usdFoil'] as const) {
    const cells = lane(m[key], MAX_MONTHS);
    if (cells) out[key] = cells;
  }
  return out;
}

export const decodePrices: Decoder<PricesResponse> = (raw) => {
  const r = rec(raw, TOP);
  const startDay = str(r.startDay, 'startDay');
  if (!DAY_RE.test(startDay)) throw new Malformed('startDay', 'a YYYY-MM-DD day');
  const res: PricesResponse = {
    scryfallId: str(r.scryfallId, 'scryfallId'),
    startDay,
    eur: arr(r.eur, 'eur').map(cents),
    usd: arr(r.usd, 'usd').map(cents),
  };
  // The foil lanes and the monthly history are absent from servers older than
  // v0.198.0 and for printings with nothing of the kind on record.
  const eurFoil = lane(r.eurFoil);
  const usdFoil = lane(r.usdFoil);
  const deep = monthly(r.monthly);
  if (eurFoil) res.eurFoil = eurFoil;
  if (usdFoil) res.usdFoil = usdFoil;
  if (deep) res.monthly = deep;
  return res;
};

// --- Admin panel ------------------------------------------------------------

function jobStatus(v: unknown, path: string): AdminJobStatus {
  const j = rec(v, path);
  return {
    running: bool(j.running, `${path}.running`),
    lastRunAt: orNull(j.lastRunAt, `${path}.lastRunAt`, num),
    lastResult: orNull(j.lastResult, `${path}.lastResult`, str),
    lastError: orNull(j.lastError, `${path}.lastError`, str),
  };
}

function adminUser(v: unknown, path: string): AdminUserRow {
  const u = rec(v, path);
  const n = (key: string) => num(u[key], `${path}.${key}`);
  return {
    username: str(u.username, `${path}.username`),
    createdAt: n('createdAt'),
    lastSeen: orNull(u.lastSeen, `${path}.lastSeen`, num),
    tokens: n('tokens'),
    devices: n('devices'),
    rows: n('rows'),
    bytes: n('bytes'),
    seq: n('seq'),
    tradelistCount: n('tradelistCount'),
    wishlistCount: n('wishlistCount'),
    listsUpdatedAt: orNull(u.listsUpdatedAt, `${path}.listsUpdatedAt`, num),
    admin: bool(u.admin, `${path}.admin`),
  };
}

/** A name-to-count map (sessions by state, relay counters). */
function counts(v: unknown, path: string): Record<string, number> {
  return Object.fromEntries(Object.entries(rec(v, path)).map(([k, n]) => [k, num(n, `${path}.${k}`)]));
}

export const decodeAdminOverview: Decoder<AdminOverviewResponse> = (raw) => {
  const r = rec(raw, TOP);
  const server = rec(r.server, 'server');
  const accounts = rec(r.accounts, 'accounts');
  const live = rec(r.live, 'live');
  const subs = rec(live.syncSubscribers, 'live.syncSubscribers');
  const archive = rec(r.archive, 'archive');
  const deep = rec(archive.monthly, 'archive.monthly');
  const backfill = rec(archive.backfill, 'archive.backfill');
  return {
    server: {
      now: num(server.now, 'server.now'),
      startedAt: num(server.startedAt, 'server.startedAt'),
      nodeVersion: str(server.nodeVersion, 'server.nodeVersion'),
      rssBytes: num(server.rssBytes, 'server.rssBytes'),
      heapUsedBytes: num(server.heapUsedBytes, 'server.heapUsedBytes'),
      accountsDbBytes: num(server.accountsDbBytes, 'server.accountsDbBytes'),
      pricesDbBytes: num(server.pricesDbBytes, 'server.pricesDbBytes'),
      registrationOpen: bool(server.registrationOpen, 'server.registrationOpen'),
      admins: list(server.admins, 'server.admins', str),
    },
    accounts: {
      total: num(accounts.total, 'accounts.total'),
      newLast7d: num(accounts.newLast7d, 'accounts.newLast7d'),
      newLast30d: num(accounts.newLast30d, 'accounts.newLast30d'),
      activeLast7d: num(accounts.activeLast7d, 'accounts.activeLast7d'),
      users: list(accounts.users, 'accounts.users', adminUser),
    },
    live: {
      sessions: counts(live.sessions, 'live.sessions'),
      transfers: num(live.transfers, 'live.transfers'),
      syncSubscribers: { users: num(subs.users, 'live.syncSubscribers.users'), sockets: num(subs.sockets, 'live.syncSubscribers.sockets') },
      counters: counts(live.counters, 'live.counters'),
    },
    archive: {
      lastDay: str(archive.lastDay, 'archive.lastDay'),
      printings: num(archive.printings, 'archive.printings'),
      job: jobStatus(archive.job, 'archive.job'),
      monthly: {
        printings: num(deep.printings, 'archive.monthly.printings'),
        imported: str(deep.imported, 'archive.monthly.imported'),
        job: jobStatus(deep.job, 'archive.monthly.job'),
      },
      backfill: {
        done: str(backfill.done, 'archive.backfill.done'),
        attempts: num(backfill.attempts, 'archive.backfill.attempts'),
      },
    },
  };
};

export const decodeAdminJobRun: Decoder<AdminJobRunResponse> = (raw) => {
  const r = rec(raw, TOP);
  if (r.job !== 'archive' && r.job !== 'monthly') throw new Malformed('job', 'a job name');
  return { job: r.job, result: str(r.result, 'result') };
};

export const decodeAdminRevoke: Decoder<{ ok: boolean; revoked: number }> = (raw) => {
  const r = rec(raw, TOP);
  return { ok: bool(r.ok, 'ok'), revoked: num(r.revoked, 'revoked') };
};
