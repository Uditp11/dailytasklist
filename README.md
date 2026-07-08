# Daily Tasklist

A beautiful, personal productivity tracker with real-time time tracking, interactive analytics graphs, and productivity insights. No account needed — works locally or deployed on Vercel.

![Daily Tasklist](https://img.shields.io/badge/version-2.0.0-e8a33d?style=flat-square) ![Node.js](https://img.shields.io/badge/node-%3E%3D14-339933?style=flat-square&logo=node.js) ![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

## ✨ Features

### Core Task Management
- **Add / remove tasks** on any day with categories and notes
- **Per-task timer** — start, pause, reset (only one runs at a time)
- **Repeating tasks** — daily habits that auto-appear every day
- **Priority marking** — star tasks to pin them to the top
- **Progress dial + time total** for each day

### 📊 Analytics Dashboard
- **Activity Heatmap** — visual overview of your logged hours across days
- **Daily Hours Trend** — line chart showing how your productivity evolves
- **Category Breakdown** — doughnut chart of time by category
- **Task Completion Rate** — stacked bar chart (done vs remaining)
- **Stats Cards** — streak, total hours, average per day, best day, completion rate

### ⏱️ Log Past / Missed Time
- Already did a task but forgot to track it? Use the **Log Time** button (🕐) on any task
- Enter hours and minutes to add retroactively
- Works for any task, past or present

### ✅ Add Already-Completed Tasks
- Check **"Already done"** when adding a task
- Enter the time you spent — the task is created pre-completed with logged time
- Great for logging work you did before opening the tracker

### 💾 Data Export / Import
- **Export** your full dataset as a JSON backup file
- **Import** from a backup to restore or transfer data
- Works in both local and deployed modes

### 🔥 Streak Tracking
- See your current streak of consecutive days with completed tasks
- Displayed as a badge in the header and in analytics

## 🚀 Two Ways to Run

### 1. Locally (with Node.js server)
Data saved to a JSON file on your disk — survives browser clears.

```bash
node server.js
```

Then open **http://localhost:3300**.

### 2. Deployed on Vercel (static)
Data saved in your browser's localStorage — no server needed.

Visit the deployed URL directly.

## Requirements (local only)

Just [Node.js](https://nodejs.org) (v14 or newer). Zero external dependencies — no `npm install` required.

## Tech Stack

- **Frontend**: Vanilla HTML, CSS, JavaScript
- **Backend** (local): Node.js HTTP server (zero dependencies)
- **Charts**: [Chart.js](https://www.chartjs.org/) via CDN
- **Fonts**: Space Grotesk, Inter, JetBrains Mono
- **Deployment**: Vercel (static)

## Architecture

The app works in **dual mode**:
- **Server mode** (local): Frontend detects the API server and uses it for all data operations. Data persists in `data/store.json`.
- **Client mode** (Vercel): No server detected → all data operations use `localStorage`. Same UI, same features.

Mode is auto-detected at startup via a health check to `/api/health`.

## Backing Up Your Data

- **Local**: Copy `data/store.json`
- **Deployed**: Use the **Export** button in the app to download a JSON backup
- **Restore**: Use the **Import** button to load a backup file

## License

MIT — built by [Udit Parihar](https://github.com/Uditp11)
