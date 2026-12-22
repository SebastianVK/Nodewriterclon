#!/usr/bin/env node
/**
 * Sincroniza la versión de la app en todos los manifiestos.
 *
 * Uso:
 *   node scripts/bump-version.mjs 0.2.0    # actualiza package.json, package-lock.json,
 *                                          # tauri.conf.json, Cargo.toml y Cargo.lock
 *   node scripts/bump-version.mjs --check  # falla si las versiones no coinciden
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const FILES = {
  packageJson: 'package.json',
  packageLock: 'package-lock.json',
  tauriConf: 'src-tauri/tauri.conf.json',
  cargoToml: 'src-tauri/Cargo.toml',
  cargoLock: 'src-tauri/Cargo.lock',
};

const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const write = (rel, text) => writeFileSync(resolve(root, rel), text);

function fail(message) {
  console.error(`version: ${message}`);
  process.exit(1);
}

function matchOnce(text, re, label) {
  const matches = [...text.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))];
  if (matches.length !== 1) {
    fail(`${label}: se esperaba 1 coincidencia y hay ${matches.length}`);
  }
  return matches[0];
}

function currentVersions() {
  const packageJson = JSON.parse(read(FILES.packageJson)).version;
  const packageLock = JSON.parse(read(FILES.packageLock));
  const tauriConf = JSON.parse(read(FILES.tauriConf)).version;
  const cargoToml = matchOnce(read(FILES.cargoToml), /^version\s*=\s*"([^"]+)"/m, FILES.cargoToml)[1];
  const cargoLock = matchOnce(
    read(FILES.cargoLock),
    /\[\[package\]\]\r?\nname = "storygraph"\r?\nversion = "([^"]+)"/,
    FILES.cargoLock,
  )[1];
  return {
    packageJson,
    packageLockRoot: packageLock.version,
    packageLockPackage: packageLock.packages?.['']?.version,
    tauriConf,
    cargoToml,
    cargoLock,
  };
}

function check(version) {
  if (!SEMVER.test(version)) fail(`versión inválida "${version}" (se espera X.Y.Z o X.Y.Z-pre)`);
  const versions = currentVersions();
  const mismatched = Object.entries(versions).filter(([, v]) => v !== version);
  if (mismatched.length > 0) {
    fail(
      `versiones desincronizadas: ${Object.entries(versions)
        .map(([file, v]) => `${file}=${v}`)
        .join(', ')} (esperado ${version})`,
    );
  }
}

function setVersion(version) {
  if (!SEMVER.test(version)) fail(`versión inválida "${version}" (se espera X.Y.Z o X.Y.Z-pre)`);

  const packageJson = read(FILES.packageJson);
  matchOnce(packageJson, /^  "version": "[^"]+"/m, FILES.packageJson);
  write(
    FILES.packageJson,
    packageJson.replace(/^(  "version": ")[^"]+(")/m, (_, pre, post) => `${pre}${version}${post}`),
  );

  const packageLock = read(FILES.packageLock);
  matchOnce(packageLock, /^  "version": "[^"]+"/m, `${FILES.packageLock} (raíz)`);
  matchOnce(
    packageLock,
    /"packages": \{\r?\n    "": \{\r?\n      "name": "storygraph",\r?\n      "version": "[^"]+"/,
    `${FILES.packageLock} (packages[""])`,
  );
  write(
    FILES.packageLock,
    packageLock
      .replace(/^(  "version": ")[^"]+(")/m, (_, pre, post) => `${pre}${version}${post}`)
      .replace(
        /("packages": \{\r?\n    "": \{\r?\n      "name": "storygraph",\r?\n      "version": ")[^"]+(")/,
        (_, pre, post) => `${pre}${version}${post}`,
      ),
  );

  const tauriConf = read(FILES.tauriConf);
  matchOnce(tauriConf, /^  "version": "[^"]+"/m, FILES.tauriConf);
  write(
    FILES.tauriConf,
    tauriConf.replace(/^(  "version": ")[^"]+(")/m, (_, pre, post) => `${pre}${version}${post}`),
  );

  const cargoToml = read(FILES.cargoToml);
  matchOnce(cargoToml, /^version\s*=\s*"[^"]+"/m, FILES.cargoToml);
  write(
    FILES.cargoToml,
    cargoToml.replace(/^(version\s*=\s*")[^"]+(")/m, (_, pre, post) => `${pre}${version}${post}`),
  );

  const cargoLock = read(FILES.cargoLock);
  matchOnce(
    cargoLock,
    /\[\[package\]\]\r?\nname = "storygraph"\r?\nversion = "[^"]+"/,
    FILES.cargoLock,
  );
  write(
    FILES.cargoLock,
    cargoLock.replace(
      /(\[\[package\]\]\r?\nname = "storygraph"\r?\nversion = ")[^"]+(")/,
      (_, pre, post) => `${pre}${version}${post}`,
    ),
  );

  check(version);
  console.log(`Versión sincronizada: ${version}`);
}

const arg = process.argv[2];

if (!arg) {
  fail('uso: node scripts/bump-version.mjs <versión> | --check');
}

if (arg === '--check') {
  const version = JSON.parse(read(FILES.tauriConf)).version;
  check(version);
  console.log(version);
} else {
  setVersion(arg);
}
