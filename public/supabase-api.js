/* StayDesk -> Supabase.
   The website talks to one function, api(method, url, body). When config.js has a Supabase URL and key,
   this file answers those calls by reading and writing your Supabase tables, Auth and Storage. */
(function () {
  var cfg = window.STAYDESK_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return;
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });

  var GRACE_DAYS = 7;
  var TYPE_RENT = { Single: 3200, 'En-suite': 3900, Studio: 5200, Shared: 2400 };
  var ITEMS = ['Bed and mattress', 'Desk and chair', 'Wardrobe', 'Window and curtains', 'Key set (2)'];
  var INCLUDES = ['Bed and mattress', 'Desk and chair', 'Wardrobe', 'Window and curtains'];
  var PHOTO_BUCKET = 'room-photos', DOC_BUCKET = 'tenant-documents';
  var KINDS = ['lease', 'id', 'deposit'];

  function pad(n) { return String(n).padStart(2, '0'); }
  function period() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function today() { var d = new Date(); return period() + '-' + pad(d.getDate()); }
  function fail(msg, status) { var e = new Error(msg); e.status = status || 400; return e; }

  function friendly(err) {
    if (!err) return null;
    var m = err.message || String(err);
    if (/row-level security/i.test(m)) return fail('You are not allowed to do that.', 403);
    if (/duplicate key|already exists/i.test(m)) return fail(/rooms_property_id_no_key|\(property_id, no\)/.test(m + (err.details || '')) ? 'That room number already exists in this property.' : 'That already exists.', 409);
    if (/JWT|not authenticated|invalid token/i.test(m) || err.status === 401) return fail('Please sign in again.', 401);
    if (/Invalid login credentials/i.test(m)) return fail('Wrong email or password.', 401);
    if (/User already registered/i.test(m)) return fail('That email already has an account. Sign in instead.', 409);
    if (/Password should be at least/i.test(m)) return fail('Use a password of at least 8 characters.', 400);
    return fail(m, err.status || 400);
  }
  function ok(r) { if (r.error) throw friendly(r.error); return r.data; }

  function displayStatus(p, funding) {
    if (p.status !== 'due') return p.status;
    if (funding === 'NSFAS') return 'nsfas_pending';
    var due = new Date(p.due_date + 'T00:00:00'); due.setDate(due.getDate() + GRACE_DAYS);
    return new Date() > due ? 'overdue' : 'due';
  }
  function photoUrl(path) { return path ? sb.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl : null; }

  async function uid() {
    var r = await sb.auth.getSession();
    var s = r.data && r.data.session;
    if (!s) throw fail('Please sign in again.', 401);
    return s.user.id;
  }
  async function profile(id) {
    var r = await sb.from('profiles').select('id,role,name,email,phone').eq('id', id).maybeSingle();
    if (r.error) throw friendly(r.error);
    if (!r.data) throw fail('Please sign in again.', 401);
    return r.data;
  }

  /* ---------- auth ---------- */
  async function register(b) {
    if (!b.email || !b.password || !b.name) throw fail('Name, email and password are needed.');
    var r = await sb.auth.signUp({ email: b.email, password: b.password, options: { data: { role: b.role === 'landlord' ? 'landlord' : 'student', name: b.name, phone: b.phone || '' } } });
    if (r.error) throw friendly(r.error);
    if (!r.data.session) throw fail('Account created. Check your email and click the confirmation link, then sign in.', 200);
    return { user: await profile(r.data.user.id) };
  }
  async function login(b) {
    var r = await sb.auth.signInWithPassword({ email: b.email, password: b.password });
    if (r.error) throw friendly(r.error);
    return { user: await profile(r.data.user.id) };
  }
  async function me() { return { user: await profile(await uid()) }; }

  /* ---------- landlord ---------- */
  async function snapshot() {
    var me_ = await uid();
    ok(await sb.rpc('ensure_rent_period', { p_period: period() }));
    var props = ok(await sb.from('properties').select('id,name,area').eq('landlord_id', me_).order('id'));
    var pids = props.map(function (p) { return p.id; });
    var empty = !pids.length;
    var rooms = empty ? [] : ok(await sb.from('rooms').select('*, room_items(idx,cond)').in('property_id', pids).order('id'));
    var rids = rooms.map(function (r) { return r.id; });
    var leases = rids.length ? ok(await sb.from('leases').select('*, documents(id,kind,original_name,uploaded_at)').in('room_id', rids).eq('status', 'active').order('id')) : [];
    var lids = leases.map(function (l) { return l.id; });
    var pays = lids.length ? ok(await sb.from('payments').select('*, reminders(id)').in('lease_id', lids).eq('period', period())) : [];
    var apps = rids.length ? ok(await sb.from('applications').select('*, profiles(name)').in('room_id', rids).order('created_at', { ascending: false })) : [];
    var issues = empty ? [] : ok(await sb.from('issues').select('*, profiles(name)').in('property_id', pids).order('created_at', { ascending: false }));
    var assets = empty ? [] : ok(await sb.from('assets').select('*').in('property_id', pids).order('id'));
    var stock = ok(await sb.from('stock').select('*').eq('landlord_id', me_).order('id'));
    var fundingByLease = {}; leases.forEach(function (l) { fundingByLease[l.id] = l.funding; });
    return {
      properties: props,
      rooms: rooms.map(function (r) {
        var m = {}; (r.room_items || []).forEach(function (x) { m[x.idx] = x.cond; });
        return { id: r.id, propertyId: r.property_id, no: r.no, type: r.type, rent: r.rent, status: r.status, listed: r.listed, photoUrl: photoUrl(r.photo_path),
          items: ITEMS.map(function (n, i) { return { idx: i, name: n, cond: m[i] || 'Good' }; }) };
      }),
      tenants: leases.map(function (l) {
        var docs = {}; (l.documents || []).forEach(function (d) { docs[d.kind] = { id: d.id, fileName: d.original_name, uploadedAt: d.uploaded_at }; });
        return { leaseId: l.id, roomId: l.room_id, name: l.name, funding: l.funding, endDate: l.end_date, documents: docs };
      }),
      payments: pays.map(function (p) {
        return { id: p.id, leaseId: p.lease_id, period: p.period, amountDue: p.amount_due, amountPaid: p.amount_paid, dueDate: p.due_date, status: p.status,
          displayStatus: displayStatus(p, fundingByLease[p.lease_id]), reminded: !!(p.reminders && p.reminders.length) };
      }),
      applications: apps.map(function (a) {
        return { id: a.id, roomId: a.room_id, name: a.profiles ? a.profiles.name : 'Student', phone: a.phone, funding: a.funding, moveIn: a.move_in, message: a.message, status: a.status, note: a.note, createdAt: a.created_at };
      }),
      issues: issues.map(function (i) {
        return { id: i.id, title: i.title, propertyId: i.property_id, roomId: i.room_id, priority: i.priority, status: i.status, createdAt: i.created_at, reporter: i.profiles ? i.profiles.name : '', details: i.details };
      }),
      assets: assets.map(function (a) { return { id: a.id, propertyId: a.property_id, name: a.name, category: a.category, cond: a.cond, checkedAt: a.checked_at }; }),
      stock: stock.map(function (x) { return { id: x.id, propertyId: x.property_id, name: x.name, qty: x.qty, minQty: x.min_qty }; })
    };
  }

  async function uploadPhoto(roomId, file) {
    if (!file || !file.size) throw fail('Choose a photo first.');
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw fail('Photos must be JPG, PNG or WebP.');
    if (file.size > 5 * 1024 * 1024) throw fail('That photo is over 5 MB.');
    var old = ok(await sb.from('rooms').select('photo_path').eq('id', roomId).single());
    var ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    var path = roomId + '/' + Date.now() + '.' + ext;
    var up = await sb.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw friendly(up.error);
    ok(await sb.from('rooms').update({ photo_path: path }).eq('id', roomId));
    if (old && old.photo_path) await sb.storage.from(PHOTO_BUCKET).remove([old.photo_path]);
    return { ok: true };
  }

  /* ---------- the router: same calls the page always made ---------- */
  var routes = [];
  function R(method, re, fn) { routes.push({ method: method, re: new RegExp('^' + re + '$'), fn: fn }); }
  var L = '/api/landlord/', S = '/api/student/';

  R('GET', '/api/auth/me', me);
  R('POST', '/api/auth/register', function (m, b) { return register(b); });
  R('POST', '/api/auth/login', function (m, b) { return login(b); });
  R('POST', '/api/auth/logout', async function () { await sb.auth.signOut(); return { ok: true }; });
  R('GET', L + 'snapshot', snapshot);
  R('POST', L + 'properties', async function (m, b) { var id = await uid(); return ok(await sb.from('properties').insert({ landlord_id: id, name: String(b.name).trim(), area: b.area || '' }).select('id').single()); });
  R('POST', L + 'properties/(\\d+)/rooms', async function (m, b) {
    var rent = b.rent != null ? b.rent : TYPE_RENT[b.type];
    if (rent == null) throw fail('Choose a room type.');
    return ok(await sb.from('rooms').insert({ property_id: +m[1], no: String(b.no).trim(), type: b.type, rent: rent }).select('id').single());
  });
  R('PATCH', L + 'rooms/(\\d+)', async function (m, b) { var u = {}; ['no', 'type', 'rent', 'status', 'listed'].forEach(function (k) { if (b[k] !== undefined) u[k] = b[k]; }); ok(await sb.from('rooms').update(u).eq('id', +m[1])); return { ok: true }; });
  R('DELETE', L + 'rooms/(\\d+)', async function (m) {
    var r = await sb.from('rooms').select('photo_path').eq('id', +m[1]).maybeSingle();
    ok(await sb.from('rooms').delete().eq('id', +m[1]));
    if (r.data && r.data.photo_path) await sb.storage.from(PHOTO_BUCKET).remove([r.data.photo_path]);
    return { ok: true };
  });
  R('POST', L + 'rooms/(\\d+)/photo', function (m, b) { return uploadPhoto(+m[1], b.get('photo')); });
  R('DELETE', L + 'rooms/(\\d+)/photo', async function (m) {
    var r = ok(await sb.from('rooms').select('photo_path').eq('id', +m[1]).single());
    ok(await sb.from('rooms').update({ photo_path: null }).eq('id', +m[1]));
    if (r.photo_path) await sb.storage.from(PHOTO_BUCKET).remove([r.photo_path]);
    return { ok: true };
  });
  R('PUT', L + 'rooms/(\\d+)/items/(\\d+)', async function (m, b) { ok(await sb.from('room_items').upsert({ room_id: +m[1], idx: +m[2], cond: b.cond })); return { ok: true }; });
  R('POST', L + 'rooms/(\\d+)/tenant', async function (m, b) { ok(await sb.rpc('add_tenant', { p_room: +m[1], p_name: b.name, p_funding: b.funding, p_end: b.leaseEnd || null })); return { ok: true }; });
  R('DELETE', L + 'leases/(\\d+)', async function (m) { ok(await sb.rpc('move_out', { p_lease: +m[1] })); return { ok: true }; });
  R('POST', L + 'applications/(\\d+)/approve', async function (m, b) { ok(await sb.rpc('approve_application', { app_id: +m[1], lease_end: (b && b.leaseEnd) || null })); return { ok: true }; });
  R('POST', L + 'applications/(\\d+)/decline', async function (m, b) { ok(await sb.from('applications').update({ status: 'declined', note: (b && b.note) || '' }).eq('id', +m[1]).eq('status', 'pending')); return { ok: true }; });
  R('POST', L + 'payments/(\\d+)/paid', async function (m, b) {
    var p = ok(await sb.from('payments').select('amount_due').eq('id', +m[1]).single());
    var amt = b && b.amount != null ? Math.min(+b.amount, p.amount_due) : p.amount_due;
    ok(await sb.from('payments').update({ amount_paid: amt, status: amt >= p.amount_due ? 'paid' : 'partial', paid_at: new Date().toISOString() }).eq('id', +m[1]));
    return { ok: true };
  });
  R('POST', L + 'payments/(\\d+)/remind', async function (m) {
    var p = ok(await sb.from('payments').select('id, period, amount_due, amount_paid, leases(name, room_id, rooms(no))').eq('id', +m[1]).single());
    var msg = 'Hi ' + p.leases.name + ', a friendly reminder that rent for room ' + p.leases.rooms.no + ' (' + p.period + ') is still outstanding: R' + (p.amount_due - p.amount_paid) + '.';
    ok(await sb.from('reminders').insert({ payment_id: p.id, channel: 'whatsapp', to_phone: '', message: msg, delivery: 'logged_only' }));
    return { delivery: 'logged_only' };
  });
  R('POST', L + 'issues', async function (m, b) {
    var id = await uid(), prop = b.propertyId, room = b.roomId || null;
    if (room && !prop) prop = ok(await sb.from('rooms').select('property_id').eq('id', room).single()).property_id;
    ok(await sb.from('issues').insert({ property_id: prop, room_id: room, reporter_id: id, title: b.title, details: b.details || '', priority: b.priority || 'Medium' }));
    return { ok: true };
  });
  R('PATCH', L + 'issues/(\\d+)', async function (m, b) { ok(await sb.from('issues').update({ status: b.status }).eq('id', +m[1])); return { ok: true }; });
  R('POST', L + 'assets', async function (m, b) { ok(await sb.from('assets').insert({ property_id: b.propertyId, name: b.name, category: b.category, cond: b.cond || 'Good' })); return { ok: true }; });
  R('PATCH', L + 'assets/(\\d+)', async function (m, b) { ok(await sb.from('assets').update({ cond: b.cond, checked_at: today() }).eq('id', +m[1])); return { ok: true }; });
  R('DELETE', L + 'assets/(\\d+)', async function (m) { ok(await sb.from('assets').delete().eq('id', +m[1])); return { ok: true }; });
  R('POST', L + 'stock', async function (m, b) { var id = await uid(); ok(await sb.from('stock').insert({ landlord_id: id, property_id: b.propertyId || null, name: b.name, qty: b.qty, min_qty: b.minQty })); return { ok: true }; });
  R('PATCH', L + 'stock/(\\d+)', async function (m, b) { var u = {}; if (b.qty !== undefined) u.qty = b.qty; if (b.minQty !== undefined) u.min_qty = b.minQty; ok(await sb.from('stock').update(u).eq('id', +m[1])); return { ok: true }; });
  R('DELETE', L + 'stock/(\\d+)', async function (m) { ok(await sb.from('stock').delete().eq('id', +m[1])); return { ok: true }; });

  /* ---------- student ---------- */
  R('GET', '/api/listings', async function () {
    var rooms = ok(await sb.from('rooms').select('id,no,type,rent,photo_path,property_id,properties(id,name,area)').eq('listed', true).eq('status', 'vacant').order('rent'));
    return { listings: rooms.map(function (r) { return { id: r.id, no: r.no, type: r.type, rent: r.rent, photoUrl: photoUrl(r.photo_path), property: r.properties || { id: r.property_id, name: '', area: '' }, includes: INCLUDES }; }) };
  });
  R('GET', S + 'applications', async function () {
    var id = await uid();
    var apps = ok(await sb.from('applications').select('id,room_id,status,note,created_at,rooms(no,rent,properties(name))').eq('student_id', id).order('created_at', { ascending: false }));
    return { applications: apps.map(function (a) { return { id: a.id, roomId: a.room_id, roomNo: a.rooms ? a.rooms.no : '', propertyName: a.rooms && a.rooms.properties ? a.rooms.properties.name : '', roomRent: a.rooms ? a.rooms.rent : 0, status: a.status, note: a.note, createdAt: a.created_at }; }) };
  });
  R('POST', S + 'applications', async function (m, b) {
    var id = await uid();
    ok(await sb.from('applications').insert({ room_id: b.roomId, student_id: id, funding: b.funding, phone: b.phone || '', move_in: b.moveIn || null, message: b.message || '' }));
    if (b.phone) await sb.from('profiles').update({ phone: b.phone }).eq('id', id);
    return { ok: true };
  });
  R('DELETE', S + 'applications/(\\d+)', async function (m) { ok(await sb.from('applications').delete().eq('id', +m[1]).eq('status', 'pending')); return { ok: true }; });
  R('GET', S + 'home', async function () {
    var id = await uid();
    var me_ = await profile(id);
    var leases = ok(await sb.from('leases').select('id,funding,end_date,name,rooms(id,no,type,rent,photo_path,properties(name,area),room_items(idx,cond))').eq('student_id', id).eq('status', 'active').limit(1));
    var issues = ok(await sb.from('issues').select('id,title,status,created_at').eq('reporter_id', id).order('created_at', { ascending: false }));
    issues = issues.map(function (i) { return { id: i.id, title: i.title, status: i.status, createdAt: i.created_at }; });
    if (!leases.length) return { lease: null, documents: [], payment: null, issues: issues };
    var l = leases[0], r = l.rooms, m = {};
    (r.room_items || []).forEach(function (x) { m[x.idx] = x.cond; });
    var docs = ok(await sb.from('documents').select('id,kind,original_name,uploaded_at').eq('lease_id', l.id));
    ok(await sb.rpc('ensure_rent_period', { p_period: period() }));
    var pay = await sb.from('payments').select('*').eq('lease_id', l.id).eq('period', period()).maybeSingle();
    if (pay.error) throw friendly(pay.error);
    var last = String(me_.name).trim().split(/\s+/).pop();
    return {
      lease: { id: l.id, funding: l.funding, endDate: l.end_date, property: r.properties, room: { id: r.id, no: r.no, type: r.type, rent: r.rent, photoUrl: photoUrl(r.photo_path), items: ITEMS.map(function (n, i) { return { idx: i, name: n, cond: m[i] || 'Good' }; }) } },
      documents: KINDS.map(function (k) { var d = docs.filter(function (x) { return x.kind === k; })[0]; return d ? { kind: k, uploaded: true, id: d.id, fileName: d.original_name, uploadedAt: d.uploaded_at } : { kind: k, uploaded: false }; }),
      payment: pay.data ? { id: pay.data.id, amountDue: pay.data.amount_due, amountPaid: pay.data.amount_paid, dueDate: pay.data.due_date, status: pay.data.status, displayStatus: displayStatus(pay.data, l.funding), reference: (r.no + '-' + last).toUpperCase() } : null,
      issues: issues
    };
  });
  R('PUT', S + 'documents/(lease|id|deposit)', async function (m, b) {
    var file = b.get('file'), kind = m[1];
    if (!file || !file.size) throw fail('Choose a file first.');
    if (!/^(application\/pdf|image\/jpeg|image\/png)$/.test(file.type)) throw fail('Documents must be PDF, JPG or PNG.');
    if (file.size > 10 * 1024 * 1024) throw fail('That file is over 10 MB.');
    var id = await uid();
    var lease = ok(await sb.from('leases').select('id').eq('student_id', id).eq('status', 'active').limit(1).single());
    var ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
    var path = lease.id + '/' + kind + '-' + Date.now() + '.' + ext;
    var up = await sb.storage.from(DOC_BUCKET).upload(path, file, { contentType: file.type });
    if (up.error) throw friendly(up.error);
    var prev = await sb.from('documents').select('storage_path').eq('lease_id', lease.id).eq('kind', kind).maybeSingle();
    ok(await sb.from('documents').upsert({ lease_id: lease.id, kind: kind, original_name: String(file.name || kind).slice(0, 120), storage_path: path, mime: file.type, size: file.size, uploaded_at: new Date().toISOString() }, { onConflict: 'lease_id,kind' }));
    if (prev.data && prev.data.storage_path) await sb.storage.from(DOC_BUCKET).remove([prev.data.storage_path]);
    return { ok: true };
  });
  R('POST', S + 'rent/report-paid', async function () { ok(await sb.rpc('report_rent_paid')); return { ok: true }; });
  R('POST', S + 'issues', async function (m, b) {
    var id = await uid();
    var l = ok(await sb.from('leases').select('room_id, rooms(property_id)').eq('student_id', id).eq('status', 'active').limit(1).single());
    ok(await sb.from('issues').insert({ property_id: l.rooms.property_id, room_id: l.room_id, reporter_id: id, title: b.title, details: b.details || '', priority: b.priority || 'Medium' }));
    return { ok: true };
  });
  R('GET', '/api/documents/(\\d+)/url', async function (m) {
    var d = ok(await sb.from('documents').select('storage_path').eq('id', +m[1]).single());
    var s = await sb.storage.from(DOC_BUCKET).createSignedUrl(d.storage_path, 120);
    if (s.error) throw friendly(s.error);
    return { url: s.data.signedUrl };
  });

  window.StayAPI = async function (method, url, body) {
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i];
      if (r.method !== method) continue;
      var m = r.re.exec(url);
      if (m) return r.fn(m, body);
    }
    throw fail('Not supported: ' + method + ' ' + url, 404);
  };
  /* private documents open through a short-lived signed link */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="/api/documents/"]');
    if (!a) return;
    e.preventDefault();
    var w = window.open('', '_blank');
    window.StayAPI('GET', a.getAttribute('href') + '/url').then(function (r) { if (w) w.location = r.url; }).catch(function (err) { if (w) w.close(); alert(err.message); });
  }, true);
})();
