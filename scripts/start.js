#!/usr/bin/env node
/**
 * One-command launcher for Docor.
 * - installs npm deps if needed
 * - checks / starts Ollama
 * - pulls the configured model
 * - starts the Nest app (API + UI)
 */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const root = path.join(__dirname, '..');

/** Load key=value pairs from `.env` into process.env (does not override existing). */
function loadEnvFile() {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

const MODEL = process.env.OLLAMA_MODEL || 'llama3.1:8b';
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const PORT = process.env.PORT || '3000';

function log(msg) {
  console.log(`\x1b[32m→\x1b[0m ${msg}`);
}

function warn(msg) {
  console.log(`\x1b[33m!\x1b[0m ${msg}`);
}

function fail(msg) {
  console.error(`\x1b[31m✗\x1b[0m ${msg}`);
  process.exit(1);
}

function which(cmd) {
  try {
    execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpGet(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: root,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, ...opts.env },
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with ${code}`));
    });
  });
}

async function ensureDeps() {
  const nodeModules = path.join(root, 'node_modules');
  if (!fs.existsSync(nodeModules)) {
    log('Installing npm dependencies…');
    await run('npm', ['install']);
  } else {
    log('Dependencies already installed');
  }
}

async function ensureOllama() {
  if (!(await httpGet(`${OLLAMA_URL}/api/tags`))) {
    if (!which('ollama')) {
      fail(
        'Ollama is not installed.\n' +
          '  macOS/Linux: https://ollama.com/download\n' +
          '  Then re-run: npm start',
      );
    }
    warn('Ollama is not running — starting `ollama serve` in the background…');
    const child = spawn('ollama', ['serve'], {
      cwd: root,
      detached: true,
      stdio: 'ignore',
      shell: process.platform === 'win32',
    });
    child.unref();

    let ready = false;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      if (await httpGet(`${OLLAMA_URL}/api/tags`)) {
        ready = true;
        break;
      }
    }
    if (!ready) {
      fail('Could not reach Ollama at ' + OLLAMA_URL);
    }
  }
  log(`Ollama is up (${OLLAMA_URL})`);
}

async function ensureModel() {
  log(`Ensuring model "${MODEL}" is available (first run may download)…`);
  await run('ollama', ['pull', MODEL]);
}

async function startApp() {
  log(`Starting Docor on http://localhost:${PORT}`);
  const nestBin = path.join(root, 'node_modules', '.bin', 'nest');
  const child = spawn(nestBin, ['start', '--watch'], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      PORT,
      OLLAMA_URL,
      OLLAMA_MODEL: MODEL,
    },
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

(async () => {
  console.log('\n  Docor — local document Q&A\n');
  await ensureDeps();
  await ensureOllama();
  await ensureModel();
  await startApp();
})().catch((err) => {
  fail(err.message || String(err));
});
