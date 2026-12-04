# StockPro deployment options

The web application is the default product. Electron remains an optional Windows installation for customers who need local offline operation or a one-time installation. Normal web development, builds and hosting do not launch or build Electron.

## Default web application

Install the frontend and backend dependencies independently; Electron dependencies are unnecessary for a web-only setup:

```powershell
npm --prefix bar-inventory-system install
npm --prefix bar-inventory-backend install
npm --prefix bar-inventory-backend run migrate
```

Configure the backend database/environment and frontend API URL. For local use, run `npm run start:api` in one terminal and `npm run dev` in another. For production, use `npm run build` followed by `npm start` for the frontend, and run or deploy the API separately. Root web commands explicitly select the web build even if a desktop build flag was previously set.

## Optional desktop installation

When a customer chooses the Windows desktop edition:

```powershell
npm install
npm --prefix bar-inventory-system install
npm run start:desktop
# Create a Windows installer:
npm run dist:desktop
```

`dist:win` is an alias for `dist:desktop`. The desktop edition uses a local SQLite database and provides backup/restore through Business Settings. It keeps its Electron native dependencies separate from the Node test runtime. A fresh desktop installation has its own data and login; it does not automatically copy or synchronize a hosted customer's records.

Local inventory and sales can run offline. M-Pesa, KRA submissions and online network services still require a connection and configured services. A one-time installation is a deployment option; commercial licensing and any subscription policy must be agreed separately. Hosted subscriptions are not changed by selecting this build.

## Vercel deployment

Deploy the frontend and API as **two Vercel projects** from this repository:

| Project | Root Directory | Framework |
| --- | --- | --- |
| StockPro Web | `bar-inventory-system` | Next.js |
| StockPro API | `bar-inventory-backend` | Other / Node.js |

## Database

Vercel functions cannot use the local Laragon MySQL server. Create a managed MySQL database that accepts connections from Vercel, apply the base schema and `src/config/accounting_extension.sql`, then add the API variables shown in `bar-inventory-backend/.env.example` to the Vercel API project.

Use a strong, unique `JWT_SECRET`. Set `DB_SSL=true` when required by the provider. Do not add `.env` files to Git.

Before starting the API, apply the current schema with `npm run migrate` from `bar-inventory-backend`. This applies additive schema migrations for features such as linked Google identities, customer-restricted discounts, customer contact fields, public marketplace listings, CRM lead stages, Meta/WhatsApp lead ingestion, and configurable CRM follow-ups. Run this migration against the deployment's configured database before using these features.

## API project

Import the repository in Vercel with `bar-inventory-backend` as its Root Directory. The API exports its Express application for Vercel and only listens on a port during local development. Set `FRONTEND_URL` to the deployed frontend origin; separate multiple allowed origins with commas.

After deployment, confirm `https://your-api.vercel.app/api/health` returns `status: ok`.

## Frontend project

Import the same repository again with `bar-inventory-system` as its Root Directory. Set `NEXT_PUBLIC_API_URL` to the API deployment origin, for example `https://your-api.vercel.app`, then redeploy. This variable is intentionally public because it contains only the API URL.

The CRM's **Website inquiry form** button generates a public link and iframe embed code for the hosted web app. Website submissions are rate-limited and saved to the selected business CRM with source `Website`. Set `NEXT_PUBLIC_APP_URL` to the deployed frontend origin when generating links from a desktop build; browser use derives the current hosted origin automatically. Public form submissions use the hosted API/database, so they are not synchronized into a standalone desktop installation's local SQLite data.

CRM automatic salesperson assignment uses migration `030-crm-auto-assignment`, applied by `npm run migrate` from `bar-inventory-backend`. Owners and administrators can configure source/city rules and a fallback team. New unassigned inquiries go to the least-loaded active salesperson in the first matching team. In the same CRM settings window, configure the automatic first follow-up for incoming Meta and WhatsApp leads to **In 1 hour** or **In 1 day**; an existing manually scheduled follow-up is preserved.

## Meta Lead Ads

The CRM supports Facebook and Instagram Instant Form leads through the Meta Page `leadgen` webhook. Run `npm run migrate` against the API database before enabling this integration. The API Center is available to business owners and administrators from the sidebar.

In the API Center, save the Meta App ID, Facebook Page ID, App Secret, Page Access Token, Graph API version, and a generated Webhook Verify Token. App secrets and tokens are encrypted at rest using the existing integration encryption key. For Vercel or a multi-instance deployment, configure a stable 64-character hexadecimal `ETIMS_ENCRYPTION_KEY`; do not rely on the generated local key file in an ephemeral deployment.

