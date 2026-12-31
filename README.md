# KM and Reefer Hours

Dashboard of daily truck KM and reefer hours for the fleet: https://masterschedule.github.io/km-reefer/

- `index.html` is the page, `import.js` the two header buttons, `core.js` the reading and counting rules.
- `data.json` holds the numbers. `Update-Dashboard.ps1` on the office PC builds it from the daily KM tracker, the KM chat export and the reefer hours sheet. It uses `core.js` too.
- **Import KM chat** and **Check reefer hours** read a file in the browser and save only the numbers to `public/kmReefer` in the burnac-fleet Firestore project, after signing in with the fleet team password. The page puts them on top of `data.json`: the tracker wins for days it has, and the newest reefer sheet wins.
- **Truck report (backup for the KM chat):** `report.json` holds one odometer a day per truck from the daily Omnitracs email, sent by `Scripts\km-report\KmReportSync.ps1` on the office PC. The chat is the main source and its totals never change; `backup` in `core.js` only fills days the chat has no good KM for. The table at the bottom of Daily KM shows both.
- **The usual reefer sheet:** `.github/workflows/reefer.yml` downloads it from its SharePoint link about every 10 minutes and `tools/pull-reefer.js` writes `reefer.json`. Check reefer hours uses that by default; choosing a file is the second option. The link is the repository secret `REEFER_LINK`; if the sheet gets a new link, change the secret.
- **Off numbers:** red ones break the rules in `core.js` and are not counted. Amber ones are counted but look high for that unit (over 700 KM a day or 4 reefer hours a day, and 2.5 times its usual), or repeat another unit's reefer reading. The limits are in `HIGH` in `index.html`.
- **Checked** on the Numbers to check tab saves to the same `public/kmReefer` document (field `checked`), after the same sign-in. A number that changes in the source shows up again.
- When `core.js` or `import.js` changes, raise the `?v=` number in `index.html`.
- This repo and page are public. No driver names, plates, VINs or the reefer sheet's link go in here.
