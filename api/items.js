import { q, TYPES, STATUSES, PRIORITIES, logActivity } from '../lib/db.js';
import { route, newId, bad, str, oneOf, num, bool } from '../lib/api.js';

const ITEM_SQL = `
  select i.*, coalesce((
    select json_agg(json_build_object('id', c.id, 'text', c.text, 'done', c.done, 'position', c.position) order by c.position)
    from pm_checklist c where c.item_id = i.id), '[]'::json) as checklist
  from pm_items i`;

const scope = (projectId) => projectId ? ['project_id = $1', [projectId]] : ['project_id is null', []];

async function endPosition(projectId, status) {
  const [where, vals] = scope(projectId);
  vals.push(status);
  const [r] = await q(`select coalesce(max(position), 0) + 1 as p from pm_items where ${where} and status = $${vals.length}`, vals);
  return Number(r.p);
}

async function checkProject(projectId) {
  if (!projectId) return null;
  const rows = await q('select id from pm_projects where id = $1', [projectId]);
  if (!rows.length) throw bad('Project not found.', 404);
  return projectId;
}

const touch = (projectId) => projectId && q('update pm_projects set updated_at = now() where id = $1', [projectId]);

export default route({
  // ?project=<id>|inbox  [&archived=1]   or   ?id=<itemId>
  async GET({ query }) {
    if (query.id) {
      const [item] = await q(`${ITEM_SQL} where i.id = $1`, [query.id]);
      if (!item) throw bad('Item not found.', 404);
      return { item };
    }
    const projectId = query.project && query.project !== 'inbox' ? query.project : null;
    const [where, vals] = scope(projectId);
    vals.push(query.archived === '1');
    const items = await q(`${ITEM_SQL} where i.${where} and i.archived = $${vals.length} order by i.status, i.position`, vals);
    return { items };
  },

  async POST({ body }) {
    const projectId = await checkProject(str(body.project_id, { name: 'Project' }) || null);
    const title = str(body.title, { max: 200, required: true, name: 'Title' });
    const type = oneOf(body.type, TYPES, 'Type') ?? 'task';
    const status = oneOf(body.status, STATUSES, 'Status') ?? (type === 'idea' ? 'ideas' : 'planned');
    const priority = oneOf(body.priority, PRIORITIES, 'Priority') ?? 'normal';
    const notes = str(body.notes, { max: 10000, name: 'Notes' }) ?? '';
    const id = newId();
    const position = await endPosition(projectId, status);
    const [item] = await q(`insert into pm_items (id, project_id, title, notes, type, status, priority, position, completed_at)
      values ($1, $2, $3, $4, $5, $6, $7, $8, case when $6 = 'done' then now() end) returning *, '[]'::json as checklist`,
      [id, projectId, title, notes, type, status, priority, position]);
    await touch(projectId);
    await logActivity(projectId, id, 'item_created', title);
    return { item };
  },

  async PATCH({ query, body }) {
    const id = str(query.id, { required: true, name: 'id' });
    const [cur] = await q('select * from pm_items where id = $1', [id]);
    if (!cur) throw bad('Item not found.', 404);

    const f = {
      title: str(body.title, { max: 200, name: 'Title' }),
      notes: str(body.notes, { max: 10000, name: 'Notes' }),
      type: oneOf(body.type, TYPES, 'Type'),
      status: oneOf(body.status, STATUSES, 'Status'),
      priority: oneOf(body.priority, PRIORITIES, 'Priority'),
      position: num(body.position, 'Position'),
      archived: bool(body.archived),
    };
    if (f.title === '') throw bad('Title is required.');
    if ('project_id' in body) f.project_id = await checkProject(str(body.project_id, { name: 'Project' }) || null);

    const projectId = f.project_id !== undefined ? f.project_id : cur.project_id;
    const status = f.status ?? cur.status;
    const moved = (f.project_id !== undefined && f.project_id !== cur.project_id) || status !== cur.status;
    if (moved && f.position === undefined) f.position = await endPosition(projectId, status);

    const sets = [], vals = [];
    for (const [k, v] of Object.entries(f)) if (v !== undefined) { vals.push(v); sets.push(`${k} = $${vals.length}`); }
    if (!sets.length) throw bad('Nothing to update.');
    if (f.status !== undefined && f.status !== cur.status) sets.push(f.status === 'done' ? 'completed_at = now()' : 'completed_at = null');
    vals.push(id);
    await q(`update pm_items set ${sets.join(', ')}, updated_at = now() where id = $${vals.length}`, vals);

    await touch(projectId);
    if (f.status && f.status !== cur.status) await logActivity(projectId, id, f.status === 'done' ? 'item_completed' : 'item_moved', `${cur.status} → ${f.status}`);
    if (f.project_id !== undefined && f.project_id !== cur.project_id) await logActivity(projectId, id, 'item_filed', cur.title);
    if (f.archived !== undefined && f.archived !== cur.archived) await logActivity(projectId, id, f.archived ? 'item_archived' : 'item_restored', cur.title);

    const [item] = await q(`${ITEM_SQL} where i.id = $1`, [id]);
    return { item };
  },

  async DELETE({ query }) {
    const id = str(query.id, { required: true, name: 'id' });
    const rows = await q('delete from pm_items where id = $1 returning project_id, title', [id]);
    if (!rows.length) throw bad('Item not found.', 404);
    await logActivity(rows[0].project_id, id, 'item_deleted', rows[0].title);
    return { ok: true };
  },
});
