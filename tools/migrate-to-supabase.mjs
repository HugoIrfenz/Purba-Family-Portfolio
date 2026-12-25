// Local-only, one-way migration of the private dataset to Supabase.
// Run after supabase/schema.sql. Requires .env.local with a service-role key and
// ADMIN_SEED_JSON containing real Google emails. Never run in the public build.
// Use --dry-run to validate the private files without credentials or network I/O.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');
const envPath = path.join(root, '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    process.env[line.slice(0, i)] = line.slice(i + 1).replace(/^['"]|['"]$/g, '');
  }
}

const required = dryRun ? [] : ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_SEED_JSON'];
for (const key of required) if (!process.env[key]) throw new Error('Missing ' + key + ' in .env.local');

const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'data/family.js'), 'utf8'), box);
const source = box.window.FAMILY_DATA;
if (!source || !Array.isArray(source.members)) throw new Error('Invalid private data/family.js');
const members = source.members.map((m) => JSON.parse(JSON.stringify(m)));
const ids = new Set();
for (const m of members) {
  if (!m || typeof m.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(m.id) || !m.name) {
    throw new Error('Every member needs a valid id and name');
  }
  if (ids.has(m.id)) throw new Error('Duplicate member id');
  ids.add(m.id);
}

let admins = [];
if (process.env.ADMIN_SEED_JSON) admins = JSON.parse(process.env.ADMIN_SEED_JSON);
if (!dryRun && (!Array.isArray(admins) || !admins.some((a) => a.role === 'super_admin'))) {
  throw new Error('ADMIN_SEED_JSON needs at least one super_admin');
}
if (!Array.isArray(admins)) throw new Error('ADMIN_SEED_JSON must be an array');
for (const a of admins) {
  if (!a.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email || '')) throw new Error('Invalid admin seed');
  if (!['super_admin', 'admin'].includes(a.role)) throw new Error('Invalid admin role');
}

const service = dryRun ? null : createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const photoTypes = { '.jpg': ['jpg', 'image/jpeg'], '.jpeg': ['jpg', 'image/jpeg'], '.png': ['png', 'image/png'], '.webp': ['webp', 'image/webp'] };

async function uploadPhoto(memberId, buffer, extension, contentType) {
  if (!buffer.length || buffer.length > 2 * 1024 * 1024) throw new Error('Photo exceeds the 2 MB limit for ' + memberId);
  const photoPath = `members/${memberId}/${crypto.randomUUID()}.${extension}`;
  if (dryRun) return 'storage:' + photoPath;
  const { error } = await service.storage.from('family-photos').upload(photoPath, buffer, { contentType, upsert: false });
  if (error) throw error;
  return 'storage:' + photoPath;
}

// Upload legacy data URLs and private assets/foto files. External HTTPS URLs
// remain external; no private file is copied into the public build.
for (const m of members) {
  const photo = typeof m.photo === 'string' ? m.photo.trim() : '';
  m.photo = photo;
  if (!photo || photo.startsWith('https://')) continue;
  if (photo.startsWith('storage:')) {
    if (!/^storage:members\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(jpg|jpeg|png|webp)$/i.test(photo)) {
      throw new Error('Unsupported storage photo for ' + m.id);
    }
    continue;
  }
  if (photo.startsWith('data:image/')) {
    const match = photo.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error('Unsupported photo for ' + m.id);
    const extension = match[1] === 'jpeg' ? 'jpg' : match[1];
    m.photo = await uploadPhoto(m.id, Buffer.from(match[2], 'base64'), extension, `image/${match[1]}`);
    continue;
  }
  if (/^https?:\/\//i.test(photo) || photo.startsWith('data:')) throw new Error('Unsupported photo URL for ' + m.id);
  const relative = photo.replace(/^assets\//, '').replace(/^\/+/, '');
  const fotoRoot = path.resolve(root, 'assets', 'foto');
  const filePath = path.resolve(root, 'assets', relative.includes('/') ? relative : 'foto/' + relative);
  if (filePath !== fotoRoot && !filePath.startsWith(fotoRoot + path.sep)) throw new Error('Photo path escapes assets/foto');
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) throw new Error('Photo file not found for ' + m.id);
  const extensionInfo = photoTypes[path.extname(filePath).toLowerCase()];
  if (!extensionInfo) throw new Error('Unsupported photo extension for ' + m.id);
  m.photo = await uploadPhoto(m.id, fs.readFileSync(filePath), extensionInfo[0], extensionInfo[1]);
}

const state = {
  meta: source.meta,
  gate: { enabled: source.gate?.enabled !== false, requiredCorrect: Number(source.gate?.requiredCorrect) || 3 },
  members,
  changeRequests: Array.isArray(source.changeRequests) ? source.changeRequests : [],
};
const questions = (source.gate?.questions || []).map((q, i) => ({
  id: `q${i + 1}`, prompt: q.q, answers: q.answers, active: true, position: i,
}));
if (questions.length < 3) throw new Error('At least three gate questions are required');

if (dryRun) {
  console.log(`Dry run OK: ${members.length} members, ${questions.length} gate questions, ${admins.length} admin allowlist entries.`);
  console.log('No network request or data upload was made.');
} else {
  const { error: stateError } = await service.from('family_state').upsert({
    id: 1, data: state, version: 1, updated_at: new Date().toISOString(),
  });
  if (stateError) throw stateError;

  const { error: questionError } = await service.from('gate_questions').upsert(questions);
  if (questionError) throw questionError;

  // Omit auth_user_id on upsert: rerunning migration must not unlink an
  // existing Google identity. New rows receive the database default (null).
  const adminRows = admins.map((a) => ({
    name: a.name, email: a.email.trim().toLowerCase(), role: a.role, member_id: a.memberId || '',
  }));
  const { error: adminError } = await service.from('admins').upsert(adminRows, { onConflict: 'email' });
  if (adminError) throw adminError;
  console.log(`Migrated ${members.length} members, ${questions.length} gate questions, and ${adminRows.length} admin allowlist entries.`);
  console.log('No passwords were migrated. Admins must sign in with an allowlisted Google email.');
}
