import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const revision = 'a'.repeat(40);
const digest = `registry.example/pricetoken@sha256:${'b'.repeat(64)}`;
const oldImage = `sha256:${'c'.repeat(64)}`;
const newImage = `sha256:${'d'.repeat(64)}`;
const standalone = '380e4eab84b0c0bcc34a661fd91741df683a4745079d20b57f1cbfd9d536eead';
let directory: string;

function executable(name: string, source: string) {
  writeFileSync(path.join(directory, 'bin', name), source, { mode: 0o755 });
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'pricetoken-deploy-'));
  mkdirSync(path.join(directory, 'bin'));
  writeFileSync(path.join(directory, '.env'), 'PORT=3001\n');
  executable('flock', '#!/bin/sh\nexit 0\n');
  executable('sleep', '#!/bin/sh\nexit 0\n');
  executable(
    'curl',
    `#!/usr/bin/env node
process.stdout.write(JSON.stringify({status:'ok',database:'connected',redis:'connected'}));
`
  );
  executable(
    'docker',
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const command = args.join(' ');
fs.appendFileSync(process.env.OPERATIONS, JSON.stringify(args)+'\\n');
const state = process.env.OPERATIONS + '.image';
const id = process.env.ADOPT ? '${standalone}' : 'e'.repeat(64);
if (command === 'inspect --format {{.Image}} pricetoken-web-1') {
  process.stdout.write(fs.existsSync(state) ? fs.readFileSync(state, 'utf8') : '${oldImage}');
} else if (command === 'inspect pricetoken-web-1') {
  const Labels = process.env.ADOPT ? {} : {'com.docker.compose.project':'pricetoken-runtime'};
  process.stdout.write(JSON.stringify([{Id:id,State:{Running:true},NetworkSettings:{Networks:{pricetoken_default:{}}},
    Config:{Labels,Env:['PORT=3001']},Mounts:[],HostConfig:{Init:true,PortBindings:{}}}]));
} else if (command === 'inspect -f {{.Id}} pricetoken-web-1') process.stdout.write(id);
else if (command.includes('{{.State.Running}}')) process.stdout.write('false');
else if (command.includes('{{.Name}}')) process.stdout.write('/pricetoken-pre-compose-init');
else if (command.includes('{{.HostConfig.Init}}')) process.stdout.write('true');
else if (args[0]==='rename' && process.env.RENAME_FAIL && args[1]===id && args[2]==='pricetoken-pre-compose-init') {
  process.exit(1);
} else if (command.includes('pg_database_size')) process.stdout.write('1024');
else if (command.startsWith('image inspect')) {
  process.stdout.write(command.includes('revision') ? '${revision}' : command.includes('Architecture') ? 'amd64' : '${newImage}');
} else if (command.includes('config --format json')) {
  process.stdout.write(JSON.stringify({services:{web:{init:!process.env.NO_INIT,environment:{PORT:process.env.SETTINGS_CHANGE ? '3002' : '3001'},ports:process.env.PORT_CHANGE ? [{target:3001,published:'3002',host_ip:'127.0.0.1'}] : []}}}));
} else if (command.includes('schema.prisma') && !command.includes('db push')) {
  process.stdout.write(command.startsWith('run ') && process.env.SCHEMA_CHANGE ? 'new schema' : 'same schema');
} else if (command.includes('test -w /app/apps/web/data')) {
  const root = process.env.OPERATIONS + '.root';
  for (const dir of ['/app/data', '/app/apps/web/data']) {
    fs.mkdirSync(root + dir, {recursive:true});
    fs.writeFileSync(root + dir + '/analytics.db', 'fixture');
  }
  fs.writeFileSync(root + '/mountinfo', [
    '123 45 0:9 / /app/data ' + (process.env.LEGACY_RW ? 'rw' : 'ro') + ',relatime - ext4 disk rw',
    '124 45 0:9 / /app/apps/web/data ' + (process.env.UNWRITABLE ? 'ro' : 'rw') + ',relatime - ext4 disk rw',
  ].join('\\n'));
  const probe = args.at(-1).replaceAll('/proc/self/mountinfo',root+'/mountinfo')
    .replaceAll('test -s /app/', 'test -s '+root+'/app/')
    .replaceAll('test -w /app/', 'test -w '+root+'/app/');
  process.exit(require('node:child_process').spawnSync('/bin/sh',['-ec',probe]).status);
} else if (command.includes('pg_dump')) process.stdout.write('backup');
else if (command.includes('pg_restore') && process.env.BACKUP_FAILURE) process.exit(1);
else if (command.startsWith('container inspect')) process.exit(1);
else if (command.includes(' up ')) {
  const override = args.filter((value) => value.endsWith('/image.json'))[0];
  const image = JSON.parse(fs.readFileSync(override)).services.web.image;
  fs.writeFileSync(state, image.startsWith('sha256:') ? image : '${newImage}');
} else if (command.includes('runtime-tools/scripts/seed.cjs') && process.env.SEED_FAILURE) process.exit(1);
`
  );
  writeFileSync(
    path.join(directory, 'checker.py'),
    `import os, sys
with open(os.environ['OPERATIONS'], 'a') as output:
    output.write('CHECK ' + sys.argv[1] + '\\n')
sys.exit(1 if os.environ.get('FAIL_PHASE') == sys.argv[1] else 0)
`
  );
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

function deploy(extra: Record<string, string> = {}, expanded = '1000') {
  const result = spawnSync(
    'bash',
    [
      path.resolve('scripts/deploy-image.sh'),
      directory,
      revision,
      digest,
      expanded,
      '500',
      'https://example.test/health',
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${path.join(directory, 'bin')}:${process.env.PATH}`,
        OPERATIONS: path.join(directory, 'operations'),
        PRODUCTION_CAPACITY_CHECKER: path.join(directory, 'checker.py'),
        PRODUCTION_DEPLOY_LOCK_FILE: path.join(directory, 'lock'),
        PRODUCTION_IMAGE_RETENTION_DIR: path.join(directory, 'retention'),
        ...extra,
      },
    }
  );
  const operations = (() => {
    try {
      return readFileSync(path.join(directory, 'operations'), 'utf8');
    } catch {
      return '';
    }
  })();
  return { ...result, operations };
}

