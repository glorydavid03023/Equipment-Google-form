# Client Handover Instructions

## Web App

Use this URL for customers:

`PASTE_WEB_APP_URL_HERE`

## Google Sheet

Use this Sheet to manage the system:

`PASTE_GOOGLE_SHEET_URL_HERE`

## Daily workflow

### Check-in

1. Customer opens the Web App.
2. Customer clicks **Check In**.
3. Customer enters:
   - Name
   - Phone number
   - Email
   - Senior/Veteran
   - Brand/Model
   - Issue
   - Pickup location
4. After submit, customer is asked if they have another item.
5. If yes, the system saves the item and keeps their customer info.
6. If no, the system sends a receipt and returns to the main page.

### Admin service cost

1. Open the Google Sheet.
2. Go to `Records`.
3. Find the customer/item.
4. Enter service cost in the `Service Cost` column.

### Check-out

1. Customer opens the Web App.
2. Customer clicks **Check Out**.
3. Customer searches by phone number.
4. System shows only open items.
5. Customer selects payment method.
6. Customer selects **Check Out = Yes**.
7. Customer submits.
8. System updates the Google Sheet and sends receipt.

## Editing pickup locations

Pickup locations are currently configured in `Code.gs`:

```javascript
PICKUP_LOCATIONS: ['Garland TX', 'Plano TX']
```

Update this list if needed.

## Editing payment methods

Payment methods are currently configured in `Code.gs`:

```javascript
PAYMENT_METHODS: ['Cash', 'Check', 'Zelle', 'Credit', 'Other']
```

Update this list if needed.

## Editing colors

Colors are in `Style.html` under:

```css
:root {
  --primary: #0f5d77;
  --secondary: #f3b195;
}
```
