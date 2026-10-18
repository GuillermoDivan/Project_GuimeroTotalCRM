import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

for (const component of ['QaBoundary', 'BusinessMysql']) test(`${component}: actual MySQL readiness requires mysqld and exact SQL port3306`, async () => {
  const source = await readFile(new URL(`../backend/src/test/java/com/Guimero/GestionTotal/${component}.java`, import.meta.url), 'utf8');
  const literal = source.match(/Wait\.forLogMessage\("((?:\\.|[^"\\])*)",\s*1\)/);
  assert.ok(literal, 'ACTUAL_READINESS_LITERAL_REQUIRED');
  // The production literal deliberately uses the common Java/JS regex subset; no mocked replacement pattern.
  const pattern = new RegExp(JSON.parse('"' + literal[1] + '"'));
  const sql = port => `2026-10-15 [Server] /usr/sbin/mysqld: ready for connections. Version: '8.0.36' socket: '/var/run/mysqld/mysqld.sock' port: ${port} MySQL Community Server`;
  const plugin = port => `2026-10-15 [Server] X Plugin ready for connections. Bind-address: '::' port: ${port}, socket: /var/run/mysqld/mysqlx.sock`;
  console.log(JSON.stringify({ scope: 'READINESS_PURE', component, mysql3306: pattern.test(sql(3306)), mysql33060: pattern.test(sql(33060)),
    xPlugin33060: pattern.test(plugin(33060)), xPlugin3306: pattern.test(plugin(3306)), dockerCalls: 0, jdbcCalls: 0 }));
  for (const valid of [sql(3306), sql(3306) + '\n', sql(3306) + '\r\n', 'mysqld: ready for connections. port: 3306',
    'mysqld.exe: ready for connections. port: 3306; local', plugin(33060) + '\n' + sql(3306)])
    assert.equal(pattern.test(valid), true, 'SQL_SERVICE_READY_3306_REQUIRED');
  for (const invalid of [sql(33060), sql(3307), sql(0), plugin(33060), plugin(3306),
    'mysqld: starting server. port: 3306', 'notmysqld: ready for connections. port: 3306',
    'mysqld: X Plugin ready for connections. port: 3306', 'mysqld: ready for connections. port: 3306x',
    sql(33060) + '\nunrelated service port: 3306', 'mysqld: ready for connections.\nunrelated service port: 3306'])
    assert.equal(pattern.test(invalid), false, 'OTHER_PORT_PLUGIN_OR_INCOMPLETE_SERVICE_MUST_NOT_ADMIT');
});