Set `PUBLIC_API_URL` to the public API origin (for example `https://your-api.vercel.app`) and set `CRON_SECRET` to a strong random value in the API deployment. The API Center displays the callback URL. In Meta Developer Dashboard, configure that URL and verify token, subscribe the app to the Page `leadgen` field, then subscribe the Facebook Page to the app. Complete Meta's required permissions and app review before connecting production Pages. Instagram Instant Forms use the connected Facebook Page's lead webhook.

Webhook notifications are signature-verified and persisted in a retryable database queue before lead retrieval. Vercel uses the scheduled worker in `bar-inventory-backend/vercel.json`; self-hosted APIs poll the queue in-process. Meta external lead IDs are deduplicated. A matching existing CRM lead receives an attribution activity instead of a second lead. New leads use the existing salesperson assignment rules and start in `New lead`.

## WhatsApp Business leads

The API Center also accepts incoming messages from the WhatsApp Business Platform Cloud API. Save the business phone number ID, Meta App Secret and a webhook verify token in its WhatsApp section, enable the integration, then configure the displayed HTTPS callback URL in the Meta Developer App and subscribe the WhatsApp Business Account to the `messages` webhook field. The WhatsApp webhook uses the same stable `ETIMS_ENCRYPTION_KEY` requirement described above.

Inbound messages are signature-verified, queued for retry, and deduplicated by WhatsApp message ID. The first message from a phone number creates a `WhatsApp` CRM lead; later messages from that number are recorded as inbound lead activities. CRM automatic salesperson assignment rules apply when enabled, and the configured one-hour/one-day follow-up is scheduled on new leads. The API Center shows recent webhook processing status and errors. The existing website inquiry form continues to create CRM leads.

## Production check

For M-Pesa, configure each business's Consumer Key, Consumer Secret, shortcode, passkey and sandbox/production mode under Business Settings → M-Pesa. Credentials are encrypted per business with AES-256-GCM and are never returned by the settings API. Set a separate stable 64-character hexadecimal `MPESA_ENCRYPTION_KEY` in the backend deployment secret manager; do not rely on the generated local key file in an ephemeral deployment. Set `MPESA_CALLBACK_URL` to the public HTTPS backend callback URL. The former shared `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY` and `MPESA_ENV` variables are no longer used; businesses without their own enabled configuration cannot initiate payments. Resolve pending payments before changing or removing a business's credentials.

KRA PIN, mode, API URL, device/branch, numbering and product codes are configured under Business Settings → eTIMS; hosted installations also need `ETIMS_ENCRYPTION_KEY` in the backend environment. `node bar-inventory-backend/check-integration-config.js` reports only whether these values are configured, never their contents.

Administrators can use M-Pesa Payments to recover a verified payment whose sale posting was interrupted. This reuses the original receipt and request identifier. KRA jobs with an uncertain response remain blocked until acceptance is reconciled with KRA; an uncertain job must not be blindly resubmitted.

Log in, create a test product, and confirm the browser can call the API without a CORS error. Then run the purchase and sale test cycle before entering live transactions.


## Purchase entry migration

Before deploying this version of the API, run `npm run migrate:purchases` from
`bar-inventory-backend` with the target database environment configured. The
repeatable migration adds SKU/barcode, previous purchase references, purchase
headers and line calculations, and widens line unit costs to four decimal places.
It preserves existing records.

Administrators can open `/purchases` from the left sidebar. Products are scoped
to the selected business location because the existing inventory model stores
each product row at one location. Received purchases update stock immediately;
pending purchases can be approved and received from the purchase list.
Receipt, weighted inventory cost, selling price, stock log and accounting entries
are committed together. The migration creates default purchase mappings when
they are missing: Inventory Asset, Accounts Payable, and Purchase Expense.
Administrators can still change those accounts in Accounting Settings. Tax is
included in the selected asset/expense amount.

Margin uses markup on discounted unit cost: selling price including tax equals
`discounted cost * (1 + margin / 100) * (1 + tax / 100)`. Editing selling price
recalculates the margin; zero-cost lines retain an editable selling price with
a zero reference margin. Quantities are whole units, matching existing stock.
Total Items sums quantities. Subtotals and line tax are rounded to two decimals.

Validation: `npm run test:purchases` in the backend runs eight database integration
tests against connection-local temporary tables, leaving business records untouched.
Run the migration first. `npm run build` in the frontend validates the production app.

## Sales A/R migration

Run `npm run migrate:sales-ar` from `bar-inventory-backend` after the reference
data migration. It creates the shared `sales_documents` structure for quotations,
sales orders, proformas, invoices, POS documents, and credit notes. Line items
are stored in `sales_document_items`, payments in `sales_document_payments`, and
discount rules in `discounts`.

Only invoices and POS documents post to accounting and deduct stock. Quotations,
sales orders, and proformas are non-posting documents that can be converted
forward through `converted_from_id`. Credit notes require `reference_invoice_id`,
restore stock, reduce the customer balance, and cannot credit a product quantity
above the original invoice quantity.
