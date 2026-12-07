'use strict';

const assert = require('node:assert');
const { newDb } = require('pg-mem');
const db = require('../lib/db');
const handler = require('../lib/handler');

const memory = newDb({ autoCreateForeignKeyIndices: true });
const { Pool } = memory.adapters.createPg();
const pool = new Pool();
db.setPool(pool);

let cookie = '';

function request(method, url, body) {
  return new Promise(resolve => {
    const headers = { host: 'localhost' };
    if (cookie) headers.cookie = cookie;
    const req = { method, url, headers, body };
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(name, value) {
        this.headers[String(name).toLowerCase()] = value;
      },
      end(payload) {
        const setCookie = this.headers['set-cookie'];
        if (setCookie) cookie = String(setCookie).split(';')[0];
        resolve({ status: this.statusCode, headers: this.headers, body: payload ? JSON.parse(payload) : null });
      }
    };
    handler(req, res).catch(error => resolve({ status: 500, body: { error: error.message } }));
  });
}

(async () => {
  let res = await request('GET', '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.database, true);

  res = await request('POST', '/api/auth?action=register', { username: 'Test Spieler', password: 'passwort123' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.user.username, 'Test Spieler');

  res = await request('GET', '/api/auth?action=me');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.user.username, 'Test Spieler');

  res = await request('GET', '/api/forum?action=home');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.categories.length, 11);
  assert.equal(res.body.stats.members, 2);

  res = await request('POST', '/api/forum?action=create-thread', {
    categoryId: 'support',
    title: 'Testthema für den Ablauf',
    prefix: 'Frage',
    content: 'Das ist der erste Beitrag.'
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const threadId = res.body.id;

  res = await request('GET', `/api/forum?action=thread&id=${threadId}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.posts.length, 1);
  assert.equal(res.body.thread.views, 1);

  res = await request('POST', '/api/forum?action=reply', { threadId, content: 'Erste Antwort.' });
  assert.equal(res.status, 201, JSON.stringify(res.body));

  res = await request('GET', `/api/forum?action=thread&id=${threadId}`);
  assert.equal(res.body.posts.length, 2);
  assert.equal(res.body.posts[1].content, 'Erste Antwort.');
  const postId = res.body.posts[0].id;

  res = await request('POST', '/api/forum?action=like', { postId });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.liked, true);
  assert.equal(res.body.likes, 1);

  res = await request('POST', '/api/forum?action=like', { postId });
  assert.equal(res.body.liked, false);
  assert.equal(res.body.likes, 0);

  res = await request('GET', '/api/forum?action=category&id=support');
  assert.equal(res.status, 200);
  assert.equal(res.body.threads.length, 1);
  assert.equal(res.body.threads[0].post_count, 2);

  res = await request('GET', '/api/forum?action=search&q=Testthema');
  assert.equal(res.status, 200);
  assert.ok(res.body.results.length >= 1);

  res = await request('GET', '/api/forum?action=members');
  assert.equal(res.body.members.length, 2);
  assert.equal(res.body.members[0].posts, 2);
  assert.equal(res.body.members[0].role, 'Mitglied');

  res = await request('GET', '/api/forum?action=latest');
  assert.ok(res.body.posts.length >= 2);

  cookie = '';
  res = await request('POST', '/api/forum?action=create-thread', {
    categoryId: 'support',
    title: 'Ohne Anmeldung',
    prefix: 'Frage',
    content: 'Das darf nicht funktionieren.'
  });
  assert.equal(res.status, 401, JSON.stringify(res.body));

  /* Eigenes Konto anlegen und wieder anmelden */
  cookie = '';
  res = await request('POST', '/api/auth?action=register', { username: 'Max Mustermann', password: 'geheim123' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.user.username, 'Max Mustermann');
  assert.equal(res.body.user.characters, undefined);

  res = await request('POST', '/api/auth?action=register', { username: 'max  mustermann', password: 'geheim123' });
  assert.equal(res.status, 409, JSON.stringify(res.body));

  res = await request('POST', '/api/auth?action=register', { username: 'ab', password: 'geheim123' });
  assert.equal(res.status, 400, JSON.stringify(res.body));

  res = await request('POST', '/api/auth?action=register', { username: 'Kurzes Passwort', password: 'kurz' });
  assert.equal(res.status, 400, JSON.stringify(res.body));

  cookie = '';
  res = await request('POST', '/api/auth?action=login', { username: 'max mustermann', password: 'falsch123' });
  assert.equal(res.status, 401, JSON.stringify(res.body));

  res = await request('POST', '/api/auth?action=login', { username: 'max mustermann', password: 'geheim123' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.user.username, 'Max Mustermann');

  /* Projektinhaber anmelden, Ränge anlegen und Farben ändern */
  cookie = '';
  res = await request('POST', '/api/auth?action=login', { username: 'tomgro10@yahoo.com', password: 'Tg547466!!' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.user.role, 'Projektinhaber');
  assert.equal(res.body.user.isOwner, true);
  assert.equal(res.body.user.roleColors.length, 3);

  res = await request('GET', '/api/forum?action=roles');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.roles.length, 4);
  const ownerRole = res.body.roles.find(role => role.isOwner);
  assert.equal(ownerRole.name, 'Projektinhaber');

  res = await request('POST', '/api/forum?action=role-save', {
    name: 'Testrang',
    colors: ['#ff0000', '#00ff00', '#0000ff'],
    angle: 45
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.roles.length, 5);
  const testRole = res.body.roles.find(role => role.name === 'Testrang');
  assert.deepEqual(testRole.colors, ['#ff0000', '#00ff00', '#0000ff']);
  assert.equal(testRole.angle, 45);

  res = await request('POST', '/api/forum?action=role-save', { name: 'Testrang', colors: ['#ffffff', '#000000'] });
  assert.equal(res.status, 409, JSON.stringify(res.body));

  res = await request('POST', '/api/forum?action=role-save', { name: 'Kaputt', colors: ['#ffffff'] });
  assert.equal(res.status, 400, JSON.stringify(res.body));

  res = await request('POST', '/api/forum?action=role-save', {
    id: testRole.id,
    name: 'Testrang',
    colors: ['#111111', '#eeeeee'],
    angle: 200
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.roles.find(role => role.id === testRole.id).angle, 200);

  res = await request('GET', '/api/forum?action=members');
  const testUser = res.body.members.find(member => member.username === 'Test Spieler');
  assert.ok(testUser);

  res = await request('POST', '/api/forum?action=member-role', { userId: testUser.id, roleId: testRole.id });
  assert.equal(res.status, 200, JSON.stringify(res.body));

  res = await request('GET', '/api/forum?action=members');
  assert.equal(res.body.members.find(member => member.id === testUser.id).role, 'Testrang');

  res = await request('POST', '/api/forum?action=role-delete', { id: ownerRole.id });
  assert.equal(res.status, 400, JSON.stringify(res.body));

  /* normale Mitglieder dürfen keine Ränge verwalten */
  cookie = '';
  res = await request('POST', '/api/auth?action=login', { username: 'Test Spieler', password: 'passwort123' });
  assert.equal(res.status, 200, JSON.stringify(res.body));

  res = await request('POST', '/api/forum?action=role-save', { name: 'Hack', colors: ['#000000', '#ffffff'] });
  assert.equal(res.status, 403, JSON.stringify(res.body));

  res = await request('POST', '/api/forum?action=role-delete', { id: testRole.id });
  assert.equal(res.status, 403, JSON.stringify(res.body));

  /* Testrang wieder aufräumen */
  cookie = '';
  res = await request('POST', '/api/auth?action=login', { username: 'tomgro10@yahoo.com', password: 'Tg547466!!' });
  assert.equal(res.status, 200, JSON.stringify(res.body));

  res = await request('POST', '/api/forum?action=role-delete', { id: testRole.id });
  assert.equal(res.status, 200, JSON.stringify(res.body));

  res = await request('GET', '/api/forum?action=members');
  assert.equal(res.body.members.find(member => member.id === testUser.id).role, 'Mitglied');

  res = await request('GET', '/api/forum?action=thread&id=99999');
  assert.equal(res.status, 404);

  console.log('Smoke-Test OK');
  await pool.end();
})().catch(async error => {
  console.error(error);
  process.exit(1);
});
