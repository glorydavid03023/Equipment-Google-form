# Equipment Check-In / Check-Out Project

This is a complete Google Workspace project for the client's equipment check-in / check-out workflow.

## What this project includes

- Main page with **Check In** and **Check Out** buttons
- Check-in page with:
  - Name
  - Phone number
  - Email
  - Senior or Veteran
  - Brand/Model
  - Issue
  - Pickup Location
- Multi-item check-in flow:
  - If customer has another item, the app saves the current item and keeps customer info
  - Brand/Model and Issue are cleared for the next item
  - If customer has no more items, the app emails a check-in receipt and returns to main page
- Check-out page with:
  - Search by phone number
  - Lists only items where Check Out Date is blank
  - Payment Method dropdown
  - Check Out Yes/No dropdown
- Google Sheet backend
- Receipt email for check-in and check-out
- Admin views:
  - Records
  - Active Items
  - Checked Out Items
  - Dashboard
  - Settings

## Files

- `Code.gs` — Google Apps Script backend
- `Index.html` — web app frontend
- `Style.html` — CSS styling
- `README.md` — setup and usage guide
- `CLIENT_HANDOVER.md` — short handover guide for the client

## Setup

1. Create a new Google Sheet.
2. Rename it to something like `Equipment Check In-Out Database`.
3. Open the Sheet.
4. Go to **Extensions > Apps Script**.
5. Delete the default code.
6. Add these files:
   - `Code.gs`
   - `Index.html`
   - `Style.html`
7. Paste the matching source code into each file.
8. Save the Apps Script project.
9. In Apps Script, select the function `setup`.
10. Click **Run**.
11. Approve the permissions.
12. Go back to the Google Sheet and confirm these tabs were created:
   - `Records`
   - `Active Items`
   - `Checked Out Items`
   - `Dashboard`
   - `Settings`

## Deploy as web app

1. In Apps Script, click **Deploy > New deployment**.
2. Choose type: **Web app**.
3. Description: `Equipment Check In-Out Web App`.
4. Execute as: **Me**.
5. Who has access:
   - Use **Anyone** if customers are outside the company.
   - Use **Anyone with Google account** if the business requires sign-in.
   - Use **Only users in this Workspace** if it is internal only.
6. Click **Deploy**.
7. Copy the Web App URL and give it to the client.

## How the client edits logo/business name

Open the `Settings` tab in the Google Sheet.

- `Business Name`: visible at the top of the app and in receipts
- `Logo URL`: logo image (see below)

### Logo URL (fix broken image icon)

1. Upload your logo (e.g. `logo.png`) to **Google Drive**.
2. Right-click the file → **Share** → **General access** → **Anyone with the link** (Viewer).
3. Copy the share link and paste it into **Settings → Logo URL** (column B).

You can paste any of these:

- Full Drive link: `https://drive.google.com/file/d/FILE_ID/view?usp=sharing`
- **File ID only** (the long ID from the link)
- Direct image URL: `https://yoursite.com/logo.png`

The app converts Drive links automatically. **Do not** use a local path like `logo.png` — that only works on your computer, not in the web app.

4. Refresh the web app. If the image still fails, the share setting is not public enough.

5. After changing `Code.gs`, create a **new deployment version** so the URL conversion runs on the server.
- `Receipt From Name`: sender display name for receipt email
- `Support Email`: optional support email in receipt
- `Check-In Receipt Subject`: email subject for check-in receipt
- `Check-Out Receipt Subject`: email subject for check-out receipt

## Where the business enters service cost

The business should enter service cost in the `Records` tab, in the `Service Cost` column.

The checkout page reads this value from the Sheet and shows it to the customer.

## Important notes

- Do not delete or rename the required columns in the `Records` tab.
- **Remove cell dropdown arrows** on Records (columns G, J, M, N): in Apps Script, run `removeRecordSheetDropdowns` once. New setups no longer add those dropdowns.
- The `Active Items`, `Checked Out Items`, and `Dashboard` tabs are formula/view tabs.
- Main editable data is in the `Records` tab.
- Customers enter phone numbers as 10 digits (example: `1234567890`).
- Phone numbers are stored in the Sheet as `xxx-xxx-xxxx` (example: `123-456-7890`); search still matches either format.
- Checkout only shows items where `Check Out Date` is blank and `Status` is `In Shop`.

## Recommended final test

1. Open the Web App URL.
2. Submit one check-in item.
3. Choose **YES** when asked for another item.
4. Confirm the same customer info stays, and Brand/Model + Issue are cleared.
5. Add a second item.
6. Choose **NO**.
7. Confirm both rows appear in `Records`.
8. Confirm customer receives check-in receipt.
9. Add Service Cost in the Sheet.
10. Go to Check Out.
11. Search by phone number.
12. Select Payment Method and Check Out = Yes.
13. Submit.
14. Confirm the existing row is updated with:
    - Check Out Date
    - Payment Method
    - Status = Checked Out
15. Confirm customer receives checkout receipt.
