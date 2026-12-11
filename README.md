# StayDesk

Student housing manager. A landlord dashboard, a student app and a backend API.

- `public/` the website (HTML, CSS, JS). It signs people in and saves everything through the API into the SQL database.
- `database/` the SQL: `schema.sql` (all tables), `queries.sql` (ready-made reports).
- `server/` the backend: Node.js, Express and SQLite.
- `test/` automated API tests.

## Run it

Needs Node.js 18.11 or newer.

```bash
npm install
cp .env.example .env     # then set JWT_SECRET (see the comment in the file)
npm run seed             # optional: demo accounts and data (sign in on the website with them)
npm start                # http://localhost:3000
```

`npm run dev` restarts the server when you change a file. `npm test` runs the tests. In VS Code you can also press F5 (there is a launch config).

Demo accounts after `npm run seed` (password `password123` for all):

| Email | What it is |
| --- | --- |
| landlord@example.com | Landlord with 2 properties, 8 rooms, 4 tenants |
| student@example.com | Student with a room (Thandiwe, B1) |
| karabo@example.com | Student with a pending application |

## Supabase (Postgres) schema

`supabase/schema.sql` is the same database written for Supabase: Postgres tables, sign-up trigger (profiles linked to Supabase Auth), Row Level Security policies, the multi-step actions as database functions (approve application, move out, report rent paid) and the two storage buckets (`room-photos`, `tenant-documents`).

1. Create a project at supabase.com.
2. Dashboard > SQL Editor > New query > paste `supabase/schema.sql` > Run.
3. Table Editor now shows all 12 tables.

4. In Authentication > Providers > Email, switch off "Confirm email" while testing (otherwise each new account must click an email link first).
5. Settings > API: copy the Project URL and the `anon public` key into `public/config.js`:
   ```js
   window.STAYDESK_CONFIG = { supabaseUrl: 'https://xxxx.supabase.co', supabaseAnonKey: 'eyJ...' };
   ```
   Use only the `anon` key. Never put the `service_role` key in the website.
6. Run the website: `npm install` then `npm start` and open http://localhost:3000 (any static host works too: Netlify, Vercel, GitHub Pages; upload the `public/` folder).

With `config.js` filled in, the website signs in with Supabase Auth and saves everything in your Supabase tables, and photos and documents go to Supabase Storage. Landlord data is protected by the Row Level Security rules in the schema. The Node server is then only a file server.

If `config.js` is left empty the website falls back to the local Node + SQLite server described below, so you can still demo it without Supabase.

Files: `public/supabase-api.js` is the code that talks to Supabase; `public/vendor/supabase.js` is the Supabase client library (v2.45.4), included so nothing loads from a CDN.

## The local SQL database (SQLite)

Every detail captured on the website is stored in one SQLite database file, `data/staydesk.db`, created automatically on first start from `database/schema.sql`.

| Table | What it stores |
| --- | --- |
| `users` | landlord and student accounts (name, email, phone, password hash) |
| `properties` | a landlord's buildings |
| `rooms` | room number, type, rent, status, on the vacancy board or not, photo file name |
| `room_items` | condition of each item in a room (bed, desk, wardrobe, window, keys) |
| `leases` | a tenant in a room: who pays, start and end dates, active or ended |
| `payments` | one rent line per lease per month: due, paid, status |
| `reminders` | every rent reminder recorded |
| `applications` | student applications and the landlord's decision |
| `issues` | repair and fault reports |
| `assets` | shared items per property and their condition |
| `stock` | consumables and spares with a minimum level |
| `documents` | the three tenant documents: file name, type, size (the files are in `storage/documents`) |

To look at the data in VS Code, install the **SQLite Viewer** extension (VS Code will suggest it) and open `data/staydesk.db`. Run the queries in `database/queries.sql` for reports such as who owes rent, missing documents and low stock.

