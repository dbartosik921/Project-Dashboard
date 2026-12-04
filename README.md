# Project Dashboard

Personal project manager for build ideas, to-dos, features and bugs. Project tiles on the home page; each project has a board (Ideas → Planned → In progress → Done) and a list view, with checklists on every item. Works on phone and laptop. Hosted on Vercel with a Neon Postgres database and a single sign-in account.

## How it's put together

| Part | What it does |
|---|---|
| `public/index.html`, `app.js`, `style.css` | The whole front end. No build step. Drag-and-drop uses SortableJS (`public/vendor`). |
| `api/projects.js` | List, create, edit, pin, archive and delete projects. |
| `api/items.js` | Items (ideas, tasks, features, bugs): create, move between columns, reorder, file from the Inbox, archive, delete. |
| `api/checklist.js` | Checklist steps on an item. |
| `api/session`, `login`, `logout`, `setup`, `password` | Sign-in (same design as Softball Camp Manager). |
| `lib/db.js` | Neon access and the schema. Tables are created automatically on first use. |

### Tables

`pm_projects`, `pm_items` (project_id null = Inbox), `pm_checklist`, `pm_activity` (log of creates, moves and completions), `pm_auth`, `pm_login_attempts`.

Item order inside a column is a floating-point `position`, so a drag updates one row. Done is ordered by completion time.

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Added automatically when the Neon database is connected to the project. |
| `APP_EMAIL` | The one email address that can sign in. |
| `SESSION_SECRET` | Long random string used to sign session cookies. Changing it signs everyone out. |
| `SETUP_TOKEN` | One-time token for creating the password at `/?setup=<token>`. Unused once a password exists. |

## First sign-in

Open `https://<your-site>/?setup=<SETUP_TOKEN>` and create a password (12+ characters). From then on, sign in with `APP_EMAIL` and that password. Change it from the ⋯ menu → Change password.

## Forgot the password

In the Neon console's SQL editor run `update pm_auth set pw_hash = null;`, then open the setup link again. Project data is not touched. To be safe, also change `SETUP_TOKEN` in Vercel and redeploy before you use the link.

## Shortcuts

- `N` quick add (from anywhere), `/` search, `Esc` closes a panel.
- On a phone: the round + button adds an item; swipe or tap the column tabs to move between columns; press and hold a card to drag it.
- Add to your phone's home screen (Share → Add to Home Screen) to open it like an app.
