# LeadsDesk — PHP + MySQL (XAMPP)

Marketing request management system. **HTML/CSS/JavaScript** frontend, **PHP 8.1+** JSON API (PDO, sessions),
**MySQL/MariaDB** database. It runs entirely on XAMPP — no Node.js, no Supabase, no external services.

```
Browser (HTML/CSS/JS)  --fetch JSON-->  PHP API (public/api/index.php)  --PDO-->  MySQL  (leadsdesk_db)
```

## Install on XAMPP (Windows)

1. Install XAMPP (PHP 8.1 or newer). Open the XAMPP Control Panel and **Start Apache** and **Start MySQL**.
2. Copy this folder to **`C:\xampp\htdocs\leadsdesk`** (so `C:\xampp\htdocs\leadsdesk\public\index.html` exists).
3. Open **http://localhost/phpmyadmin** → **Import** → choose `database\leadsdesk_db.sql` → **Import**.
   This creates the database `leadsdesk_db`, all tables, the 194-material catalog, default settings and demo accounts.
   (Re-importing wipes and recreates everything.)
4. Database connection: the defaults (`127.0.0.1`, user `root`, empty password, DB `leadsdesk_db`) match a fresh XAMPP, so
   nothing to change. Otherwise edit `backend\config\database.php` or create a `.env` (see `.env.example`).
5. Open **http://localhost/leadsdesk/public/**

### Demo accounts (password for all four: `LeadsDesk@2026`)

Sign in with the **email address** (there are no usernames).

| Email | Role | Department |
|---|---|---|
| `admin@leads.com` | Administrator | Admin |
| `supervisor@leads.com` | Supervisor | Marketing |
| `employee@leads.com` | Employee | Marketing |
| `requestor@leads.com` | Requestor | Sales |

**Change these passwords** in *My Account* before real use. There is no public sign-up: **only an administrator creates
accounts** (*User Management > Add user*).

### Upgrading an existing database

Do **not** re-import `leadsdesk_db.sql` (it wipes data). Instead import
`database/migrations/2026-12-03_claiming_email_login_supervisor.sql` in phpMyAdmin. It switches users to email sign-in
(`admin` becomes `admin@leads.com`, etc.), adds the Supervisor role and the claim columns on `tickets`, and keeps your data.

### Requirements / troubleshooting

* Apache modules `mod_rewrite` and `mod_headers` (enabled by default in XAMPP) and `AllowOverride All` for htdocs (XAMPP default).
* "Cannot connect to the database" → MySQL is not started, or `leadsdesk_db.sql` was not imported.
* A blank page or 404 on `/api/...` → `mod_rewrite`/`.htaccess` is disabled; check `AllowOverride`.
* PHP errors are written to `C:\xampp\apache\logs\error.log`.
* Linux/macOS: same steps with your web root (e.g. `/opt/lampp/htdocs/leadsdesk`). Quick dev server without Apache:
  `php -S localhost:8080 -t public` is **not** enough on its own because `/api/*` needs the rewrite; use XAMPP.

## Project layout

```
public/                 the only folder meant for browsers
  index.html            page shell + <template> per page, light/dark themes
  css/  js/core  js/features   design system and one JS file per page
  api/index.php         API front controller + route table
backend/
  bootstrap.php         autoloader, .env, time zone
  config/database.php   connection settings
  src/                  Db (PDO), Auth, Permissions (RBAC), Sla, Tickets, Settings, Materials, Validate, Audit
  src/Controllers/      Auth, Bootstrap, Ticket, Settings, Catalog, User, Feedback, System
database/leadsdesk_db.sql   full schema + seed data (import with phpMyAdmin)
tests/api_test.py       end-to-end API test (optional)
uploads/                reserved; blocked from the web
.htaccess               blocks backend/, database/, .env, *.sql from browsers
```

## Database (`leadsdesk_db`, InnoDB, utf8mb4)

`users`, `settings` (policies, working days, holidays, departments, categories, hold reasons, test clock),
`materials` (catalog + dynamic form fields + processing days), `tickets`, `ticket_counter` (atomic `MKT-0001` numbers),
`feedback`, `audit_logs`. Foreign keys: `tickets.owner_id → users`, `feedback.user_id → users`. Times are stored in UTC.

As in the original design, a ticket's activity timeline, holds, answers and a snapshot of its material/policy are JSON
columns on the ticket row, so each workflow action is **one atomic row update** (done inside a transaction with a row lock,
so two staff cannot overwrite each other). Holidays, departments and categories live in `settings` as JSON lists.

## Roles (enforced in PHP on every endpoint — `backend/src/Permissions.php`)

