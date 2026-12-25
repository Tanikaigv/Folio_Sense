# FolioSense backend

Read versions from top to bottom. Version 1 describes the current foundation; future versions should record only changes since the preceding version, without repeating earlier flows.

## Version 1 — Authentication and account management

### Routes endpoints

Base URL for local development: `http://localhost:8000`. Protected routes require `Authorization: Bearer <token>`. Admin routes additionally require an active account with the `admin` role.

**Authentication**

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/signup` | Public | Create a normal account or submit an admin/owner signup request. |
| POST | `/api/auth/login` | Public | Authenticate an active account and receive a JWT. |
| POST | `/api/auth/logout` | Authenticated | Return a logout response; the client must discard its token. |

**Personal user and profile**

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/auth/me` | Authenticated | Get the current account's details. |
| PATCH | `/api/auth/me` | Authenticated | Update the current account's name, mobile number, or address. |

**Admin: signup requests and users**

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/signin-requests` | Admin | List pending signup requests. |
| PATCH | `/api/signin-requests/decision` | Admin | Approve or reject a pending request. |
| GET | `/admin/users` | Admin | List users. |
| GET | `/admin/users/:id` | Admin | Get a user by ID. |
| PATCH | `/admin/users/:id` | Admin | Update a user's profile, role, or status. |
| DELETE | `/admin/users/:id` | Admin | Delete a user. |

The sections below describe the request bodies and flows for these endpoints.

### Start and configuration

1. Install with `npm install`; copy `.env.example` to `.env` and set `MONGO_URI`, `JWT_SECRET`, and optionally `PORT` (default `8000`).
2. Run `npm start`, or `npm run dev` for nodemon. `index.js` loads dotenv, limits JSON bodies to 16 KB, mounts routes, connects to MongoDB through `databaseConnection.js`, then starts listening. Missing configuration or a failed connection prevents startup.
3. `npm test` runs Node API tests with database methods simulated. Approval requires a MongoDB deployment supporting transactions, such as an Atlas replica set. Ensure the unique email and partial pending-request indexes exist.

### Data and first admin

- `models/user-model.js`: `name`, normalized unique `email`, bcrypt-hashed `password`, string `mobile_no`, `address`, `role`, `status`, `createdAt`, `updatedAt`. Roles: `user`, `owner`, `admin`; statuses: `pending`, `active`, `inactive`, `rejected`. Defaults: `user`, `active`. Password is excluded from normal queries and JSON responses.
- `models/signin-request-model.js`: `signin_requests` collection with `user_name`, `email`, `requested_role` (`admin` or `owner`), status (`Pending`, `Accepted`, `Rejected`), hidden password hash, `mobile_no`, `address`, and timestamps. A partial unique index restricts one pending request per email. The hash is omitted from JSON.
- `scripts/seed-admin.js`: `npm run seed:admin` reads `MONGO_URI`, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_MOBILE_NO`, `ADMIN_ADDRESS`, and `ADMIN_PASSWORD`; hashes the password and creates an active admin. It stops if an admin or the email already exists. In PowerShell set the first four `$env:ADMIN_*` values, then use:

  ```powershell
  $secureAdminPassword = Read-Host "Admin password" -AsSecureString
  $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $secureAdminPassword).Password
  npm run seed:admin
  Remove-Item Env:ADMIN_PASSWORD
  ```

### Signup and login

`routes/auth.js` forwards to `controllers/auth-controller.js`:

1. `POST /api/auth/signup` takes `{ "name", "email", "password", "mobile_no", "address", "preferred_role"? }`. The fields are strings; `preferred_role` is omitted for normal users or is exactly `admin` or `owner`. Password: at least 8 characters and at most 72 UTF-8 bytes. The controller validates input, normalizes email, checks for an existing user or pending request, and hashes the password with bcrypt.
2. Without `preferred_role`, it creates an active `user` and returns HTTP 201 with `{ success, message, token, user }`. With it, it creates a Pending request and returns HTTP 201 with `{ success, message, request }`, without a user or token.
3. `POST /api/auth/login` takes `{ "email", "password" }`. It selects the hidden hash, compares it and requires an active account. Success returns `{ success, message, token, user }`; invalid credentials or unavailable account return 401.
4. Both successful normal signup and login sign an HS256 JWT with `JWT_SECRET`, user `_id` as `sub`, and a three-hour expiry. Passwords are never returned in user JSON.

### Authentication, profile and logout

