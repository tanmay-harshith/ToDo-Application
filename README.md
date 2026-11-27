# Taskfolio application

## Deploy on Vercel

Taskfolio now includes a Vercel Function for `/api/*` and uses a hosted Turso SQLite database for persistent accounts, teams, and tasks. The Vite preset builds the frontend. **Connect a database before redeploying**:

1. In your Vercel project, open **Storage / Marketplace** and connect **Turso Cloud** to the project. Create a database. The integration supplies `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` as server-side environment variables. Do not prefix either variable with `VITE_` or add its token to the repository.
2. Deploy this updated application from the repository. Keep the **Vite** preset, root directory containing `package.json`, build command `npm run build`, and output directory `dist`.
3. After deployment, visit `/api/state` on your Vercel domain. It should return JSON containing `"user":null` before you sign in. Then open the root page and register an account.

The hosted database starts empty. Existing local accounts and tasks are still in your local `data/taskfolio.sqlite`; redeploying does not transfer them. The bundled API contract tests run with a temporary local database using the same database client. Run `node test/vercel-contract.mjs` to check the Vercel handler path locally.

Install Node.js 24 or later. Extract the ZIP, then in VS Code choose File → Open Folder and select the folder containing package.json. Open Terminal → New Terminal and run:

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite in Chrome (usually http://localhost:5173). Keep the terminal open while using the app. Press Ctrl+C to stop it. Next time, run npm run dev again.

Create your local account on the sign-in screen. Accounts, tasks and teams are stored in data/taskfolio.sqlite on this computer. To back up your workspace, stop the app and copy the data folder. Previously hosted accounts and tasks are separate.

The src folder contains the React interface, server contains the Node and SQLite API, test contains the API checks, and vite.config.js configures the frontend server and API proxy. The development command starts both servers.

Email and password work locally. For optional Google login, authorize the exact local origin in your Google Web OAuth client and set GOOGLE_CLIENT_ID in your environment before starting the app.

Team invitations must reach the same running server. A localhost link works only on the computer running the app.

To build the production frontend, run npm run build. Then run npm start and open http://127.0.0.1:3001. Stop the development servers first. To run isolated API checks, use node test/contract.mjs.

## Social sign-in

Copy .env.example to .env in this folder. Restart npm run dev after editing it. Open Chrome at the exact APP_ORIGIN you configure.

* **Google** uses the existing Google Identity Services integration. Create a Web OAuth client, register APP_ORIGIN as an authorized JavaScript origin and set GOOGLE_CLIENT_ID.
* **Apple and Microsoft** use Supabase Auth for the external sign-in handshake. Taskfolio keeps your tasks and application session in local SQLite. Create a Supabase project, set SUPABASE_URL and its publishable key in .env, and add http://localhost:5173/api/social/callback to Authentication → URL Configuration → Redirect URLs. Adjust the origin for a different local port. Set SOCIAL_PROVIDERS to the enabled provider IDs (apple, azure, or both).
* **Apple setup**: Register the Services ID and the HTTPS Supabase callback in Apple Developer, then configure the Apple client ID and secret in Supabase. Renew the Apple client secret before expiry. [Apple provider instructions](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple)
* **Microsoft setup**: Register a Web app in Microsoft Entra, choose the account types you want to support, add the HTTPS Supabase callback, and configure the client ID and secret under the Azure provider in Supabase. Configure the email and xms_edov claims as documented. [Microsoft provider instructions](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure)

Register the provider-facing callback shown in Supabase (https://YOUR-PROJECT.supabase.co/auth/v1/callback). Supabase redirects the browser back to your local app after sign-in. Existing local accounts keep their original login method.

## Google Calendar

Open a saved task with a deadline and select **Add to Google Calendar**. It opens an event draft with the saved title, description and deadline. A date-only deadline becomes an all-day event. A deadline with a time becomes a one-hour event ending at that time. Choose the destination calendar and click Save. This exports a snapshot each time; later edits in Taskfolio do not update an existing event.

## Task progress and Task Coach

Set an optional deadline date and time when creating a task. Open a task to move its progress slider and save an update. The task shows its progress bar and a fire-emoji streak for days with progress updates or preparation check-ins. Task Coach summarizes tasks created and completed this month, average time to completion, and days with progress. Reminders appear while Taskfolio is open after you grant browser notification permission.

## Dataset-backed deadline suggestion

The eight work categories represented in the supplied 5,000-row task dataset show a suggested deadline based on the 80th percentile of observed creation-to-completion durations in comparable training tasks. The suggestion is a starting point and can be edited. Personal, family, shopping, and other categories without matching history do not receive a data-based estimate. A separate model for eventual delay after the final deadline was tested on 1,000 held-out tasks (81.6% accuracy; 0.883 ROC AUC). Since the final deadline can be shifted after creation, and a model for completion by an arbitrary chosen date did not outperform the baseline on held-out tasks, Taskfolio does not display a numerical delay probability for chosen dates. The training script and evaluation are in analysis/train.py and analysis/results.json.
