// Local email testing for the whole team. No .env files are edited.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const nodemailer = require('nodemailer');

const VERSION = 'v1.34.1';
// Official GitHub release asset SHA-256 digests, pinned with the version.
const ASSETS = {
  'darwin-x64': ['darwin-amd64.tar.gz', '85521713bd38f73c6fce2ffdfd756df1644f6e6e294334aa944d485e76c45d56'],
  'darwin-arm64': ['darwin-arm64.tar.gz', '78d38a3a625d52133cc1542fda6f2936eae9e27b21996b89ca777a85d906144e'],
  'linux-x64': ['linux-amd64.tar.gz', '018fb5d931f8d3725ea46839622fcb89ab2440a104186c7f410a74ada04895cc'],
  'linux-arm64': ['linux-arm64.tar.gz', '0561a0dd94fa42836854c10eaadce02d176e8ff0cbfb556243d92ccc5dbf473b'],
  'win32-x64': ['windows-amd64.zip', '6a562cb4d37d5806fa024e0614de7513e0b132934d47bd9b249bed1ff31eced3'],
  'win32-arm64': ['windows-arm64.zip', '068687040bb9eb7deaf626406e73cec0ad139bd34079de10b5c8a7c2d737c822']
};
const serverDir = path.resolve(__dirname, '..');
const cacheDir = path.join(serverDir, '.cache', 'mailpit');
const inboxUrl = 'http://127.0.0.1:8025';

function localMailEnvironment(env) {
  return { ...env, SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_SECURE: 'false',
    SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: 'advising@guc.edu.eg' };
}

async function checkInbox() {
  const response = await fetch(`${inboxUrl}/api/v1/info`, { signal: AbortSignal.timeout(3000) });
  if (!response.ok || typeof (await response.json()).Version !== 'string') throw new Error('Mailpit is not available.');
  const transport = nodemailer.createTransport({ host: '127.0.0.1', port: 1025, secure: false,
    connectionTimeout: 3000, greetingTimeout: 3000, socketTimeout: 3000 });
  try { await transport.verify(); } finally { transport.close(); }
}

async function ensureMailpit() {
  const platform = `${process.platform}-${process.arch}`;
  const asset = ASSETS[platform];
  if (!asset) throw new Error(`Automatic setup supports Windows, macOS and Linux on x64/arm64. Unsupported platform: ${platform}.`);
  const binaryName = process.platform === 'win32' ? 'mailpit.exe' : 'mailpit';
  const installDir = path.join(cacheDir, `${VERSION}-${platform}`);
  const binary = path.join(installDir, binaryName);
  try { await fsp.access(binary, fs.constants.X_OK); return binary; } catch { /* First run downloads the pinned tool. */ }
  await fsp.mkdir(cacheDir, { recursive: true });
  const staging = await fsp.mkdtemp(path.join(cacheDir, 'install-'));
  try {
    const filename = `mailpit-${asset[0]}`;
    const downloadUrl = `https://github.com/axllent/mailpit/releases/download/${VERSION}/${filename}`;
    console.log(`Downloading Mailpit ${VERSION} for ${platform} (first run only)…`);
    console.log(`Source: ${downloadUrl}`);
    const response = await fetch(downloadUrl, {
      signal: AbortSignal.timeout(120000)
    });
    if (!response.ok) throw new Error(`Mailpit download failed (HTTP ${response.status}). Check access to github.com and retry.`);
    const archive = path.join(staging, filename);
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(archive));
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(archive)) hash.update(chunk);
    if (hash.digest('hex') !== asset[1]) throw new Error('Mailpit download checksum did not match. Remove the partial download and retry.');
    if (process.platform === 'win32') {
      await promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
        'Expand-Archive -LiteralPath $env:PIZZA_MAIL_ARCHIVE -DestinationPath $env:PIZZA_MAIL_TARGET -Force'],
      { env: { ...process.env, PIZZA_MAIL_ARCHIVE: archive, PIZZA_MAIL_TARGET: staging } });
    } else {
      await promisify(execFile)('tar', ['-xzf', archive, '-C', staging]);
      await fsp.chmod(path.join(staging, binaryName), 0o755);
    }
    await fsp.mkdir(installDir, { recursive: true });
    await fsp.rename(path.join(staging, binaryName), binary);
    for (const name of ['LICENSE', 'README.md']) {
      try { await fsp.copyFile(path.join(staging, name), path.join(installDir, name)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return binary;
  } finally { await fsp.rm(staging, { recursive: true, force: true }); }
}

async function startInbox() {
  try {
    await checkInbox();
    console.log('A local test inbox is already running: http://localhost:8025');
    return;
  } catch { /* Start our own inbox if none is running. */ }
  const binary = await ensureMailpit();
  // Ignore inherited Mailpit options, including relay/forwarding settings.
  const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('MP_')));
  const child = spawn(binary, ['--listen', '127.0.0.1:8025', '--smtp', '127.0.0.1:1025',
    '--database', path.join(cacheDir, 'inbox.db'), '--disable-version-check', '--label', 'Pizza local email tests'],
  { stdio: 'inherit', env: childEnv });
  console.log('Test inbox: http://localhost:8025. Keep this terminal open; Ctrl+C stops it.');
  const stop = () => child.kill('SIGTERM');
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  child.once('error', error => { console.error(`Could not start Mailpit: ${error.message}`); process.exitCode = 1; });
  child.once('exit', code => {
    process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    if (code) process.exitCode = code;
  });
}

async function main(args = process.argv.slice(2)) {
  if (args.length !== 1 || !['inbox', 'server', 'check'].includes(args[0])) {
    throw new Error('Usage: npm run mail:inbox | npm run dev:mail | npm run mail:check');
  }
  if (args[0] === 'inbox') return startInbox();
  try { await checkInbox(); }
  catch { throw new Error('Local email inbox is not ready. Run "npm run mail:inbox" in another terminal, then retry. Ports 8025 and 1025 must be available.'); }
  if (args[0] === 'check') {
    console.log('Local inbox and SMTP are ready. Open http://localhost:8025. No email was sent.');
    return;
  }
  require('dotenv').config({ path: path.join(serverDir, '.env'), quiet: true });
  Object.assign(process.env, localMailEnvironment(process.env));
  process.chdir(serverDir);
  console.log('Local email testing enabled: all app emails go to http://localhost:8025. Saved .env settings are unchanged.');
  require('../index');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { localMailEnvironment, ensureMailpit, checkInbox };
