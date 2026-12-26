# PocketTrack — Expense Tracker

A responsive, local-first daily expense tracker built with HTML, CSS and vanilla JavaScript ES modules.

## Features
- Add, view, edit and delete daily expenses.
- Form validation for required fields, positive amounts, valid dates and future-date prevention.
- Dashboard totals: selected-month spending, today's spending, daily average and top category.
- Category-wise spending bars and percentage breakdown.
- Monthly budget limits with progress tracking and over-budget alerts.
- CSV export for the selected month, including active search and category filters.
- Light, dark, purple and ocean themes saved in the browser.
- Search expenses and filter by category.
- Browser persistence with `localStorage`.
- Fetch API integration using `async`/`await`, JSON and HTTP `GET`, `POST`, `PUT`, `DELETE`.
- Demo API integration remains available in the source code; its dashboard panel is hidden from the user interface.
- Responsive layout for desktop, tablet and mobile.

## Run locally
JavaScript modules need to be served over HTTP (opening `index.html` directly with `file://` may block module loading).

1. Extract the project folder.
2. Open a terminal inside the folder.
3. Run one of these commands:
   - Python: `python -m http.server 5500`
   - VS Code: use the **Live Server** extension.
4. Visit `http://localhost:5500`.

## Privacy and data
Expense records, theme preferences and monthly budgets are stored in the current browser using Local Storage. CSV exports are generated on-device. The API demo panel is hidden in the interface; API demo source files are retained for learning purposes.

## API note
The app uses [JSONPlaceholder](https://jsonplaceholder.typicode.com/) as a public demo REST API. It demonstrates:
- `GET /posts?_limit=3` to check connectivity.
- `POST /posts` when a new expense is added.
- `PUT /posts/{id}` when a synced expense is edited.
- `DELETE /posts/{id}` when a synced expense is deleted.

JSONPlaceholder simulates successful write responses; it does not permanently save changes on its server. The real expense data is saved in your browser's Local Storage and remains available on that browser/device.

## Publish on GitHub Pages
1. Create a GitHub repository named `expense-tracker`.
2. Upload all project files and folders (keep the `js` folder).
3. In the repository, open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then save.
5. Wait for deployment. Your live URL will look like `https://YOUR-USERNAME.github.io/expense-tracker/`.

## Project structure
```text
expense-tracker/
├── index.html
├── styles.css
├── README.md
└── js/
    ├── app.js
    ├── api.js
    ├── storage.js
    └── utils.js
```
