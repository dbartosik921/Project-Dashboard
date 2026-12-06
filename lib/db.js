// Neon (Postgres) access and schema. Tables are created on first use.
import { neon } from '@neondatabase/serverless';

let _query = null;

/** Test hook: swap in another query function `(text, params) => rows`. */
export function setQuery(fn) { _query = fn; schemaReady = null; }

export async function q(text, params = []) {
  if (!_query) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw Object.assign(new Error('Database is not connected (DATABASE_URL is not set).'), { status: 500 });
    const sql = neon(url);
    _query = (t, p) => sql.query(t, p);
  }
  return _query(text, params);
}

const SCHEMA = [
  `create table if not exists pm_projects (
    id text primary key,
    name text not null,
    description text not null default '',
    color text not null default 'teal',
    pinned boolean not null default false,
    archived boolean not null default false,
    position double precision not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  // project_id null = Inbox (quick capture not yet filed)
  `create table if not exists pm_items (
    id text primary key,
    project_id text references pm_projects(id) on delete cascade,
    title text not null,
    notes text not null default '',
    type text not null default 'task',
    status text not null default 'ideas',
    priority text not null default 'normal',
    position double precision not null default 0,
    archived boolean not null default false,
    completed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists pm_items_project on pm_items (project_id, status, position)`,
  `create table if not exists pm_checklist (
    id text primary key,
    item_id text not null references pm_items(id) on delete cascade,
    text text not null,
    done boolean not null default false,
    position double precision not null default 0,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists pm_checklist_item on pm_checklist (item_id, position)`,
  `create table if not exists pm_activity (
    id bigserial primary key,
    project_id text,
    item_id text,
    action text not null,
    detail text not null default '',
    at timestamptz not null default now()
  )`,
  `create index if not exists pm_activity_project on pm_activity (project_id, at desc)`,
  `create index if not exists pm_activity_at on pm_activity (at desc)`,
  `create table if not exists pm_auth (
    id int primary key default 1 check (id = 1),
    email text not null,
    pw_hash text,
    session_version int not null default 1,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists pm_login_attempts (
    ip text not null,
    at timestamptz not null default now()
  )`,
  `create index if not exists pm_login_attempts_at on pm_login_attempts (at)`,
];

let schemaReady = null;
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => { for (const s of SCHEMA) await q(s); })()
      .catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

export const TYPES = ['idea', 'task', 'feature', 'bug'];
export const STATUSES = ['ideas', 'planned', 'in_progress', 'done'];
export const PRIORITIES = ['low', 'normal', 'high'];
export const COLORS = ['teal', 'purple', 'coral', 'blue', 'amber', 'pink', 'green', 'gray'];

export const logActivity = (projectId, itemId, action, detail = '') =>
  q('insert into pm_activity (project_id, item_id, action, detail) values ($1, $2, $3, $4)', [projectId, itemId, action, String(detail).slice(0, 300)]);
