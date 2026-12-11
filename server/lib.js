const cfg = require('./config');
const { ROOM_ITEMS } = require('./constants');

const pad = (n) => String(n).padStart(2, '0');
const camel = (o) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_([a-z])/g, (m, c) => c.toUpperCase()), v]));

function currentPeriod(d = new Date()) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
function today(d = new Date()) { return currentPeriod(d) + '-' + pad(d.getDate()); }

// Default lease end: 31 December (next year if it is already December).
function leaseEndDefault() {
  const d = new Date();
  return (d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear()) + '-12-31';
}

// Create this month's rent line for every active lease that does not have one yet.
function ensurePeriod(db, period) {
  db.prepare(`
    INSERT OR IGNORE INTO payments (lease_id, period, amount_due, due_date)
    SELECT l.id, ?, r.rent, CASE WHEN l.start_date > ? || '-01' THEN l.start_date ELSE ? || '-01' END
    FROM leases l JOIN rooms r ON r.id = l.room_id
    WHERE l.status = 'active'
      AND substr(l.start_date, 1, 7) <= ?
      AND (l.end_date IS NULL OR substr(l.end_date, 1, 7) >= ?)
  `).run(period, period, period, period, period);
}

// What the person should see: unpaid rent more than the grace period after its due date
// (the 1st, or the lease start date in the first month) is "overdue",
// and unpaid NSFAS-funded rent is "nsfas_pending".
function displayStatus(p, funding) {
  if (p.status !== 'due') return p.status;
  if (funding === 'NSFAS') return 'nsfas_pending';
  const due = new Date(p.due_date + 'T00:00:00');
  due.setDate(due.getDate() + cfg.graceDays);
  return new Date() > due ? 'overdue' : 'due';
}

function roomOut(r) {
  return {
    id: r.id, propertyId: r.property_id, no: r.no, type: r.type, rent: r.rent,
    status: r.status, listed: !!r.listed, photoUrl: r.photo ? '/uploads/photos/' + r.photo : null
  };
}

function itemsFor(db, roomId) {
  const rows = db.prepare('SELECT idx, cond FROM room_items WHERE room_id = ?').all(roomId);
  const m = {};
  rows.forEach((x) => { m[x.idx] = x.cond; });
  return ROOM_ITEMS.map((name, idx) => ({ idx, name, cond: m[idx] || 'Good' }));
}

function paymentOut(p, funding, reminded) {
  return {
    id: p.id, leaseId: p.lease_id, period: p.period, amountDue: p.amount_due, amountPaid: p.amount_paid,
    dueDate: p.due_date, status: p.status, displayStatus: displayStatus(p, funding), reportedAt: p.reported_at, paidAt: p.paid_at,
    reminded: !!reminded
  };
}

module.exports = { camel, currentPeriod, today, leaseEndDefault, ensurePeriod, displayStatus, roomOut, itemsFor, paymentOut };