- `npm run db:dump` writes `database/dump.sql`: the schema plus every row as plain SQL (password hashes hidden). Add `-- --full` for a private backup that keeps them.
- `npm run db:reset` deletes the database so you start empty.

## How it works

- **Accounts:** register as `landlord` or `student`, sign in with email and password. Passwords are hashed with bcrypt. A signed token is kept in an HttpOnly cookie (7 days).
- **Ownership:** every landlord route only touches that landlord's own properties. Anything else answers 404. Students only see their own applications, lease, documents, rent and fault reports.
- **Rent:** a rent line is created for each active lease each month when it is first needed. Unpaid rent shows as `due`, then `overdue` after `RENT_GRACE_DAYS` (default 7) past the due date. Unpaid NSFAS-funded rent shows as `nsfas_pending`. A student can report a payment (`reported`); the landlord confirms it (`paid`, or `partial` if they enter a smaller amount).
- **Files:** room photos (jpg, png, webp, 5 MB) are public. Tenant documents (pdf, jpg, png, 10 MB) are private and only download through `/api/documents/:id` for that student or their landlord. File types are checked by their first bytes, and files are stored under random names.

## API

All bodies are JSON unless marked file. Errors look like `{ "error": "message" }`.

**Public**
- `GET /api/health`
- `GET /api/listings?type=&maxRent=&propertyId=` the vacancy board

**Auth** (`/api/auth`)
- `POST /register` `{ role, name, email, password, phone? }`
- `POST /login` `{ email, password }`, `POST /logout`
- `GET /me`, `PATCH /me` `{ name?, phone? }`

**Landlord** (`/api/landlord`, landlord account)
- `GET /snapshot` everything the dashboard shows: properties, rooms (with item conditions), tenants, this month's payments, applications, issues, assets, stock
- `POST /properties`, `DELETE /properties/:id`
- `POST /properties/:id/rooms`, `PATCH /rooms/:id` (`no, type, rent, status, listed`), `DELETE /rooms/:id`
- `POST /rooms/:id/photo` (file field `photo`), `DELETE /rooms/:id/photo`
- `PUT /rooms/:id/items/:idx` `{ cond }`
- `POST /rooms/:id/tenant` add a tenant directly, `DELETE /leases/:id` move out
- `POST /applications/:id/approve` `{ leaseEnd? }`, `POST /applications/:id/decline` `{ note? }`
- `POST /payments/:id/paid` `{ amount? }`, `POST /payments/:id/remind`
- `POST /issues`, `PATCH /issues/:id` `{ status }`
- `POST /assets`, `PATCH /assets/:id`, `DELETE /assets/:id`
- `POST /stock`, `PATCH /stock/:id`, `DELETE /stock/:id`

**Student** (`/api/student`, student account)
- `POST /applications`, `GET /applications`, `DELETE /applications/:id` (withdraw)
- `GET /home` lease, room, documents, this month's rent, own fault reports
- `PUT /documents/:kind` (`lease`, `id` or `deposit`; file field `file`)
- `POST /rent/report-paid`
- `POST /issues`

**Both:** `GET /api/documents/:id` download a document you are allowed to see.

## Settings (`.env`)

| Name | Meaning |
| --- | --- |
| `PORT` | default 3000 |
| `JWT_SECRET` | required in production; without it a temporary one is used and everyone is signed out on restart |
| `DB_PATH` | SQLite file, default `data/staydesk.db` |
| `STORAGE_DIR` | where photos and documents go, default `storage/` |
| `RENT_GRACE_DAYS` | days after the due date before rent shows as overdue |

## What is not done yet

- **Reminders are only logged.** `server/notify.js` records the message and returns `logged_only`. Plug in WhatsApp or SMS there.
- **One server, one database file.** SQLite and local file storage suit one machine. For several servers, move to Postgres and object storage (S3 or similar).
- **No password reset or email verification.**
- **Before going live:** serve over HTTPS, set `NODE_ENV=production` and a real `JWT_SECRET`, back up `data/` and `storage/`.
