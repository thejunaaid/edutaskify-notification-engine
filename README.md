# EduTaskify Notification Engine

Standalone, zero-cost scheduled Firebase Cloud Messaging (FCM) push notification worker for **EduTaskify**, designed to run on **GitHub Actions** + **Firebase Spark (Free Plan)** without paid Firebase Blaze Cloud Functions, Cloud Scheduler, or SMS gateways.

## Repository Structure

```text
.
├── .github/
│   └── workflows/
│       └── notifications.yml
├── src/
│   ├── firebaseAdmin.js
│   ├── quotes.js
│   ├── scheduler.js
│   ├── sendNotification.js
│   ├── smartRules.js
│   └── taskDataAdapter.js
├── test/
│   ├── sendNotification.test.js
│   └── smartRules.test.js
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

## How It Works

1. Runs automatically on GitHub Actions every ~15 minutes via `.github/workflows/notifications.yml` (plus manual runs via **Actions → Run workflow** with optional `dry_run`).
2. Queries **only due users** from `/notificationSchedules/{uid}` (`enabled == true`, `hasActiveDevice == true`, `nextEvaluationAt <= now`).
3. Reads student study data from EduTaskify's Firestore collections:
   - `users/{uid}`
   - `users/{uid}/notificationSettings/preferences`
   - `users/{uid}/notificationDevices/{deviceId}`
   - `users/{uid}/studyData/tasks`
   - `users/{uid}/studyData/sessions`
   - `users/{uid}/studyData/subjects`
   - `leaderboard/{uid}`
   - `bannedUsers/{uid}`
4. Evaluates condition-based reminder rules in each student's timezone (`Asia/Kolkata` default), respecting quiet hours, daily limits, 90-minute cooldown spacing, and per-rule deduplication.
5. Sends Web Push notifications via Firebase Admin SDK (`messaging.sendEachForMulticast`), retries transient errors, deletes permanently invalid/unregistered FCM tokens, and logs deliveries to `/notificationLogs/{uid}/items/{notificationId}`.

## Setup Guide (Public GitHub Repository)

### 1. Upload Files to Repository Root

Upload the files in this folder directly to the **root** of your public `edutaskify-notification-engine` GitHub repository (not inside a nested subfolder), so `.github/workflows/notifications.yml`, `package.json`, and `package-lock.json` sit at the repository root.

> **Security Warning:** This repository is **public**. **NEVER** commit your Firebase service account JSON file, private key, `.env` file, or `node_modules/`.

### 2. Add GitHub Actions Secret

1. Open **Firebase Console → Project Settings → Service Accounts**.
2. Click **Generate new private key** to download your Firebase Admin SDK JSON file.
3. Open your GitHub repository → **Settings → Secrets and variables → Actions → Secrets**.
4. Click **New repository secret**:
   - **Name:** `FIREBASE_SERVICE_ACCOUNT_JSON`
   - **Secret:** Paste the entire contents of the downloaded JSON file.
   - *(Alternative: if you prefer single-line base64 encoding, you may set `FIREBASE_SERVICE_ACCOUNT_BASE64` instead.)*

### 3. Optional GitHub Repository Variables

Under **Settings → Secrets and variables → Actions → Variables**, you may optionally configure:

| Variable | Default | Description |
| --- | --- | --- |
| `FIRESTORE_DATABASE_ID` | `(default)` | Target Firestore database ID |
| `EDUTASKIFY_APP_ORIGIN` | `https://edutaskify.in` | Base URL used for notification click deep-links |
| `SCHEDULER_BATCH_LIMIT` | `100` | Max due users processed per run (`1`–`250`) |

### 4. Create the Required Firestore Composite Index

In **Firebase Console → Firestore Database → Indexes → Composite**, create one composite index:

- **Collection ID:** `notificationSchedules`
- **Fields:**
  1. `enabled` — **Ascending**
  2. `hasActiveDevice` — **Ascending**
  3. `nextEvaluationAt` — **Ascending**
- **Query scope:** `Collection`

### 5. Verify with a Dry Run

1. Open your repository's **Actions** tab on GitHub.
2. Select **EduTaskify Smart Study Notifications**.
3. Click **Run workflow**, set `dry_run` to `true`, and run it.
4. Confirm `npm ci` and `npm run run` succeed without errors, then run again with `dry_run: false` (or let the 15-minute schedule run automatically).

## Local Commands

```bash
npm ci
npm test
npm run run
```

## Spark-Plan & GitHub Actions Notes

- **Cron timing:** GitHub Actions scheduled workflows run roughly every 15 minutes and may experience a few minutes of queue delay during peak periods.
- **iOS Web Push:** Supported on iOS/iPadOS 16.4+ after installing EduTaskify to the Home Screen via Safari.
