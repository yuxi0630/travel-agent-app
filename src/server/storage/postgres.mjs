import {compactPlanPayload,expandPlanPayload} from "./plan-payload.mjs";
// Shared by the application, migration runner and real PostgreSQL integration tests.
const tables = { user: 'users', session: 'sessions', preferences: 'user_preferences', plan: 'plans' };
const keyColumn = kind => kind === 'session' ? 'token_key' : 'record_key';
const iso = value => new Date(value).toISOString();
const credential = value => value == null ? {} : { credentialVersion: value };
function record(row, kind, data) {
  return { id: row[keyColumn(kind)], kind, owner: kind === 'user' ? row.id : kind === 'plan' ? row.owner_id : row.user_id,
    revision: row.revision, updated: iso(row.updated_at), data };
}
// One statement reconstructs a plan, so children and parent always share a snapshot.
function select(kind) {
  if (kind !== 'plan') return `SELECT t.* FROM ${tables[kind]} t`;
  return `SELECT t.*,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('role',m.role,'content',m.content,'createdAt',
      to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY m.position)
      FROM plan_messages m WHERE m.plan_id=t.id),'[]'::jsonb) AS messages,
    (SELECT jsonb_build_object('id',p.id,'baseVersion',p.base_version,'days',p.days,'explanation',p.explanation,
      'expiresAt',to_char(p.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      FROM plan_proposals p WHERE p.plan_id=t.id) AS proposal FROM plans t`;
}
function decode(row, kind) {
  if (kind === 'user') return record(row, kind, { id: row.id, email: row.email, name: row.name, passwordHash: row.password_hash, ...credential(row.credential_version) });
  if (kind === 'session') return record(row, kind, { userKey: row.user_key, expiresAt: new Date(row.expires_at).getTime(), ...credential(row.credential_version) });
  if (kind === 'preferences') return record(row, kind, row.preferences);
  return record(row, kind, expandPlanPayload({ ...row.itinerary, id: row.id, version: row.version, requirements: row.requirements,
    createdAt: iso(row.created_at), updatedAt: iso(row.plan_updated_at), messages: row.messages, proposal: row.proposal }));
}
function kindFor(id) {
  const kind = id.split(':')[0];
  if (!tables[kind]) throw new Error('Unsupported record kind');
  return kind;
}
export async function readRecord(db, id) {
  const kind = kindFor(id);
  const result = await db.query(`${select(kind)} WHERE t.${keyColumn(kind)}=$1`, [id]);
  return result.rows[0] ? decode(result.rows[0], kind) : null;
}
export async function findRecords(db, kind, owner) {
  if (!tables[kind]) throw new Error('Unsupported record kind');
  const ownerColumn = kind === 'user' ? 'id' : kind === 'plan' ? 'owner_id' : 'user_id';
  const result = await db.query(`${select(kind)} WHERE t.${ownerColumn}=$1 ORDER BY t.updated_at DESC LIMIT 100`, [owner]);
  return result.rows.map(row => decode(row, kind));
}
// Caller owns the transaction. CAS on the parent serializes all child replacement.
export async function writeRecord(db, row, expected) {
  const { id, kind, owner, data: originalData, revision, updated } = row;
  let data=originalData;
  if (kindFor(id) !== kind) throw new Error('Record key/kind mismatch');
  let columns, values, ownerColumn;
  if (kind === 'user') {
    if (data.id !== owner) throw new Error('User owner mismatch');
    columns = ['record_key','id','email','name','password_hash','credential_version'];
    values = [id,owner,data.email,data.name,data.passwordHash,data.credentialVersion ?? null];
    ownerColumn = 'id';
  } else if (kind === 'session') {
    // Prevent a session referencing a different user's credential record.
    const user = await db.query('SELECT id FROM users WHERE record_key=$1 AND id=$2', [data.userKey,owner]);
    if (!user.rowCount) throw new Error('Session user mismatch');
    columns = ['token_key','user_id','user_key','credential_version','expires_at'];
    values = [id,owner,data.userKey,data.credentialVersion ?? null,new Date(data.expiresAt)]; ownerColumn = 'user_id';
  } else if (kind === 'preferences') {
    columns = ['record_key','user_id','preferences']; values = [id,owner,data]; ownerColumn = 'user_id';
    if (id !== `preferences:${owner}`) throw new Error('Preferences owner mismatch');
  } else {
    data=compactPlanPayload(data);
    const { id: planId, version, requirements, createdAt, updatedAt, messages, proposal, ...itinerary } = data;
    if (id !== `plan:${planId}`) throw new Error('Plan key mismatch');
    columns = ['record_key','id','owner_id','version','requirements','itinerary','created_at','plan_updated_at'];
    values = [id,planId,owner,version,requirements,itinerary,createdAt,updatedAt]; ownerColumn = 'owner_id';
  }
  columns.push('revision','updated_at'); values.push(revision,updated);
  let result;
  if (expected === 0) {
    result = await db.query(`INSERT INTO ${tables[kind]} (${columns.join(',')}) VALUES (${values.map((_,i)=>`$${i+1}`).join(',')}) ON CONFLICT DO NOTHING`, values);
  } else {
    values.push(id,owner,expected);
    result = await db.query(`UPDATE ${tables[kind]} SET ${columns.map((c,i)=>`${c}=$${i+1}`).join(',')}
      WHERE ${keyColumn(kind)}=$${values.length-2} AND ${ownerColumn}=$${values.length-1} AND revision=$${values.length}`, values);
  }
  if (!result.rowCount) return false;
  if (kind === 'plan') {
    await db.query('DELETE FROM plan_messages WHERE plan_id=$1', [data.id]);
    for (const [position,message] of data.messages.entries()) {
      await db.query('INSERT INTO plan_messages(plan_id,position,role,content,created_at) VALUES($1,$2,$3,$4,$5)',
        [data.id,position,message.role,message.content,message.createdAt]);
    }
    await db.query('DELETE FROM plan_proposals WHERE plan_id=$1', [data.id]);
    if (data.proposal) {
      const p = data.proposal;
      await db.query('INSERT INTO plan_proposals(id,plan_id,base_version,days,explanation,expires_at) VALUES($1,$2,$3,$4,$5,$6)',
        [p.id,data.id,p.baseVersion,JSON.stringify(p.days),p.explanation,p.expiresAt]);
    }
  }
  return true;
}
export async function removeRecord(db, id, owner) {
  const kind = kindFor(id);
  const column = kind === 'user' ? 'id' : kind === 'plan' ? 'owner_id' : 'user_id';
  await db.query(`DELETE FROM ${tables[kind]} WHERE ${keyColumn(kind)}=$1 AND ${column}=$2`, [id,owner]);
}