describe('immutable image deployment', () => {
  it('rejects a writable legacy mount before changing production', () => {
    const result = deploy({ LEGACY_RW: '1' });
    expect(result.status).toBe(1);
    expect(result.operations).not.toContain('"push"');
    expect(result.operations).not.toContain('"up"');
  });

  it('keeps the writer running if the new image cannot write the active database', () => {
    const result = deploy({ ADOPT: '1', UNWRITABLE: '1' });
    expect(result.status).toBe(1);
    expect(result.operations).not.toContain('"stop"');
    expect(result.operations).not.toContain('"push"');
  });

  it('refuses a replacement without init before touching the web container', () => {
    const result = deploy({ NO_INIT: '1' });
    expect(result.stderr).toContain('requires Docker init');
    expect(result.operations).not.toContain('"stop"');
  });

  it('adopts the reviewed standalone container only on the first rollout', () => {
    const result = deploy({ ADOPT: '1' });
    expect(result.status, result.stderr).toBe(0);
    expect(result.operations).toContain(`"rename","${standalone}","pricetoken-pre-compose-init"`);
    expect(result.operations).toContain('"compose","-p","pricetoken-runtime"');
  });

  it.each(['RENAME_FAIL', 'SEED_FAILURE'])('restores the standalone container on %s', (failure) => {
    const result = deploy({ ADOPT: '1', [failure]: '1' });
    expect(result.status).toBe(1);
    expect(result.operations).toContain(`"start","${standalone}"`);
    expect(result.operations).not.toContain('"down"');
  });
  it('rejects unknown image size before contacting Docker', () => {
    const result = deploy({}, '0');
    expect(result.status).not.toBe(0);
    expect(result.operations).toBe('');
  });

  it('leaves the running stack unchanged when import capacity is insufficient', () => {
    const result = deploy({ FAIL_PHASE: 'before-import' });
    expect(result.status).not.toBe(0);
    expect(result.operations).not.toContain('"pull"');
    expect(result.operations).not.toContain('"up"');
  });

  it('stops after a pull consumes the reserved capacity', () => {
    const result = deploy({ FAIL_PHASE: 'before-switch' });
    expect(result.status).not.toBe(0);
    expect(result.operations).toContain('"pull"');
    expect(result.operations).not.toContain('pg_dump');
    expect(result.operations).not.toContain('"up"');
  });

  it('rejects unreviewed schema changes before migrations or replacement', () => {
    const result = deploy({ SCHEMA_CHANGE: '1' });
    expect(result.status).not.toBe(0);
    expect(result.operations).not.toContain('"push"');
    expect(result.operations).not.toContain('"up"');
  });

  it('rejects changed runtime credentials or settings before mutation', () => {
    const result = deploy({ SETTINGS_CHANGE: '1' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime settings differ');
    expect(result.operations).not.toContain('pg_dump');
  });

  it('preserves a backup and both image identities on successful deployment', () => {
    const result = deploy();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`Deployed ${revision}`);
    expect(result.operations).toContain('"pg_restore","--file=/dev/null"');
    expect(result.operations.indexOf('pg_restore')).toBeLessThan(
      result.operations.indexOf('"push"')
    );
    expect(
      JSON.parse(readFileSync(path.join(directory, 'retention/pricetoken.json'), 'utf8'))
    ).toEqual({ protected_images: [oldImage, newImage] });
  });

  it('rejects changed published ports before replacing the application', () => {
    const result = deploy({ PORT_CHANGE: '1' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime mounts or ports differ');
    expect(result.operations).not.toContain('"up"');
  });

  it('rejects an unreadable backup before migration or replacement', () => {
    const result = deploy({ BACKUP_FAILURE: '1' });
    expect(result.status).not.toBe(0);
    expect(result.operations).toContain('"pg_restore","--file=/dev/null"');
    expect(result.operations).not.toContain('"push"');
    expect(result.operations).not.toContain('"up"');
  });

  it('restores the previous image and retains the database when seeding fails', () => {
    const result = deploy({ SEED_FAILURE: '1' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('previous image verified healthy');
    expect(readFileSync(path.join(directory, 'operations.image'), 'utf8')).toBe(oldImage);
    expect(result.operations).not.toContain('"prune"');
  });
});
