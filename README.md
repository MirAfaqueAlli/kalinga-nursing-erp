# Nursing College ERP

The web system of Kalinga Nursing College, Bhubaneswar, for its GNM and B.Sc Nursing programmes: admissions, students, staff, timetable, attendance, training hours, clinical duty, exams and results, fees, library, notices, feedback, grievances and discipline.

Built with Next.js 16 (App Router), React 19, TypeScript, MySQL 8 and Drizzle ORM.

## Start it on a new computer

You need Node.js 20.12 or newer and MySQL 8, with its `mysql` and `mysqldump` programs.

1. Install the packages.

   ```bash
   npm ci
   ```

2. Make the database and its two logins. Copy `database/create_users.example.sql` to `database/create_users.local.sql` (git leaves that name out) and put your own passwords into it first.

   ```bash
   mysql -u root -p < database/00_create_database.sql
   mysql -u root -p < database/create_users.local.sql
   ```

3. Copy `.env.example` to `.env.local` and fill it in. For a computer that must not send real emails, set `SMTP_DRIVER=mock`.

4. Make the tables, then the first admin login (`SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD`).

   ```bash
   npm run db:migrate
   npm run db:seed
   ```

5. Start it and open http://localhost:3000.

   ```bash
   npm run dev
   ```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the ERP for development |
| `npm run build` | Makes the version for the server |
| `npm start` | Brings the database up to date, then starts the built version |
| `npm run db:migrate` | Makes a backup, then runs the database files that are missing. Add `-- --status` to only look |
| `npm test` | Runs the automatic tests |
| `npm run lint` | Checks the code style |

While it runs, the ERP also does its daily work by itself: late fines, fee reminders and sending failed emails again. No separate scheduler is needed.

## Folders

| Folder | What is in it |
|---|---|
| `src/app` | Pages and addresses. `(app)` is behind the login, `(auth)` is signing in, `page.tsx` sends `/` to the dashboard or the login, `api` is for files, exports and downloads |
| `src/components` | Parts of pages, one folder for each section. `sky` is the shared design |
| `src/lib` | The logic. Files ending in `-rules.ts` hold rules only, without the database, and are tested in `src/lib/__tests__` |
| `src/db` | Database connection and tables (`schema.ts`) |
| `src/scripts` | Jobs to run by hand |
| `database` | Numbered SQL files, run in order by `npm run db:migrate` |
| `docs` | Decisions of the college and what was built |

## Rules for changes

- **Database:** add a new file with the next number that is safe to run twice. Never change a file that has already run.
- **Permissions:** every page, action and download checks the user's rights on the server.
- **Records:** nothing the college entered is deleted. It is switched off, and changes are written to the audit log.
- **Private data:** never commit `.env.local`, real names, student data or passwords.
- **Before a push:** `npm run lint`, `npm test` and `npm run build` must pass. GitHub runs them again.

## More to read

- [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md): where the work stands and what the college decided
- [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md): the main ideas behind the system
- [docs/BUILD_LOG.md](docs/BUILD_LOG.md): what was built and why, newest at the end
