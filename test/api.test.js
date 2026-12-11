process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.STORAGE_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'staydesk-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../server/db');
const { createApp } = require('../server/app');

let server; let base;
test.before(async () => {
  const db = open(':memory:');
  server = createApp(db).listen(0);
  await new Promise((r) => server.on('listening', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

// A tiny client that keeps its own cookie, like a browser tab.
function client() {
  let cookie = '';
  const call = async (method, url, body, isForm) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    let payload;
    if (body !== undefined) {
      if (isForm) payload = body;
      else { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    }
    const res = await fetch(base + url, { method, headers, body: payload, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (u) => call('GET', u), post: (u, b) => call('POST', u, b), patch: (u, b) => call('PATCH', u, b),
    put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), form: (m, u, f) => call(m, u, f, true)
  };
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const file = (field, buf, name, type) => { const f = new FormData(); f.append(field, new Blob([buf], { type }), name); return f; };

async function signUp(c, role, name, email) {
  const r = await c.post('/api/auth/register', { role, name, email, password: 'password123', phone: '0710000000' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.user;
}

test('accounts: validation, duplicates, login and logout', async () => {
  const c = client();
  assert.equal((await c.post('/api/auth/register', { role: 'student', name: 'Ab', email: 'bad', password: 'password123' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { role: 'student', name: 'Abel Dube', email: 'abel@example.com', password: 'short' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { role: 'admin', name: 'Abel Dube', email: 'abel@example.com', password: 'password123' })).status, 400);
  await signUp(c, 'student', 'Abel Dube', 'abel@example.com');
  assert.equal((await c.get('/api/auth/me')).data.user.email, 'abel@example.com');
  assert.equal((await client().post('/api/auth/register', { role: 'student', name: 'Abel Again', email: 'ABEL@example.com', password: 'password123' })).status, 409);
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/auth/me')).data.user, null);
  assert.equal((await c.post('/api/auth/login', { email: 'abel@example.com', password: 'wrong-password' })).status, 401);
  const ok = await c.post('/api/auth/login', { email: 'abel@example.com', password: 'password123' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.passwordHash, undefined);
  assert.equal(ok.data.user.password_hash, undefined);
});

test('access: anonymous and wrong-role requests are refused', async () => {
  const anon = client();
  assert.equal((await anon.get('/api/landlord/snapshot')).status, 401);
  assert.equal((await anon.get('/api/student/home')).status, 401);
  const s = client(); await signUp(s, 'student', 'Sam Student', 'sam@example.com');
  assert.equal((await s.get('/api/landlord/snapshot')).status, 403);
  const l = client(); await signUp(l, 'landlord', 'Lee Landlord', 'lee@example.com');
  assert.equal((await l.get('/api/student/home')).status, 403);
});

test('full journey: list, apply, approve, documents, rent, faults', async () => {
  const landlord = client(); await signUp(landlord, 'landlord', 'Pat Landlord', 'pat@example.com');
  const student = client(); const stu = await signUp(student, 'student', 'Thandi Student', 'thandi@example.com');
  const rival = client(); await signUp(rival, 'student', 'Rival Student', 'rival@example.com');

  const prop = (await landlord.post('/api/landlord/properties', { name: 'Belhar House', area: 'Belhar' })).data;
  const room = (await landlord.post('/api/landlord/properties/' + prop.id + '/rooms', { no: 'B1', type: 'Single' })).data;
  assert.equal(room.rent, 3200, 'rent defaults from the room type');
  assert.equal((await landlord.post('/api/landlord/properties/' + prop.id + '/rooms', { no: 'B1' })).status, 409, 'duplicate room number');

  // Not listed yet, so students cannot see it or apply.
  assert.equal((await student.get('/api/listings')).data.listings.length, 0);
  assert.equal((await student.post('/api/student/applications', { roomId: room.id })).status, 404);

  // Photo upload: a real signature is accepted, text pretending to be an image is not.
  assert.equal((await landlord.form('POST', '/api/landlord/rooms/' + room.id + '/photo', file('photo', Buffer.from('hello'), 'x.png', 'image/png'))).status, 400);
  const withPhoto = await landlord.form('POST', '/api/landlord/rooms/' + room.id + '/photo', file('photo', PNG, 'room.png', 'image/png'));
  assert.equal(withPhoto.status, 200);
  const photoRes = await fetch(base + withPhoto.data.photoUrl);
  assert.equal(photoRes.status, 200);

  assert.equal((await landlord.patch('/api/landlord/rooms/' + room.id, { listed: true })).data.listed, true);
  const listings = (await student.get('/api/listings?type=Single&maxRent=3500')).data.listings;
  assert.equal(listings.length, 1);
  assert.equal(listings[0].property.name, 'Belhar House');
  assert.equal((await student.get('/api/listings?maxRent=1000')).data.listings.length, 0);

  const applied = await student.post('/api/student/applications', { roomId: room.id, funding: 'NSFAS', message: 'Hello' });
  assert.equal(applied.status, 201);
  assert.equal((await student.post('/api/student/applications', { roomId: room.id })).status, 409, 'no double applications');
  await rival.post('/api/student/applications', { roomId: room.id, funding: 'Parent-paid' });

  const snap1 = (await landlord.get('/api/landlord/snapshot')).data;
  const app = snap1.applications.find((a) => a.studentId === stu.id);
  assert.equal(app.status, 'pending');
  assert.equal(app.passwordHash, undefined);

  assert.equal((await landlord.post('/api/landlord/applications/' + app.id + '/approve', {})).status, 200);
  const snap2 = (await landlord.get('/api/landlord/snapshot')).data;
  assert.equal(snap2.rooms[0].status, 'occupied');
  assert.equal(snap2.rooms[0].listed, false);
  assert.equal(snap2.tenants.length, 1);
  assert.equal(snap2.tenants[0].funding, 'NSFAS');
  assert.equal(snap2.applications.find((a) => a.name === 'Rival Student').status, 'declined', 'other applicants are declined');
  assert.equal((await student.get('/api/listings')).data.listings.length, 0);

  // Student home, documents.
  const home = (await student.get('/api/student/home')).data;
  assert.equal(home.lease.room.no, 'B1');
  assert.equal(home.documents.length, 3);
  assert.equal(home.documents.filter((d) => d.uploaded).length, 0);
  assert.equal(home.payment.displayStatus, 'nsfas_pending');
  assert.equal(home.payment.reference, 'B1-STUDENT');
  assert.equal((await rival.get('/api/student/home')).data.lease, null);

  assert.equal((await student.form('PUT', '/api/student/documents/lease', file('file', Buffer.from('just text'), 'lease.pdf', 'application/pdf'))).status, 400);
  assert.equal((await student.form('PUT', '/api/student/documents/passport', file('file', PDF, 'a.pdf', 'application/pdf'))).status, 400);
  const up = await student.form('PUT', '/api/student/documents/lease', file('file', PDF, '../../evil name.pdf', 'application/pdf'));
  assert.equal(up.status, 200);
  assert.ok(!up.data.fileName.includes('/'), 'path characters are stripped from the stored name');
  const replaced = await student.form('PUT', '/api/student/documents/lease', file('file', PDF, 'lease v2.pdf', 'application/pdf'));
  assert.equal(replaced.data.id, up.data.id, 'replacing keeps one document per kind');

  const dl = await student.get('/api/documents/' + up.data.id);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type').startsWith('application/pdf'), true);
  assert.equal((await landlord.get('/api/documents/' + up.data.id)).status, 200, 'the landlord can open it');
  assert.equal((await rival.get('/api/documents/' + up.data.id)).status, 404, 'other students cannot');
  assert.equal((await client().get('/api/documents/' + up.data.id)).status, 401);
  const snapDocs = (await landlord.get('/api/landlord/snapshot')).data;
  assert.ok(snapDocs.tenants[0].documents.lease, 'the landlord sees which documents are on file');

  // Rent.
  const pay = snapDocs.payments[0];
  assert.equal(pay.amountDue, 3200);
  assert.equal((await student.post('/api/student/rent/report-paid')).data.status, 'reported');
  assert.equal((await landlord.get('/api/landlord/snapshot')).data.payments[0].displayStatus, 'reported');
  const rem = await landlord.post('/api/landlord/payments/' + pay.id + '/remind');
  assert.deepEqual([rem.data.queued, rem.data.delivery], [true, 'logged_only']);
  const half = await landlord.post('/api/landlord/payments/' + pay.id + '/paid', { amount: 1000 });
  assert.equal(half.data.status, 'partial');
  const full = await landlord.post('/api/landlord/payments/' + pay.id + '/paid', {});
  assert.equal(full.data.status, 'paid');
  assert.equal((await student.post('/api/student/rent/report-paid')).status, 409);

  // Faults.
  const fault = await student.post('/api/student/issues', { title: 'No hot water', priority: 'High', details: 'Since Monday' });
  assert.equal(fault.status, 201);
  const issues = (await landlord.get('/api/landlord/snapshot')).data.issues;
  assert.equal(issues[0].reporter, 'Thandi Student');
  assert.equal(issues[0].roomId, room.id);
  assert.equal((await landlord.patch('/api/landlord/issues/' + issues[0].id, { status: 'progress' })).data.status, 'progress');
  assert.equal((await student.get('/api/student/home')).data.issues.length, 1);
  assert.equal((await rival.post('/api/student/issues', { title: 'x' })).status, 409, 'needs a room first');

  // Room condition, inventory.
  await landlord.put('/api/landlord/rooms/' + room.id + '/items/2', { cond: 'Poor' });
  assert.equal((await student.get('/api/student/home')).data.lease.room.items[2].cond, 'Poor');
  const asset = (await landlord.post('/api/landlord/assets', { propertyId: prop.id, name: 'Geyser', category: 'Plumbing' })).data;
  assert.equal((await landlord.patch('/api/landlord/assets/' + asset.id, { cond: 'Fair' })).data.cond, 'Fair');
  const stock = (await landlord.post('/api/landlord/stock', { name: 'Gas', qty: 1, minQty: 2 })).data;
  assert.equal((await landlord.patch('/api/landlord/stock/' + stock.id, { qty: 4 })).data.qty, 4);

  // Cannot delete an occupied room; moving out frees it.
  assert.equal((await landlord.del('/api/landlord/rooms/' + room.id)).status, 409);
  assert.equal((await landlord.del('/api/landlord/leases/' + snapDocs.tenants[0].leaseId)).status, 200);
  assert.equal((await landlord.get('/api/landlord/snapshot')).data.rooms[0].status, 'vacant');
  assert.equal((await student.get('/api/student/home')).data.lease, null);
});

test('isolation: one landlord cannot see or change another landlord data', async () => {
  const a = client(); await signUp(a, 'landlord', 'Landlord A', 'a@example.com');
  const b = client(); await signUp(b, 'landlord', 'Landlord B', 'b@example.com');
  const prop = (await a.post('/api/landlord/properties', { name: 'A House' })).data;
  const room = (await a.post('/api/landlord/properties/' + prop.id + '/rooms', { no: '1' })).data;
  await a.post('/api/landlord/rooms/' + room.id + '/tenant', { name: 'Tenant One', funding: 'Self-paid' });

  const snapB = (await b.get('/api/landlord/snapshot')).data;
  assert.deepEqual([snapB.properties.length, snapB.rooms.length, snapB.tenants.length], [0, 0, 0]);
  assert.equal((await b.patch('/api/landlord/rooms/' + room.id, { rent: 1 })).status, 404);
  assert.equal((await b.del('/api/landlord/rooms/' + room.id)).status, 404);
  assert.equal((await b.post('/api/landlord/properties/' + prop.id + '/rooms', { no: '2' })).status, 404);
  assert.equal((await b.post('/api/landlord/issues', { title: 'x', roomId: room.id })).status, 404);
  assert.equal((await b.put('/api/landlord/rooms/' + room.id + '/items/0', { cond: 'Poor' })).status, 404);
  const payA = (await a.get('/api/landlord/snapshot')).data.payments[0];
  assert.equal(payA.displayStatus, 'due', 'a lease that starts today is not overdue');
  const payId = payA.id;
  assert.equal((await b.post('/api/landlord/payments/' + payId + '/paid', {})).status, 404);
  assert.equal((await b.del('/api/landlord/properties/' + prop.id)).status, 404);
  assert.equal((await a.del('/api/landlord/properties/' + prop.id)).status, 409, 'cannot delete a property with tenants');
});

test('bad input is rejected cleanly', async () => {
  const l = client(); await signUp(l, 'landlord', 'Input Tester', 'input@example.com');
  assert.equal((await l.post('/api/landlord/properties', {})).status, 400);
  assert.equal((await l.post('/api/landlord/properties', { name: 'x'.repeat(500) })).status, 400);
  const p = (await l.post('/api/landlord/properties', { name: 'Test' })).data;
  assert.equal((await l.post('/api/landlord/properties/' + p.id + '/rooms', { no: '1', rent: -5 })).status, 400);
  assert.equal((await l.post('/api/landlord/properties/' + p.id + '/rooms', { no: '1', type: 'Castle' })).status, 400);
  assert.equal((await l.patch('/api/landlord/rooms/abc', { rent: 1 })).status, 404);
  const room = (await l.post('/api/landlord/properties/' + p.id + '/rooms', { no: '9' })).data;
  assert.equal((await l.patch('/api/landlord/rooms/' + room.id, { status: 'occupied' })).status, 400, 'occupied is only set by a lease');
  await l.patch('/api/landlord/rooms/' + room.id, { status: 'maintenance' });
  assert.equal((await l.patch('/api/landlord/rooms/' + room.id, { listed: true })).status, 409, 'cannot list a room under repair');
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' });
  assert.equal(res.status, 400);
});
