// Copies only what the game needs into dist/, ready for any static host
import { cpSync, rmSync, mkdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { join } from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'dist'); rmSync(out, { recursive: true, force: true }); mkdirSync(out); for (const f of ['index.html', 'src', 'vendor', 'assets', 'CREDITS.md']) cpSync(join(root, f), join(out, f), { recursive: true }); console.log('dist/ sẵn sàng');
