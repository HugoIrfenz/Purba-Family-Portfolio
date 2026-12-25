/* Pre-push public-artifact checker.
 * Private literals are derived from the ignored local dataset at runtime; they
 * are never written into this file or printed in findings. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const errors = [];
const warnings = [];
const exactPublic = new Set([
  '.env.example', '.gitignore', '.vercelignore', 'README.md', 'app.js', 'boot.js', 'remote.js',
  'runtime-config.js', 'index.html', 'style.css', 'package.json', 'package-lock.json',
  'vercel.json', 'data/family.example.js', 'supabase/schema.sql',
  'assets/batak-house.png', 'assets/hero-toba.jpg', 'assets/rumah-bolon.jpg',
  'tools/build-public.mjs', 'tools/migrate-to-supabase.mjs', 'tools/smoke-test.cjs',
  'tools/test-server.cjs', 'tools/test-remote.cjs', 'tools/check-public.cjs',
]);
const binaryExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.zip']);
function relative(file) { return path.relative(root, file).split(path.sep).join('/'); }
function allowedPublic(rel) {
  if (exactPublic.has(rel)) return true;
  if (/^(server|api)\/.*\.js$/.test(rel)) return true;
  return false;
}
function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file, out);
    else out.push(file);
  }
  return out;
}
function addLiteral(list, value, category, minimum) {
  if (typeof value !== 'string') return;
  const text = value.trim();
  if (text.length < (minimum || 4)) return;
  if (!list.some((item) => item.value === text && item.category === category)) {
    list.push({ value: text, category });
  }
}

// Derive sensitive values locally. No private value is hard-coded here.
const literals = [];
const privateData = path.join(root, 'data', 'family.js');
let hasPrivateData = false;
if (fs.existsSync(privateData)) {
  try {
    const box = { window: {} };
    vm.runInNewContext(fs.readFileSync(privateData, 'utf8'), box);
    const data = box.window.FAMILY_DATA;
    if (data && Array.isArray(data.members)) {
      hasPrivateData = true;
      for (const m of data.members) {
        addLiteral(literals, m.name, 'member-name', 5);
        addLiteral(literals, m.nickname, 'member-nickname', 5);
        addLiteral(literals, m.id, 'member-id', 4);
      }
      for (const a of data.admins || []) {
        addLiteral(literals, a.name, 'admin-name', 4);
        addLiteral(literals, a.email, 'admin-email', 5);
        addLiteral(literals, a.password, 'admin-password', 4);
        addLiteral(literals, a.id, 'admin-id', 4);
      }
      for (const q of (data.gate && data.gate.questions) || []) {
        addLiteral(literals, q.q, 'gate-question', 12);
        for (const answer of q.answers || []) {
          // Short cultural words and one-digit answers are not useful as a
          // standalone leak signature; full prompts and long answers are.
          addLiteral(literals, answer, 'gate-answer', 8);
        }
      }
      addLiteral(literals, data.meta && data.meta.mainRootId, 'private-meta-id', 4);
      addLiteral(literals, data.meta && data.meta.focusMemberId, 'private-meta-id', 4);
    }
  } catch (error) {
    errors.push('Could not read the local private dataset for scanning: ' + error.message);
  }
} else {
  warnings.push('Private data/family.js is absent; literal scanning is limited to structural checks.');
}

const sourceFiles = [];
for (const rel of exactPublic) {
  const file = path.join(root, rel);
  if (fs.existsSync(file)) sourceFiles.push(file);
}
for (const dir of ['server', 'api']) {
  for (const file of walk(path.join(root, dir), [])) {
    if (file.endsWith('.js')) sourceFiles.push(file);
  }
}
// Do not accidentally scan private generator/test files through a broad tools
// glob. Only the explicit public tool allowlist above is included.

const apiFunctionFiles = walk(path.join(root, 'api'), []).filter((file) => file.endsWith('.js'));
if (apiFunctionFiles.length > 12) {
  errors.push('Vercel Hobby allows at most 12 serverless functions; found ' + apiFunctionFiles.length + '.');
}

const distFiles = walk(path.join(root, 'dist'), []);
const distAllow = new Set([
  'app.js', 'boot.js', 'remote.js', 'runtime-config.js', 'index.html', 'style.css',
  'assets/batak-house.png', 'assets/hero-toba.jpg', 'assets/rumah-bolon.jpg',
]);
for (const file of distFiles) {
  const rel = relative(file);
  const distRel = path.relative(path.join(root, 'dist'), file).split(path.sep).join('/');
  if (!distAllow.has(distRel)) errors.push('Unreviewed file in dist/: ' + rel);
  if (distRel === 'data/family.js' || distRel.startsWith('assets/foto/') || distRel.startsWith('.env')) {
    errors.push('Private path found in dist/: ' + rel);
  }
}
const runtimePath = path.join(root, 'dist', 'runtime-config.js');
if (fs.existsSync(runtimePath) && !fs.readFileSync(runtimePath, 'utf8').includes('window.PURBA_MODE="remote"')) {
  errors.push('dist/runtime-config.js is not remote-only.');
}

// Vercel source uploads need their own ignore file; .gitignore alone is not
// sufficient for every CLI upload path.
const vercelIgnorePath = path.join(root, '.vercelignore');
const requiredVercelIgnore = [
  'data/family.js', 'README.local.md', 'TEMPLATE-*.txt', 'FORM-*.txt',
  'assets/foto', 'tools/build-data.mjs', 'tools/make-form.mjs',
  'tools/make-template.mjs', 'tools/smoke-test.local.cjs', 'supabase/.temp',
  '.env', '.env.*',
];
if (!fs.existsSync(vercelIgnorePath)) {
  errors.push('Missing .vercelignore deployment safeguard.');
} else {
  const ignoreLines = fs.readFileSync(vercelIgnorePath, 'utf8').split(/\r?\n/).map((line) => line.trim());
  for (const pattern of requiredVercelIgnore) {
    if (!ignoreLines.includes(pattern)) errors.push('Missing .vercelignore rule: ' + pattern);
  }
}

// If this is a Git checkout, every tracked path must be explicitly reviewed.
if (fs.existsSync(path.join(root, '.git'))) {
  try {
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
      .split(/\r?\n/).filter(Boolean);
    for (const rel of tracked) {
      if (!allowedPublic(rel)) errors.push('Tracked path is not on the public allowlist: ' + rel);
      if (rel === 'data/family.js' || rel.startsWith('assets/foto/') || /^\.env\./.test(rel) && rel !== '.env.example') {
        errors.push('Private path is tracked: ' + rel);
      }
    }
  } catch (error) {
    errors.push('Could not inspect Git tracked files: ' + error.message);
  }
}

const scanFiles = sourceFiles.concat(distFiles);
const seen = new Set();
for (const file of scanFiles) {
  const rel = relative(file);
  if (seen.has(rel) || binaryExtensions.has(path.extname(rel).toLowerCase()) || !fs.existsSync(file)) continue;
  seen.add(rel);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { continue; }
  const lines = text.split(/\r?\n/);
  for (const item of literals) {
    const haystack = item.category === 'admin-email' || item.category === 'admin-password' ? text.toLowerCase() : text;
    const needle = item.category === 'admin-email' || item.category === 'admin-password' ? item.value.toLowerCase() : item.value;
    const index = haystack.indexOf(needle);
    if (index === -1) continue;
    const line = text.slice(0, index).split(/\r?\n/).length;
    errors.push(rel + ':' + line + ': possible ' + item.category + ' literal (value redacted)');
  }
  // Keep this check generic; it does not contain any real credential.
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) {
    errors.push(rel + ': possible private key material');
  }
}

if (warnings.length) for (const warning of warnings) console.log('WARNING: ' + warning);
if (errors.length) {
  console.error('PUBLIC CHECK FAILED (' + errors.length + ' finding(s)):');
  for (const error of [...new Set(errors)]) console.error(' - ' + error);
  process.exitCode = 1;
} else {
  console.log('PUBLIC CHECK PASSED: reviewed source and dist contain no derived private literals or private paths.');
  console.log('Scanned ' + seen.size + ' text files; private dataset ' + (hasPrivateData ? 'was used for local literal derivation.' : 'was not present.'));
}
