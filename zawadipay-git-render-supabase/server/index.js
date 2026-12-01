
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const app = express();
app.use(cors());

const PORT = process.env.PORT || 10000;
const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;
const WEBHOOK_SECRET = process.env.PAYSTACK_WEBHOOK_SECRET;

if (!URL || !KEY) console.warn('Missing Supabase configuration.');
if (!SERVICE_KEY) console.warn('Missing SUPABASE_SERVICE_ROLE_KEY.');
if (!PAYSTACK_SECRET) console.warn('Missing PAYSTACK_SECRET_KEY.');

const admin = SERVICE_KEY
  ? createClient(URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

function supabaseFor(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;

  return createClient(URL, KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

async function auth(req, res, next) {
  try {
    const sb = supabaseFor(req);
    if (!sb) return res.status(401).json({ error: 'Sign in required' });

    const { data: { user }, error } = await sb.auth.getUser();

    if (error || !user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.sb = sb;
    req.user = user;
    next();
  } catch {
    res.status(500).json({ error: 'Authentication error' });
  }
}

function requirePaymentConfig(res) {
  if (!admin || !PAYSTACK_SECRET) {
    res.status(503).json({ error: 'Payment service is not configured.' });
    return false;
  }
  return true;
}

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, service: 'ZawadiPay API' })
);

// PAYSTACK WEBHOOK: raw body must be read before express.json().
app.post(
  '/api/paystack/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    try {
      if (!admin || !req.body) return res.sendStatus(400);

      const rawBody = req.body;
      const signature = req.get('Paystack-Signature') || '';
      let valid = false;

      // Current Paystack signing-secret format.
      if (WEBHOOK_SECRET && signature.startsWith('t=')) {
        const parts = signature.split(',');
        const timestamp = parts.find(x => x.startsWith('t='))?.slice(2);
        const signatures = parts
          .filter(x => x.startsWith('v1='))
          .map(x => x.slice(3).split(':').pop());

        const age = Math.abs(Date.now() / 1000 - Number(timestamp));

        if (timestamp && Number.isFinite(age) && age <= 300) {
          const expected = crypto
            .createHmac('sha512', WEBHOOK_SECRET)
            .update(`${timestamp}.`)
            .update(rawBody)
            .digest('hex');

          valid = signatures.some(s =>
            /^[a-f0-9]{128}$/i.test(s) &&
            crypto.timingSafeEqual(
              Buffer.from(expected, 'hex'),
              Buffer.from(s, 'hex')
            )
          );
        }
      }

      // Legacy Paystack signature support.
      if (!valid && PAYSTACK_SECRET) {
        const legacy = req.get('x-paystack-signature') || '';
        if (/^[a-f0-9]{128}$/i.test(legacy)) {
          const expected = crypto
            .createHmac('sha512', PAYSTACK_SECRET)
            .update(rawBody)
            .digest();

          valid = crypto.timingSafeEqual(
            expected,
            Buffer.from(legacy, 'hex')
          );
        }
      }

      if (!valid) return res.sendStatus(401);

      const event = JSON.parse(rawBody.toString('utf8'));

      if (event.event !== 'charge.success') {
        return res.sendStatus(200);
      }

      const reference = event.data?.reference;
      if (!reference) return res.sendStatus(200);

      // Verify the transaction directly with Paystack.
      const verifyResponse = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` }
        }
      );

      const verification = await verifyResponse.json();
      const payment = verification.data;

      if (
        !verification.status ||
        payment?.status !== 'success' ||
        payment?.currency !== 'KES' ||
        payment?.reference !== reference
      ) {
        return res.sendStatus(200);
      }

      const { data: deposit, error: depositError } = await admin
        .from('paystack_deposits')
        .select('*')
        .eq('reference', reference)
        .single();

      if (depositError || !deposit) return res.sendStatus(200);

      // Paystack transaction amounts may be expressed in subunits.
      const paidAmount = Number(payment.amount);
      const expectedAmount = Number(deposit.amount_kes);

      if (
        paidAmount !== expectedAmount &&
        paidAmount !== expectedAmount * 100
      ) {
        console.error('Paystack amount mismatch:', reference);
        return res.sendStatus(200);
      }

      const { error: creditError } = await admin.rpc(
        'credit_paystack_deposit',
        { p_reference: reference }
      );

      if (creditError) {
        console.error('Wallet credit failed:', creditError.message);
        return res.sendStatus(500);
      }

      return res.sendStatus(200);
    } catch (error) {
      console.error('Paystack webhook error:', error);
      return res.sendStatus(500);
    }
  }
);

app.use(express.json({ limit: '100kb' }));

// PROFILE
app.get('/api/profile', auth, async (req, res) => {
  const { data, error } = await req.sb
    .from('profiles')
    .select('full_name,phone,address,referral_code')
    .eq('id', req.user.id)
    .maybeSingle();

  if (error) return res.status(500).json({ error: error.message });

  if (!data) {
    const code = 'ZP' + req.user.id.replace(/-/g, '').slice(0, 8).toUpperCase();

    const { data: created, error: insertError } = await req.sb
      .from('profiles')
      .insert({
        id: req.user.id,
        email: req.user.email,
        referral_code: code
      })
      .select('full_name,phone,address,referral_code')
      .single();

    if (insertError) return res.status(500).json({ error: insertError.message });
    return res.json({ profile: created });
  }

  res.json({ profile: data });
});

app.put('/api/profile', auth, async (req, res) => {
  const full_name = String(req.body.full_name || '').trim();
  const phone = String(req.body.phone || '').trim();
  const address = String(req.body.address || '').trim();

  if (full_name.length < 2) {
    return res.status(400).json({ error: 'Enter your full legal name' });
  }

  if (full_name.length > 120 || phone.length > 30 || address.length > 300) {
    return res.status(400).json({ error: 'Profile field too long' });
  }

  const { data, error } = await req.sb
    .from('profiles')
    .upsert({
      id: req.user.id,
      email: req.user.email,
      full_name,
      phone,
      address
    }, { onConflict: 'id' })
    .select('full_name,phone,address,referral_code')
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json({ profile: data });
});

// WALLET
app.get('/api/wallet', auth, async (req, res) => {
  const { data, error } = await req.sb
    .from('wallet_ledger')
    .select('amount_kes')
    .eq('user_id', req.user.id)
    .eq('status', 'posted');

  if (error) return res.status(500).json({ error: error.message });

  const balance = (data || []).reduce(
    (sum, row) => sum + Number(row.amount_kes || 0),
    0
  );

  res.json({ balance: Number(balance.toFixed(2)) });
});

app.get('/api/transactions', auth, async (req, res) => {
  const { data, error } = await req.sb
    .from('wallet_ledger')
    .select('id,entry_type,amount_kes,status,created_at')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ transactions: data || [] });
});

// START M-PESA STK PUSH
app.post('/api/paystack/deposit', auth, async (req, res) => {
  if (!requirePaymentConfig(res)) return;

  try {
    const amount = Number(req.body.amount);
    const phone = String(req.body.phone || '').replace(/[\s-]/g, '');

    if (!Number.isFinite(amount) || amount < 50 || amount > 100000) {
      return res.status(400).json({
        error: 'Deposit must be between KSh 50 and KSh 100,000.'
      });
    }

    if (!/^(\+?254|0)7\d{8}$/.test(phone)) {
      return res.status(400).json({
        error: 'Enter a valid Kenyan mobile number.'
      });
    }

    const normalizedPhone = phone.startsWith('+')
      ? phone.slice(1)
      : phone.startsWith('0')
        ? '254' + phone.slice(1)
        : phone;

    const reference = 'ZP-' + crypto.randomUUID();

    // Save pending deposit before calling Paystack.
    const { error: insertError } = await admin
      .from('paystack_deposits')
      .insert({
        reference,
        user_id: req.user.id,
        amount_kes: amount,
        phone: normalizedPhone,
        status: 'pending'
      });

    if (insertError) {
      console.error(insertError.message);
      return res.status(500).json({ error: 'Could not create deposit.' });
    }

    const response = await fetch('https://api.paystack.co/charge', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount,
        email: req.user.email,
        currency: 'KES',
        reference,
        mobile_money: {
          phone: normalizedPhone,
          provider: 'mpesa'
        }
      })
    });

    const result = await response.json();

    if (!response.ok || !result.status) {
      await admin
        .from('paystack_deposits')
        .update({ status: 'failed' })
        .eq('reference', reference);

      return res.status(400).json({
        error: result.message || 'Paystack could not start the payment.'
      });
    }

    await admin
      .from('paystack_deposits')
      .update({ paystack_status: result.data?.status || 'pending' })
      .eq('reference', reference);

    res.json({
      message: result.data?.display_text || 'Check your phone for the M-PESA prompt.',
      reference,
      status: result.data?.status || 'pending'
    });
  } catch (error) {
    console.error('Deposit error:', error);
    res.status(500).json({ error: 'Could not initiate deposit.' });
  }
});

// CHECK DEPOSIT STATUS
app.get('/api/paystack/deposit/:reference', auth, async (req, res) => {
  if (!requirePaymentConfig(res)) return;

  try {
    const { data: deposit, error } = await admin
      .from('paystack_deposits')
      .select('reference,amount_kes,status,created_at')
      .eq('reference', req.params.reference)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (error || !deposit) {
      return res.status(404).json({ error: 'Deposit not found.' });
    }

    // If webhook has already credited it, report success.
    if (deposit.status === 'success') {
      return res.json({ status: 'success', deposit });
    }

    // Verify with Paystack instead of trusting the browser.
    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(deposit.reference)}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
    );

    const result = await response.json();
    const payment = result.data;

    if (
      result.status &&
      payment?.status === 'success' &&
      payment.currency === 'KES' &&
      payment.reference === deposit.reference
    ) {
      const paidAmount = Number(payment.amount);
      const expected = Number(deposit.amount_kes);

      if (paidAmount !== expected && paidAmount !== expected * 100) {
        return res.status(400).json({ error: 'Payment amount mismatch.' });
      }

      const { error: creditError } = await admin.rpc(
        'credit_paystack_deposit',
        { p_reference: deposit.reference }
      );

      if (creditError) {
        return res.status(500).json({ error: 'Wallet credit failed.' });
      }

      return res.json({ status: 'success', deposit });
    }

    res.json({
      status: payment?.status || 'pending',
      deposit
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not verify payment.' });
  }
});

// REFERRALS
app.get('/api/referrals', auth, async (req, res) => {
  const { data: profile, error } = await req.sb
    .from('profiles')
    .select('referral_code')
    .eq('id', req.user.id)
    .maybeSingle();

  if (error) return res.status(500).json({ error: error.message });

  const { data: rows, error: refError } = await req.sb
    .from('referrals')
    .select('status,reward_kes')
    .eq('referrer_id', req.user.id);

  if (refError) return res.status(500).json({ error: refError.message });

  const qualified = (rows || []).filter(x => x.status === 'qualified');

  res.json({
    code: profile?.referral_code || '',
    count: qualified.length,
    earned: qualified.reduce((s, x) => s + Number(x.reward_kes || 100), 0)
  });
});

app.use('/api/*', (_req, res) =>
  res.status(404).json({ error: 'API route not found' })
);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, '..', 'dist');

app.use(express.static(dist));
app.get('*', (req, res) =>
  res.sendFile(path.join(dist, 'index.html'))
);

app.listen(PORT, '0.0.0.0', () =>
  console.log(`ZawadiPay running on ${PORT}`)
);
