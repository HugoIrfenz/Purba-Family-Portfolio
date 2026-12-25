// Build only public assets. Never read or copy data/family.js or assets/foto.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const file of ['index.html', 'style.css', 'app.js', 'runtime-config.js', 'boot.js', 'remote.js']) {
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), {
  recursive: true,
  filter(source) {
    const rel = path.relative(path.join(root, 'assets'), source);
    return rel !== 'foto' && !rel.startsWith('foto' + path.sep);
  },
});

// The public runtime always selects remote mode. No private dataset script is
// present in index.html or in the generated output.
fs.writeFileSync(path.join(out, 'runtime-config.js'), 'window.PURBA_MODE="remote";\n');

console.log('Public build created at ' + out + ' (private data and private photos excluded).');
