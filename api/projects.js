import { q, COLORS, logActivity } from '../lib/db.js';
import { route, newId, bad, str, oneOf, num, bool } from '../lib/api.js';

const LIST_SQL = `
  select p.id, p.name, p.description, p.color, p.pinned, p.archived, p.position, p.created_at,
    count(i.id) filter (where not i.archived)::int as total,
    count(i.id) filter (where not i.archived and i.status = 'done')::int as done,
    count(i.id) filter (where not i.archived and i.status = 'ideas')::int as ideas_col,
    count(i.id) filter (where not i.archived and i.status = 'planned')::int as planned_col,
    count(i.id) filter (where not i.archived and i.status = 'in_progress')::int as doing_col,
    count(i.id) filter (where not i.archived and i.status <> 'done' and i.type = 'idea')::int as open_ideas,
    count(i.id) filter (where not i.archived and i.status <> 'done' and i.type = 'feature')::int as open_features,
    count(i.id) filter (where not i.archived and i.status <> 'done' and i.type = 'task')::int as open_tasks,
    count(i.id) filter (where not i.archived and i.status <> 'done' and i.type = 'bug')::int as open_bugs,
    greatest(p.updated_at, max(i.updated_at)) as last_active
  from pm_projects p
  left join pm_items i on i.project_id = p.id
  group by p.id
  order by p.pinned desc, last_active desc nulls last`;

// Items and activity that belong to the inbox or to a project that isn't archived.
const LIVE = `(i.project_id is null or exists (select 1 from pm_projects lp where lp.id = i.project_id and not lp.archived))`;

const TOTALS_SQL = `
  select
    count(*) filter (where i.status <> 'done')::int as open,
    count(*) filter (where i.status = 'in_progress')::int as doing,
    count(*) filter (where i.status = 'in_progress' and i.priority = 'high')::int as doing_high,
    count(*) filter (where i.status = 'done' and i.completed_at >= now() - interval '7 days')::int as done_week,
    count(*) filter (where i.status = 'done' and i.completed_at >= now() - interval '14 days'
                     and i.completed_at < now() - interval '7 days')::int as done_prev_week
  from pm_items i where not i.archived and ${LIVE}`;

const PRIORITY_SQL = `
  select i.*, coalesce((
    select json_agg(json_build_object('id', c.id, 'text', c.text, 'done', c.done, 'position', c.position) order by c.position)
    from pm_checklist c where c.item_id = i.id), '[]'::json) as checklist
  from pm_items i
  where not i.archived and i.status <> 'done' and i.priority = 'high' and ${LIVE}
  order by (i.status = 'in_progress') desc, i.updated_at desc
  limit 6`;

const ACTIVITY_SQL = `
  select a.id, a.action, a.detail, a.at, a.project_id, a.item_id,
    i.title as item_title, p.name as project_name
  from pm_activity a
  left join pm_items i on i.id = a.item_id
  left join pm_projects p on p.id = a.project_id
  order by a.at desc
  limit 8`;

export default route({
  async GET() {
    const projects = await q(LIST_SQL);
    const [[inbox], [totals], priority, activity] = await Promise.all([
      q(`select count(*)::int as n from pm_items where project_id is null and not archived and status <> 'done'`),
      q(TOTALS_SQL), q(PRIORITY_SQL), q(ACTIVITY_SQL),
    ]);
    return { projects, inbox: inbox.n, overview: { totals, priority, activity } };
  },

  async POST({ body }) {
    const name = str(body.name, { max: 80, required: true, name: 'Name' });
    const description = str(body.description, { max: 300, name: 'Description' }) ?? '';
    const color = oneOf(body.color, COLORS, 'Color') ?? 'teal';
    const id = newId();
    const [row] = await q(`insert into pm_projects (id, name, description, color, position)
      values ($1, $2, $3, $4, coalesce((select max(position) from pm_projects), 0) + 1) returning *`, [id, name, description, color]);
    await logActivity(id, null, 'project_created', name);
    return { project: row };
  },

  async PATCH({ query, body }) {
    const id = str(query.id, { required: true, name: 'id' });
    const fields = {
      name: str(body.name, { max: 80, name: 'Name' }),
      description: str(body.description, { max: 300, name: 'Description' }),
      color: oneOf(body.color, COLORS, 'Color'),
      pinned: bool(body.pinned),
      archived: bool(body.archived),
      position: num(body.position, 'Position'),
    };
    if (fields.name === '') throw bad('Name is required.');
    const sets = [], vals = [];
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) { vals.push(v); sets.push(`${k} = $${vals.length}`); }
    if (!sets.length) throw bad('Nothing to update.');
    vals.push(id);
    const [row] = await q(`update pm_projects set ${sets.join(', ')}, updated_at = now() where id = $${vals.length} returning *`, vals);
    if (!row) throw bad('Project not found.', 404);
    if (fields.archived !== undefined) await logActivity(id, null, fields.archived ? 'project_archived' : 'project_restored', row.name);
    return { project: row };
  },

  // Permanently deletes a project and all its items. The UI only offers this for archived projects.
  async DELETE({ query }) {
    const id = str(query.id, { required: true, name: 'id' });
    const rows = await q('delete from pm_projects where id = $1 and archived returning id', [id]);
    if (!rows.length) throw bad('Archive the project before deleting it.', 409);
    return { ok: true };
  },
});
