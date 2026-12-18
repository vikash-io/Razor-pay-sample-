# Razor-pay-sample-

Forma is a ₹5 digital print demo with Razorpay Standard Checkout, server-side signature verification and Google Sheets tracking. All three sizes have the same price. Use test keys for demonstrations.

## Local setup

Use Node.js 24 or newer. No npm dependencies are required.

1. Copy .env.example to .env and fill in Razorpay test credentials. Leave both blank for a local simulation.
2. Run `npm start` and open http://127.0.0.1:3000.
3. Run `npm test` for offline tests covering payment verification, retries and reconciliation.

Local orders are stored in .private and the server checks pending orders for seven days. Keep the server running to sync.

## Google Sheets

Enable the Sheets API for a dedicated service account and share only the target spreadsheet with that account as Editor. Create two empty tabs named **Test payments** and **Live payments**. Set GOOGLE_SHEET_ID to the ID from the spreadsheet URL. Supply the credentials in .private/service-account.json locally or GOOGLE_SERVICE_ACCOUNT_JSON on Vercel. The writer needs client_email and private_key. Keep the file private and rotate credentials before expiry.

The writer uses the first row for headers and column A for payment IDs. It records captured payments, creation time in IST, amount, method, size, and customer details when available. Restrict sheet access because it can contain personal information.

## Vercel

Use the repository root and the Other framework preset. Vercel serves public/ and runs the Node functions in api/. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, GOOGLE_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_JSON and a random CRON_SECRET as sensitive production environment variables. Redeploy after changing them.

The checkout handler signs the order reference and rechecks Razorpay order and payment details before recording capture. A daily authenticated job at 03:15 UTC rechecks the last seven days of hosted orders for missed callbacks and Sheets outages. Retried writes check payment IDs before appending. Concurrent writes can still race. The sample is intended for low-volume testing. For higher volumes use a durable queue with unique payment IDs and signed webhooks.

## Limitations

This is a demo with client-generated artwork and a public checkout. Test mode moves no money. Do not use live credentials until merchant and domain approval, rate limiting, protected fulfillment and a production data retention policy are in place.
