#!/usr/bin/env node
/**
 * Validates the MELO Pterodactyl eggs against the rules the Panel actually
 * enforces at import time. Run with: node deploy/pterodactyl/validate-eggs.mjs
 *
 * The rules here were read from pterodactyl/panel v1.11.11:
 *   - app/Models/EggVariable.php          RESERVED_ENV_NAMES + validationRules
 *   - app/Services/Eggs/EggParserService.php
 *   - app/Services/Eggs/Sharing/EggImporterService.php
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

/** app/Models/EggVariable.php:39 */
const RESERVED_ENV_NAMES = [
  'SERVER_MEMORY', 'SERVER_IP', 'SERVER_PORT', 'ENV',
  'HOME', 'USER', 'STARTUP', 'SERVER_UUID', 'UUID',
];

/** app/Models/EggVariable.php:64 — env_variable must be required|regex:/^[\w]{1,191}$/|notIn:… */
const ENV_VARIABLE_RE = /^[\w]{1,191}$/;

/** Images published by pterodactyl/yolks. Tags verified against the CI matrix. */
const KNOWN_YOLKS = {
  nodejs: ['nodejs_12_debian', 'nodejs_14_debian', 'nodejs_16_debian', 'nodejs_17_debian',
    'nodejs_18_debian', 'nodejs_19', 'nodejs_20_debian', 'nodejs_21', 'nodejs_22',
    'nodejs_23', 'nodejs_24', 'nodejs_25'],
  java: Array.from({ length: 20 }, (_, i) => `java_${i + 8}`),
  installers: ['alpine', 'debian'],
  mongodb: ['mongodb_7', 'mongodb_8'],
};

const files = ['egg-melo-bot.json', 'egg-melo-dashboard.json', 'egg-lavalink.json', 'egg-mongodb.json'];
let failures = 0;
let warnings = 0;

const fail = (egg, msg) => { failures++; console.error(`  ✗ [${egg}] ${msg}`); };
const warn = (egg, msg) => { warnings++; console.warn(`  ! [${egg}] ${msg}`); };
const pass = (egg, msg) => console.log(`  ✓ [${egg}] ${msg}`);

const KNOWN_TOP_LEVEL = new Set([
  'meta', '_comment', 'name', 'description', 'author', 'version', 'docker_images',
  'startup', 'config', 'scripts', 'variables', 'tags',
  // Emitted by EggExporterService::handle() in the panel.
  'exported_at', 'features', 'file_denylist',
]);

