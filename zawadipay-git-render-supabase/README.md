# ZawadiPay — GitHub + Render + Supabase starter

## 1. Supabase
1. Create a Supabase project.
2. Open SQL Editor and run `supabase/schema.sql`.
3. In Authentication > URL Configuration, add your Render URL to Site URL and Redirect URLs (also add localhost for local development).
4. Copy Project URL and anon/public key from Project Settings > API.

## 2. Configure environment
Copy `.env.example` to `.env` locally and fill in Supabase URL and anon/public key. Use the same values for VITE_*.
Never put the `service_role` key in frontend or Git.

## 3. Run locally
```bash
npm install
npm run dev
```
Vite runs the frontend and the Express API runs on port 10000. For local development, add a Vite proxy or run frontend/API separately; see note below.

## 4. GitHub
```bash
git init
git add .
git commit -m "Start ZawadiPay"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/zawadipay.git
git push -u origin main
```

## 5. Render
Create a Web Service from your GitHub repository.
- Build: `npm install && npm run build`
- Start: `npm start`
- Add environment variables from Render dashboard:
  SUPABASE_URL, SUPABASE_ANON_KEY, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
- Deploy. Add the deployed Render URL to Supabase Auth redirect URLs.

## Current scope
Email/password signup and login, profile saving, read-only ledger balance, transaction list and referral summary. No real-money deposits, withdrawals, referral reward posting or lending yet. Those require trusted server workflows and provider/regulatory approval.
