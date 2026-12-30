# KM and Reefer Hours

Dashboard of daily truck KM and reefer hours for the fleet: https://masterschedule.github.io/km-reefer/

- `index.html` is the page, `import.js` the two header buttons, `core.js` the reading and counting rules.
- `data.json` holds the numbers. `Update-Dashboard.ps1` on the office PC builds it from the daily KM tracker, the KM chat export and the reefer hours sheet. It uses `core.js` too.
- **Import KM chat** and **Check reefer hours** read a file in the browser and save only the numbers to `public/kmReefer` in the burnac-fleet Firestore project, after signing in with the fleet team password. The page puts them on top of `data.json`: the tracker wins for days it has, and the newest reefer sheet wins.
- When `core.js` or `import.js` changes, raise the `?v=` number in `index.html`.
- This repo and page are public. No driver names, plates, VINs or the reefer sheet's link go in here.
