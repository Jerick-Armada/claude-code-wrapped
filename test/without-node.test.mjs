import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { put } from './fixtures.mjs';

const script = resolve(import.meta.dirname, '../skills/wrapped/scripts/without-node.sh');
const system = `${{ darwin: 'darwin', linux: 'linux' }[process.platform]}-${process.arch}`;
const [, name, print] = readFileSync(script, 'utf8').match(new RegExp(`(${system}\\.tar\\.\\w+) ([0-9a-f]{64})`));
const version = readFileSync(script, 'utf8').match(/^version=(.+)$/m)[1];

// A pretend nodejs.org: `curl` hands over a small archive whose `node` writes down how it was called.
function computer({ fingerprint = print, online = true, exit = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'wrapped-no-node-'));
  const temp = join(root, 'temp');
  mkdirSync(temp);
  const top = `node-${version}-${name.replace(/\.tar\.\w+$/, '')}`;
  chmodSync(put(root, `${top}/bin/node`, `#!/bin/sh\n[ "$1" = --version ] && echo ${version} && exit 0\necho "$@" >> "${root}/ran"\necho '{"path":"x"}'\nexit ${exit}\n`), 0o755);
  execFileSync('tar', ['-cf', join(root, 'node.tar'), '-C', root, top]);
  const tool = (file, body) => chmodSync(put(root, `bin/${file}`, `#!/bin/sh\n${body}\n`), 0o755);
  tool('curl', `echo "$@" >> "${root}/asked"\n${online ? `while [ $# -gt 0 ]; do [ "$1" = -o ] && cp "${root}/node.tar" "$2"; shift; done` : 'exit 6'}`);
  for (const sum of ['shasum', 'sha256sum']) tool(sum, `echo "${fingerprint}  file"`);
  const lines = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8').trim().split('\n') : []);
  return {
    root, temp, ran: () => lines('ran'), asked: () => lines('asked'),
    run: (...args) => spawnSync('sh', [script, ...args], { env: { PATH: `${join(root, 'bin')}:/usr/bin:/bin`, TMPDIR: temp }, encoding: 'utf8' }),
  };
}

test('gets Node once, runs every command with it, and deletes it after the page is made', () => {
  const pc = computer();
  const first = pc.run('latest');
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, '{"path":"x"}\n');
  pc.run('collect');
  assert.equal(readdirSync(pc.temp).length, 1);
  assert.equal(pc.run('build', '--stats', 'a b').status, 0);
  assert.equal(pc.asked().length, 1);
  assert.ok(pc.asked()[0].includes(`https://nodejs.org/dist/${version}/node-${version}-${name}`));
  assert.match(pc.ran()[2], /wrapped\.mjs build --stats a b$/);
  assert.deepEqual(readdirSync(pc.temp), []);
});

test('a refused page keeps the copy for the next try, and passes the exit code on', () => {
  const pc = computer({ exit: 2 });
  assert.equal(pc.run('build').status, 2);
  assert.equal(readdirSync(pc.temp).length, 1);
});

test('a download with the wrong fingerprint is never run and never kept', () => {
  const pc = computer({ fingerprint: 'f'.repeat(64) });
  const out = pc.run('latest');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /fingerprint/);
  assert.deepEqual(pc.ran(), []);
  assert.deepEqual(readdirSync(pc.temp), []);
});

test('no internet -> says so and leaves nothing behind', () => {
  const pc = computer({ online: false });
  const out = pc.run('latest');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /could not be downloaded/);
  assert.deepEqual(readdirSync(pc.temp), []);
});

test('a folder somebody else put in its place is not used', () => {
  const pc = computer();
  pc.run('latest');
  const [folder] = readdirSync(pc.temp);
  const other = computer();
  symlinkSync(join(pc.temp, folder), join(other.temp, folder));
  const out = other.run('latest');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /not yours/);
  assert.deepEqual(other.ran(), []);
});

test('clean deletes the copy without getting one first', () => {
  const pc = computer({ exit: 2 });
  pc.run('build');
  assert.equal(pc.run('clean').status, 0);
  assert.deepEqual(readdirSync(pc.temp), []);
  assert.equal(pc.run('clean').status, 0);
  assert.equal(pc.asked().length, 1);
});