1. `middleware/auth.js` reads `Authorization: Bearer <token>`, verifies signature, expiry and subject, loads the current user from MongoDB, and requires `status: active`. It attaches that database document as `req.user`; missing, invalid or expired tokens and unavailable accounts receive 401.
2. `GET /api/auth/me` returns `{ success, user }`. `PATCH /api/auth/me` accepts any nonempty subset of `{ "name", "mobile_no", "address" }`, validates and trims fields using `utils/profile-validation.js`, and returns the updated user. Email, password, role and status are not accepted here.
3. `POST /api/auth/logout` is authenticated and returns a success message. JWTs are stateless: the client must discard its token; the server does not revoke it, so a retained copy can work until expiry unless the user is removed or inactive.

### Admin signup decisions

1. `routes/signin-requests.js` runs authentication followed by `middleware/admin.js`, which checks the current database user's role and returns 403 for non-admins. `controllers/signin-request-controller.js` handles the actions.
2. `GET /api/signin-requests` returns `{ success, requests }` for Pending requests, oldest first.
3. `PATCH /api/signin-requests/decision` takes `{ "user_id": "<request _id>", "decision": "approved" | "rejected" }`. The `user_id` is a request ID, since no account exists before approval. Only Pending requests can be decided.
4. Approval uses a MongoDB transaction: mark Accepted, check email availability, create an active user with the requested role and stored hash, and remove the hash from the request. It returns `{ success, message, user }`; the applicant can then log in. Rejection marks the request Rejected and removes its hash; it returns `{ success, message, request }` without creating an account.

### Admin user management

`routes/admin-users.js` mounts under `/admin` and applies the same authentication and admin checks. `controllers/admin-user-controller.js` handles:

- `GET /admin/users` → `{ success, users }`.
- `GET /admin/users/:id` → `{ success, user }`.
- `PATCH /admin/users/:id` → any nonempty subset of `{ "name", "mobile_no", "address", "role", "status" }`; validates against the model values and returns `{ success, user }`. Email and password are excluded.
- `DELETE /admin/users/:id` → permanently deletes the account and returns a success message. Subsequent token checks for that account fail.

Invalid IDs or fields return 400, absent records 404, and duplicate email conflicts 409. `middleware/error-handler.js` also handles malformed JSON (400), oversized bodies (413), and unexpected errors (500). Existing user records from earlier schemas are not automatically migrated.

## Version 2 — Organizations and membership

### Models and signup

- `models/organization-model.js` stores `org_name`, `org_details`, `address`, `contact_no`, `owner_id` (User ObjectId) and timestamps. `models/user-model.js` adds `org_id`, an array of Organization ObjectId references; existing accounts without organizations remain valid.
- `models/org-request-model.js` stores `org_id`, server-derived `owner_id`, optional existing `user_id`, applicant name, email, hidden password hash for new applicants, mobile number, address, and `Pending`, `Accepted` or `Rejected` status. A partial unique index prevents duplicate pending requests for the same email and organization.
- `POST /api/auth/signup`: an owner request now requires `organization: { org_name, org_details, address, contact_no }`. Admin approval creates the owner and organization in the same transaction and adds the organization ID to the owner's `org_id` array. Existing owner requests created before this change can lack organization details and are not migrated automatically.
- Normal signup optionally accepts `org_id`. With an organization it creates an `org_requests` Pending record, no user and no token; without one Version 1 normal signup remains unchanged. An existing signed-in account can request additional memberships with the join route below.

### Organization endpoints

