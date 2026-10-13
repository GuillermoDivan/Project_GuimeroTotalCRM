// Source characterization only: no application imports, transpilation, servers or host .env.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

const source = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const expectedNames = ['DB_URL', 'DB_USERNAME', 'DB_PASSWORD', 'JWT_SECRET', 'FRONTEND_URL',
  'MAIL_USERNAME', 'MAIL_PASSWORD', 'CONTACT_NOTIFICATION_TO'];

test('local browser declaration and eight direct consumers retain the development API source', async () => {
  const file = 'frontend/src/environments/environment.development.ts';
  const declaration = await source(file);
  const fields = [...declaration.matchAll(/^\s*(\w+)\s*:\s*([^,\r\n]+)/gm)];
  assert.deepEqual(fields.map(field => field[1]).sort(), ['apiUrl', 'production'], file);
  assert.equal(fields.find(field => field[1] === 'apiUrl')[2], "'http://localhost:8080/api'", file + ': apiUrl');
  assert.equal(fields.find(field => field[1] === 'production')[2], 'false', file + ': production');
  assert.match(await source('frontend/src/environments/environment.ts'), /^export const environment = \{\};\s*$/);

  const consumers = [
    ['services/auth/auth.service.ts', 'auth'],
    ['services/client/client-service.ts', 'clients'],
    ['services/company/company-service.ts', 'companies'],
    ['services/task/task-service.ts', 'tasks'],
    ['services/users/user-service.ts', 'users'],
    ['services/contact/contact-service.ts', 'contact-message'],
    ['services/rate-limit.service.ts', null],
    ['interceptors/auth.interceptor.ts', null],
  ];
  for (const [relative, resource] of consumers) {
    const consumer = 'frontend/src/app/' + relative, text = await source(consumer);
    const imports = [...text.matchAll(/import\s*\{\s*environment\s*\}\s*from\s*['"]([^'"]+)['"]/g)];
    assert.equal(imports.length, 1, consumer + ': single environment import');
    assert.equal(path.posix.normalize(path.posix.join(path.posix.dirname(consumer), imports[0][1] + '.ts')), file, consumer);
    assert.ok(text.includes(resource ? '${environment.apiUrl}/' + resource : 'new URL(environment.apiUrl)'), consumer + ': API consumer');
  }
});

test('backend template and bilingual catalog match only the eight existing main placeholders', async () => {
  const main = await source('backend/src/main/resources/application.properties');
  const references = [...main.matchAll(/\$\{([A-Z_]+)(?::([^}]*))?\}/g)];
  assert.deepEqual([...new Set(references.map(match => match[1]))].sort(), [...expectedNames].sort());
  const optional = references.filter(match => match[2] !== undefined);
  assert.equal(optional.length, 2, 'two FRONTEND_URL consumers');
  for (const match of optional) {
    assert.equal(match[1], 'FRONTEND_URL');
    assert.equal(match[2], 'http://localhost:4200');
  }
  const template = await source('backend/.env.example');
  const assignments = template.split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  assert.equal(assignments.length, 8, 'exactly eight template assignments');
  const entries = assignments.map(line => {
    assert.match(line, /^[A-Z_]+=[^\r\n]+$/, 'template assignment format');
    return line.split('=');
  });
  assert.deepEqual(entries.map(entry => entry[0]).sort(), [...expectedNames].sort(), 'template names, no duplicates');
  for (const [name, value] of entries) {
    if (name === 'FRONTEND_URL') assert.equal(value, 'http://localhost:4200', name);
    else assert.match(value, /^REPLACE_WITH_LOCAL_[A-Z_]+$/, name + ': documentary placeholder');
  }
  const catalog = await source('docs/environment-contracts.md');
  const rows = [...catalog.matchAll(/^\| `([A-Z_]+)` \|/gm)].map(match => match[1]);
  assert.deepEqual(rows.slice(0, 8).sort(), [...expectedNames].sort(), 'English catalog');
  assert.deepEqual(rows.slice(8).sort(), [...expectedNames].sort(), 'Spanish catalog');
});

test('Angular declaration keeps the backend template outside its sole public asset input', async () => {
  const angular = JSON.parse(await source('frontend/angular.json'));
  const { build, serve } = angular.projects['gestion-crm'].architect;
  assert.deepEqual(build.options.assets, [{ glob: '**/*', input: 'public' }]);
  assert.equal(build.defaultConfiguration, 'production');
  assert.equal(serve.defaultConfiguration, 'development');
  assert.deepEqual(build.configurations.development.fileReplacements, [{
    replace: 'src/environments/environment.ts', with: 'src/environments/environment.development.ts',
  }]);
});