for (const file of files) {
  const egg = JSON.parse(readFileSync(join(here, file), 'utf8'));
  const id = egg.name ?? file;
  console.log(`\n${file}`);

  // --- structural requirements -------------------------------------------
  if (egg.meta?.version !== 'PTDL_v2') fail(id, 'meta.version must be "PTDL_v2"');
  else pass(id, 'meta.version = PTDL_v2');

  for (const key of Object.keys(egg)) {
    if (!KNOWN_TOP_LEVEL.has(key)) warn(id, `unknown top-level key "${key}" (ignored on import)`);
  }

  // --- docker images ------------------------------------------------------
  const images = Object.values(egg.docker_images ?? {});
  if (images.length === 0) fail(id, 'docker_images is empty — the server cannot boot');
  for (const image of images) {
    const [registry, tag] = image.split(':');
    // ghcr.io/pterodactyl/yolks:nodejs_22 -> family "nodejs"
    const known = Object.keys(KNOWN_YOLKS).find((f) => tag?.startsWith(f));
    if (!known) {
      warn(id, `unrecognised image family in "${image}" — cannot verify the tag exists`);
    } else if (!KNOWN_YOLKS[known].includes(tag)) {
      fail(id, `"${image}" — tag "${tag}" is NOT published by pterodactyl/yolks. ` +
        `Known: ${KNOWN_YOLKS[known].slice(0, 4).join(', ')}…`);
    } else {
      pass(id, `image ${image} is a published tag`);
    }
  }

  // --- startup ------------------------------------------------------------
  if (!egg.startup?.trim()) fail(id, 'startup is empty');
  else pass(id, `startup: ${egg.startup}`);

  // A process whose stdout is redirected to a file prints nothing to the console,
  // so config.startup.done can never match and the server sits on "starting".
  if (/--logpath(?!=)/.test(egg.startup ?? '') && !/--logtostdout\b|--logpath\s+\/dev\/stdout/.test(egg.startup ?? '')) {
    fail(id, 'startup redirects the log with --logpath, so the "done" marker is never printed to the ' +
      'console and the server stays on "starting" forever. Drop --logpath and let mongod log to stdout.');
  }

  // --- installation script ------------------------------------------------
  const inst = egg.scripts?.installation;
  if (!inst?.script || !inst?.container || !inst?.entrypoint) {
    fail(id, 'scripts.installation needs script + container + entrypoint');
  } else {
    pass(id, `installer ${inst.container} (${inst.entrypoint})`);
    if (!/^(node|npm|java|curl)\b|^#!/.test(inst.script.trim())) {
      warn(id, 'install script has no shebang');
    }
    // The install container has no node/npm unless it is a nodejs yolk.
    if (/\bnpm\b/.test(inst.script) && !inst.container.includes('nodejs')) {
      fail(id, `install script runs npm but the install container "${inst.container}" has no Node.js`);
    }
    // apk only exists on Alpine images.
    if (/\bapk add\b/.test(inst.script) && !inst.container.includes('installers:alpine')) {
      fail(id, `install script runs "apk add" but "${inst.container}" is not Alpine`);
    }
  }

    // `set -u` turns any unset variable into an immediate, cryptic failure.
    if (/set -[a-z]*u/.test(inst.script)) {
      const referenced = new Set([...inst.script.matchAll(/\$\{([A-Z_][A-Z0-9_]*)(:?-)?/g)]
        .filter((m) => !m[2])            // ${X} without a default
        .map((m) => m[1]));
      const declaredVars = new Set((egg.variables ?? []).map((v) => v.env_variable));
      // Variables the script assigns itself are always defined by the time they
      // are read (PORT_SHOWN="${SERVER_PORT:-3000}").
      for (const m of inst.script.matchAll(/^\s*([A-Z_][A-Z0-9_]*)=/gm)) declaredVars.add(m[1]);
      const alwaysSet = new Set(['SERVER_PORT', 'SERVER_MEMORY', 'SERVER_IP', 'STARTUP', 'TZ',
        'INTERNAL_IP', 'SERVER_UUID', 'P_SERVER_LOCATION', 'P_SERVER_UUID']);
      for (const name of referenced) {
        // A variable declared in the egg is exported by the panel before install,
        // so only flag names the egg does not declare and Wings does not inject.
        if (!declaredVars.has(name) && !alwaysSet.has(name)) {
          warn(id, `\${${name}} is used under "set -u" but is neither an egg variable nor ` +
            'injected by Wings — the install will abort if it is unset');
        }
      }
    }

  // --- variables ----------------------------------------------------------
  const seen = new Set();
  for (const v of egg.variables ?? []) {
    const name = v.env_variable;

    if (!name) { fail(id, 'a variable is missing env_variable'); continue; }
    if (RESERVED_ENV_NAMES.includes(name.toUpperCase())) {
      fail(id, `"${name}" is RESERVED. Pterodactyl fails the import with a bare ` +
        `HTTP 500 "SERVER ERROR" page, because the model throws ` +
        `DataValidationException (EggVariable::RESERVED_ENV_NAMES) and that ` +
        `exception's getStatusCode() is hardcoded to 500. Delete the variable.`);
    }
    if (!ENV_VARIABLE_RE.test(name)) {
      fail(id, `"${name}" fails the panel regex /^[\\w]{1,191}$/`);
    }
    if (seen.has(name)) fail(id, `duplicate variable "${name}"`);
    seen.add(name);

    if (typeof v.name !== 'string' || !v.name) fail(id, `"${name}" has no display name`);
    if (typeof v.description !== 'string') fail(id, `"${name}" has no description`);
    if (typeof v.rules !== 'string' || !v.rules) fail(id, `"${name}" has no validation rules`);

    // NOTE: an empty default does not block the egg import (the panel only
    // validates default_value as string|present). It does mean the admin must
    // supply a value when creating the server, which is what we want for secrets.
    const dv = v.default_value ?? '';
    if (/\brequired\b/.test(v.rules ?? '') && String(dv).trim() === '') {
      pass(id, `"${name}" must be supplied when creating the server (by design)`);
    }
  }
  pass(id, `${(egg.variables ?? []).length} variables, none reserved`);

  // --- startup placeholders resolve --------------------------------------
  const declared = new Set((egg.variables ?? []).map((v) => v.env_variable));
  const injected = new Set(['SERVER_MEMORY', 'SERVER_IP', 'SERVER_PORT', 'STARTUP',
    'TZ', 'INTERNAL_IP', 'SERVER_UUID', 'P_SERVER_LOCATION', 'P_SERVER_UUID', 'P_SERVER_ALLOCATION_LIMIT', 'ENV']);
  for (const [, token] of egg.startup.matchAll(/\{\{([\w.-]+)\}\}/g)) {
    if (!declared.has(token) && !injected.has(token)) {
      fail(id, `startup references {{${token}}} but no such variable is declared`);
    }
  }

  // --- config blocks ------------------------------------------------------
  // Egg::$config_files / $config_startup / $config_logs are JSON-encoded strings
  // on the model, so the exporter emits them as strings, not objects.
  for (const key of ['files', 'startup', 'logs']) {
    const raw = egg.config?.[key];
    if (raw === undefined) { fail(id, `config.${key} is missing`); continue; }
    if (typeof raw !== 'string') {
      fail(id, `config.${key} must be a JSON-encoded string, got ${typeof raw}`);
      continue;
    }
    try { JSON.parse(raw || '{}'); pass(id, `config.${key} is valid JSON`); }
    catch { fail(id, `config.${key} is not valid JSON: ${raw.slice(0, 40)}`); }
  }
  // config.startup.done is the string Pterodactyl waits for before it marks the
  // server "running". If it never appears the server sits on "starting" forever.
  try {
    const startup = JSON.parse(egg.config?.startup ?? '{}');
    if (!startup.done || typeof startup.done !== 'string') {
      fail(id, 'config.startup has no "done" marker — the panel never marks the server started');
    } else {
      pass(id, `startup done marker: "${startup.done}"`);
    }
  } catch {
    fail(id, 'config.startup is not valid JSON');
  }

  if (typeof egg.config?.stop !== 'string' || !egg.config.stop) {
    fail(id, 'config.stop is missing — the panel cannot stop the server cleanly');
  } else {
    // EggConfigurationService::convertStopToNewFormat() only emits a real signal
    // when the value starts with a caret. Anything else becomes type=command and
    // is written verbatim into the container's stdin, which silently does nothing
    // for a process that is not reading stdin (mongod, javalin, Lavalink…).
    const stop = egg.config.stop.trim();
    if (!stop.startsWith('^')) {
      warn(id, `config.stop = "${stop}" is sent to the process STDIN as text, not as a signal. ` +
        'Use "^TERM"/"^INT" for a real signal, or "^C" for the default stop.');
    } else if (!['^C', '^TERM', '^INT', '^KILL', '^QUIT', '^HUP'].includes(stop.toUpperCase())) {
      warn(id, `config.stop = "${stop}" — only ^C/^TERM/^INT/^KILL/^QUIT/^HUP are meaningful.`);
    } else {
      pass(id, `config.stop = "${stop}" (real signal)`);
    }
  }
}

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} error(s), ${warnings} warning(s)`);
process.exit(failures === 0 ? 0 : 1);
