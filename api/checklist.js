import { q, logActivity } from '../lib/db.js';
import { route, newId, bad, str, num, bool } from '../lib/api.js';

const touchItem = (itemId) => q(`with i as (update pm_items set updated_at = now() where id = $1 returning project_id)
  update pm_projects set updated_at = now() where id = (select project_id from i)`, [itemId]);

export default route({
  async POST({ body }) {
    const itemId = str(body.item_id, { required: true, name: 'Item' });
    const text = str(body.text, { max: 300, required: true, name: 'Checklist text' });
    const [item] = await q('select id from pm_items where id = $1', [itemId]);
    if (!item) throw bad('Item not found.', 404);
    const id = newId();
    const [row] = await q(`insert into pm_checklist (id, item_id, text, position)
      values ($1, $2, $3, coalesce((select max(position) from pm_checklist where item_id = $2), 0) + 1)
      returning id, text, done, position`, [id, itemId, text]);
    await touchItem(itemId);
    return { check: row };
  },

  async PATCH({ query, body }) {
    const id = str(query.id, { required: true, name: 'id' });
    const f = { text: str(body.text, { max: 300, name: 'Checklist text' }), done: bool(body.done), position: num(body.position, 'Position') };
    if (f.text === '') throw bad('Checklist text is required.');
    const sets = [], vals = [];
    for (const [k, v] of Object.entries(f)) if (v !== undefined) { vals.push(v); sets.push(`${k} = $${vals.length}`); }
    if (!sets.length) throw bad('Nothing to update.');
    vals.push(id);
    const [row] = await q(`update pm_checklist set ${sets.join(', ')} where id = $${vals.length} returning id, item_id, text, done, position`, vals);
    if (!row) throw bad('Checklist step not found.', 404);
    await touchItem(row.item_id);
    if (f.done) {
      const [it] = await q('select project_id from pm_items where id = $1', [row.item_id]);
      await logActivity(it?.project_id ?? null, row.item_id, 'step_checked', row.text);
    }
    return { check: row };
  },

  async DELETE({ query }) {
    const id = str(query.id, { required: true, name: 'id' });
    const rows = await q('delete from pm_checklist where id = $1 returning item_id', [id]);
    if (!rows.length) throw bad('Checklist step not found.', 404);
    await touchItem(rows[0].item_id);
    return { ok: true };
  },
});
