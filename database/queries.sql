-- Handy queries for looking at what the website has captured.
-- Run them in VS Code with the "SQLite Viewer" or "SQLite" extension, or with:
--   sqlite3 data/staydesk.db < database/queries.sql

-- Everyone who has an account
SELECT id, role, name, email, phone, created_at FROM users ORDER BY id;

-- Properties and how full they are
SELECT p.name AS property, p.area,
       COUNT(r.id) AS rooms,
       SUM(r.status = 'occupied')    AS occupied,
       SUM(r.status = 'vacant')      AS vacant,
       SUM(r.status = 'maintenance') AS under_repair
FROM properties p LEFT JOIN rooms r ON r.property_id = p.id
GROUP BY p.id ORDER BY p.name;

-- Every room with its tenant, rent and whether it is on the vacancy board
SELECT p.name AS property, r.no AS room, r.type, r.rent, r.status,
       CASE r.listed WHEN 1 THEN 'listed' ELSE '' END AS vacancy_board,
       l.name AS tenant, l.funding, l.start_date, l.end_date,
       CASE WHEN r.photo IS NULL THEN 'no photo' ELSE r.photo END AS photo_file
FROM rooms r
JOIN properties p ON p.id = r.property_id
LEFT JOIN leases l ON l.room_id = r.id AND l.status = 'active'
ORDER BY p.name, r.no;

-- Room item conditions that are not "Good"
SELECT p.name AS property, r.no AS room, ri.idx AS item_number, ri.cond
FROM room_items ri JOIN rooms r ON r.id = ri.room_id JOIN properties p ON p.id = r.property_id
WHERE ri.cond <> 'Good' ORDER BY p.name, r.no;

-- Rent this month, with who still owes
SELECT pay.period, l.name AS tenant, r.no AS room, l.funding,
       pay.amount_due, pay.amount_paid, pay.amount_due - pay.amount_paid AS balance,
       pay.status, pay.due_date
FROM payments pay JOIN leases l ON l.id = pay.lease_id JOIN rooms r ON r.id = l.room_id
WHERE pay.period = strftime('%Y-%m', 'now', 'localtime')
ORDER BY balance DESC;

-- Total rent expected, collected and outstanding per month
SELECT period, SUM(amount_due) AS expected, SUM(amount_paid) AS collected,
       SUM(amount_due - amount_paid) AS outstanding
FROM payments GROUP BY period ORDER BY period DESC;

-- Applications waiting for a decision
SELECT a.id, u.name AS student, u.email, u.phone, p.name AS property, r.no AS room,
       a.funding, a.move_in, a.message, a.created_at
FROM applications a JOIN users u ON u.id = a.student_id
JOIN rooms r ON r.id = a.room_id JOIN properties p ON p.id = r.property_id
WHERE a.status = 'pending' ORDER BY a.created_at;

-- Open repair requests, most urgent first
SELECT p.name AS property, r.no AS room, i.title, i.priority, i.status, u.name AS reported_by, i.created_at
FROM issues i JOIN properties p ON p.id = i.property_id
LEFT JOIN rooms r ON r.id = i.room_id LEFT JOIN users u ON u.id = i.reporter_id
WHERE i.status <> 'done'
ORDER BY CASE i.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, i.created_at;

-- Tenant documents on file (the files are in storage/documents)
SELECT l.name AS tenant, r.no AS room, d.kind, d.original_name, d.mime, d.size, d.uploaded_at
FROM documents d JOIN leases l ON l.id = d.lease_id JOIN rooms r ON r.id = l.room_id
ORDER BY l.name, d.kind;

-- Tenants who are missing one of the three documents
SELECT l.name AS tenant, r.no AS room,
       3 - COUNT(d.id) AS documents_missing
FROM leases l JOIN rooms r ON r.id = l.room_id LEFT JOIN documents d ON d.lease_id = l.id
WHERE l.status = 'active' GROUP BY l.id HAVING documents_missing > 0;

-- Assets that need attention and consumables running low
SELECT p.name AS property, a.name, a.category, a.cond, a.checked_at
FROM assets a JOIN properties p ON p.id = a.property_id WHERE a.cond <> 'Good';

SELECT name, qty, min_qty FROM stock WHERE qty < min_qty;

-- Reminders that were queued
SELECT m.created_at, l.name AS tenant, m.channel, m.to_phone, m.delivery, m.message
FROM reminders m JOIN payments pay ON pay.id = m.payment_id JOIN leases l ON l.id = pay.lease_id
ORDER BY m.created_at DESC;
