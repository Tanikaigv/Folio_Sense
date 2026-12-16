# FolioSense backend

Read versions from top to bottom. Version 1 describes the current foundation; future versions should record only changes since the preceding version, without repeating earlier flows.

## Version 1 — Authentication and account management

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
