import { build, context } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
const serve = process.argv.includes('--serve'), dev = serve || process.argv.includes('--dev'), out = process.argv.includes('--dev') ? 'dist-dev' : 'dist';
rmSync(out, { recursive: true, force: true });
mkdirSync(out + '/fonts', { recursive: true });
cpSync('public', out, { recursive: true });
const F = 'node_modules/@fontsource';
cpSync(`${F}/shrikhand/files/shrikhand-latin-400-normal.woff2`, `${out}/fonts/shrikhand.woff2`);
cpSync(`${F}-variable/anek-bangla/files/anek-bangla-latin-wdth-normal.woff2`, `${out}/fonts/anek.woff2`);
if (existsSync('assets/anek-bn.woff2')) cpSync('assets/anek-bn.woff2', `${out}/fonts/anek-bn.woff2`);
cpSync('src/style.css', `${out}/style.css`);
writeFileSync(`${out}/index.html`, readFileSync('src/index.html', 'utf8'));
// three.js and PeerJS are MIT and both fonts are OFL, so their notices travel with the game
const used = ['three', '@fontsource/shrikhand', '@fontsource-variable/anek-bangla', 'peerjs'];
writeFileSync(`${out}/licenses.txt`, used.map((n) => `${n}\n${'-'.repeat(n.length)}\n${readFileSync(`node_modules/${n}/LICENSE`, 'utf8').trim()}\n`).join('\n\n'));
const opt = { entryPoints: ['src/main.ts'], bundle: true, outfile: `${out}/game.js`, format: 'iife', target: 'es2020', minify: !dev, sourcemap: dev, define: { __DEV__: String(dev) }, legalComments: 'none', logLevel: 'warning' };
if (serve) { const c = await context(opt); await c.watch(); const s = await c.serve({ servedir: out, port: 5173 }); console.log(`http://localhost:${s.port}`); }
else await build(opt);

if (process.argv.includes('--zip')) {
  // a plain zip with index.html at the top, which is what itch.io and CrazyGames ask for
  const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/')), body = [], index = [];
  let at = 0;
  for (const f of files) {
    const raw = readFileSync(f), name = Buffer.from(f.slice(out.length + 1)), z = deflateRawSync(raw, { level: 9 }), data = z.length < raw.length ? z : raw, meta = Buffer.alloc(26);
    meta.writeUInt16LE(20, 0); meta.writeUInt16LE(0x800, 2); meta.writeUInt16LE(data === z ? 8 : 0, 4); meta.writeUInt16LE(0x21, 8);
    meta.writeUInt32LE(crc32(raw), 10); meta.writeUInt32LE(data.length, 14); meta.writeUInt32LE(raw.length, 18); meta.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    index.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), meta, tail.subarray(0, 14), name);
    const part = [Buffer.from([0x50, 0x4b, 3, 4]), meta, name, data]; body.push(...part); at += part.reduce((n, b) => n + b.length, 0);
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  writeFileSync('midnight-carrom-web.zip', Buffer.concat([...body, dir, end])); console.log(`midnight-carrom-web.zip, ${files.length} files, ${((at + dir.length) / 1e6).toFixed(2)} MB`);
}