`routes/organizations.js` and `controllers/organization-controller.js` implement the following. Protected requests use the existing bearer authentication; owner routes additionally check both the `owner` role and the organization's `owner_id` in MongoDB.

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/organizations` | Public | List organization IDs and names for signup. |
| GET | `/api/organizations/mine` | Authenticated | List the current user's organizations for selection. |
| POST | `/api/organizations/:orgId/join` | Authenticated | Request membership for the current account. |
| GET | `/api/organizations/:orgId/requests` | Organization owner | List that organization's pending requests. |
| PATCH | `/api/organizations/:orgId/requests/:requestId` | Organization owner | Body `{ "decision": "approved" | "rejected" }`. |
| GET | `/api/organizations/:orgId/members` | Organization owner | List normal users belonging to that organization. |
| PATCH | `/api/organizations/:orgId/members/:userId` | Organization owner | Update only `name`, `mobile_no`, and `address`. |
| DELETE | `/api/organizations/:orgId/members/:userId` | Organization owner | Remove that organization's membership; do not delete the account. |

Approval or rejection atomically changes the Pending request in a MongoDB transaction and clears its password hash. Approval creates an active user with the organization for a new applicant, or adds the organization to an existing active account. An owner cannot manage another owner's organization. Member profile fields are account-wide, so edits are visible across all of that user's organizations. MongoDB transactions require Atlas or another transaction-capable deployment. The owner and member book sections are placeholders; no book routes have been added.

## Version 3 — Public book preparation and manual ingestion

### Permanent public-book source and workflow

FolioSense uses Project Gutenberg's catalog metadata. The prepared selection is `research/public-books/gutenberg-candidates.json`; its existing top-level provenance notes are retained, and its `categories` arrays hold the book records. The initial 250 are preliminary English text candidates: their cover references received image responses during preparation, but their ebook contents were not checked and neither cover reuse rights nor category suitability has been cleared. A US public-domain statement does not establish rights elsewhere. Review relevance and cover rights before presenting or redistributing images.

`models/public-book-model.js` stores records in the `publicBooks` collection. The model maps the category key and book fields, preserves the complete original book record in `sourceRecord`, and uses a unique `{ source, sourceId }` index plus a category index. No API or frontend page is added in this version.

**Ingest the existing local selection into MongoDB Atlas:**

```powershell
npm run import:public-books
```

`scripts/import-public-books.js` loads dotenv and reads `MONGO_URI`. `scripts/public-book-selection.js` reads only the category arrays, validates all records and duplicate IDs before connecting, and builds `project-gutenberg` records. The importer creates/verifies the model indexes and uses bulk upserts keyed by source and source ID; existing entries are updated and missing ones inserted, with counts printed. It does not remove absent books. A database or partial bulk-write failure is reported; inspect the database before retrying. The structured local JSON and its provenance are not changed by ingestion.

**Discover additional books and append them locally:**

```powershell
npm run discover:public-books -- --limit-per-category 5
```

`scripts/discover-public-books.js` requires `MONGO_URI`, reads existing Gutenberg source IDs from `publicBooks`, and passes them to `scripts/discover_public_books.py`. The Python script downloads the official CSV and bulk RDF metadata from Gutenberg's listed `gutenberg.pglaf.org` mirror, excludes IDs already in the database or local selection, and considers records of type `Text` with language exactly `en` in the five supported categories. Subject-based matching creates **candidates**, not editorially approved books.

For each candidate, it requires an RDF statement of public-domain status in the USA, a listed cover reference and text format, an HTTP 200 image response for the cover on the mirror, and a nonempty UTF-8 text prefix (at most 8192 bytes) from the mirror. It spaces these checks at least one second apart. The text check uses the generated `pg<ID>.txt` URL, so books available only at other text paths may be skipped. These checks do not verify the complete ebook, an embedded cover, present-day factual accuracy, reuse rights for the cover, or copyright status outside the USA. New records retain `coverReuseRights: "unverified"` and `categoryRelevance: "candidate_needs_human_review"` and include `textCheck` and `discoveredAt` in the original record.

Discovery appends candidates to the same local JSON only after processing, retains existing records and notes, checks for concurrent changes and replaces the file atomically. It does **not** insert books into MongoDB: review the additions, then run the ingestion command separately. By default it adds at most five books per category and checks at most 100 candidates per run; it may report fewer. Change these bounds with `--limit-per-category` (1–50) and `--max-checks` (1–1000). It queries the database once at startup; a concurrent import can change the database afterward, but the importer’s unique index prevents duplicate source IDs.

Discovery requires Python 3 and `curl` on PATH, network access and temporary disk space for the Gutenberg CSV and RDF archive (roughly 120 MB compressed for the RDF snapshot, plus processing space). To reuse local source files instead of downloading:

```powershell
npm run discover:public-books -- --csv "C:\Users\Dhanush\Downloads\pg_catalog.csv" --rdf "C:\path\to\rdf-files.tar.bz2" --limit-per-category 5
```

Neither script runs automatically at server startup. Discovery uses Gutenberg's bulk metadata and mirror; the application should link readers to the book's main Gutenberg page. The model stores metadata and links, not complete ebook files or cover image bytes.

**Checks:** `npm test` runs the Node tests; `python -m unittest discover -s tests -p test_discover_public_books.py` runs the offline discovery tests. Real Atlas and live Gutenberg checks are separate from these mocked tests.

## Version 4 — Read-only public books

- `GET /api/public-books` is available to authenticated active users of all roles. The existing `middleware/auth.js` validates the bearer token and loads the current account; there is no organization restriction.
- `routes/public-books.js` provides the GET route only. `controllers/public-books-controller.js` reads `publicBooks` from MongoDB, sorts by title, and returns `{ success: true, books: [...] }`. Each book includes `_id`, `title`, `contributors`, `category`, `sourcePage`, and `coverMetadataReference` when present; internal source records are not sent. Responses use `Cache-Control: no-store`.
- No public-book create, update, or delete endpoints are provided. Ingestion and discovery remain the manual workflows described in Version 3. The frontend loads the full collection on each page visit and filters it locally; this is suitable for the current small selection but may need pagination or server-side search if the catalog grows.