* **Requestor** – submit requests, see and attach files to own requests, answer revision requests, UAT feedback.
* **Employee** – (Marketing department) see all requests, **see the Pending Requests tab and claim requests**, validate / update / hold / revise / send for approval / close the ones they claimed, triage, analytics. Employees can also submit their own requests.
* **Supervisor** – every feature and function **except creating accounts** (and except granting the Supervisor / Administrator roles). Can process any claimed request.
* **Administrator** – everything, including creating accounts and granting Supervisor / Administrator.

**Roles and deleting accounts.** When an administrator creates an account they pick the role from a dropdown
(*Requestor, Employee, Supervisor, Administrator*). Only administrators can create accounts, change a role, or delete an account
(`users.create`, `users.roles`, `users.delete`). You cannot delete yourself or the last active administrator; a deleted
account's requests and feedback are kept.

**SLA clock.** The SLA starts when a request is submitted, even if no employee has claimed it yet (validating it no longer
restarts the clock). Requests whose catalog SLA is "TBD" start counting from submission once the claimer enters the estimate.
Existing waiting requests can be back-filled with `database/migrations/2026-12-03_sla_starts_at_submission.sql`.

**On hold with a duration.** When the employee who claimed a request marks it *On Hold*, they must enter how many working days it
stays on hold (1–30). The SLA clock is paused for that time. When the duration ends the SLA days continue automatically, the request
returns to the status it had before the hold (a *System* entry is added to its history), and the claimer can mark it *On Hold* again.
They can still resume early by hand. No database migration is needed (the duration is stored in the ticket's `holds` JSON).

**Rush & Revisions page.** Every account (Requestor, Employee, Supervisor, Administrator) has a *Rush & Revisions* page (permission
`usage.view`, API `GET /usage`) showing how many rush requests and revisions their **own department** has used and which requests used
them, by month or all time. Staff who can see all requests can switch department. It is also linked from the requestor dashboard.

**Approving and closing.** Employees process a request and send it *For Approval*; they cannot approve or close it. Only a **Supervisor in
the Marketing department** or an **Administrator** can approve and close a request (permission `ticket.approve`, enforced on the server).
A Supervisor in any other department cannot.

**Supervisor accounts.** A Supervisor can no longer create, edit, approve or delete accounts. They get a read-only
*User Management* list (`users.view`) that shows only the accounts in their own department.

**All requests filter.** The *All requests* page has an **Overdue only** checkbox that combines with the status chips,
department and search filters.

**Pending Requests and claiming.** Every new request starts unclaimed and shows in *Pending Requests* for all users who hold
`ticket.claim`. Claiming is atomic (first click wins) and records a *Claimed* entry in the activity history. If the catalog SLA
is `TBD – Pending Marketing Confirmation` (material with no days), the claimer must enter the estimated SLA days; they become
the ticket's SLA target. An unclaimed request cannot be validated; a claimed request can be worked on only by its claimer, a
supervisor or an administrator.

Workflow rules (allowed status transitions, mandatory comments, hold reasons, revision limit, monthly rush quota per
department, named approver before closing, triage for "triage only" materials, SLA working days / holidays / hold pausing)
are enforced server-side in `TicketController` / `Tickets` / `Sla`.

## Security

Prepared statements everywhere · `password_hash` / `password_verify` · PHP sessions (HttpOnly, SameSite=Lax, 8 h idle timeout,
session id regenerated on login) · CSRF token + `X-Requested-With` on every write · role checks on the server; denied
attempts are audit-logged · login throttling (5 failures per email / 30 per network per 15 min) ·
output escaped in the browser · Content-Security-Policy and other headers · `backend/`, `database/`, `.env`, `*.sql` blocked
by Apache · DB credentials never reach the browser.

## API (all JSON under `/api`; writes need the CSRF header; errors are `{ "error": "message" }`)

`POST /auth/login|logout|password` (login takes `email` + `password`) · `GET /bootstrap` · `POST /tickets` ·
`PUT /tickets/{id}/answers|owner` · `POST /tickets/{id}/claim|transition|triage|attachments|respond` ·
`PUT /settings/policies|calendar|lists` · `POST /materials` · `PUT|DELETE /materials/{id}` · `POST /users` · `PUT /users/{id}` ·
`POST /users/{id}/approve|reject` · `POST /feedback` · `PUT /system/clock` · `POST /system/reset` · `GET /export`.

## Known limits

* Attachments record **file names only** (as in the original prototype); files are not uploaded or stored.
* Analytics, search, filtering, sorting and pagination (15 per page) run in the browser over the records the API returns for the signed-in user.
* "Reset demo" (admin) erases tickets and feedback and restores default policies; it keeps users, catalog and lists.
