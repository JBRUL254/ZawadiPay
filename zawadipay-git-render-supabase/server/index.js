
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

const admin = URL && SERVICE_KEY
  ? createClient(URL, SERVICE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    })
  : null;

if (!URL || !KEY) {
  console.warn('Missing Supabase configuration.');
}

if (!admin) {
  console.warn('Missing Supabase service role configuration.');
}

if (!PAYSTACK_SECRET) {
  console.warn('Missing PAYSTACK_SECRET_KEY.');
}

// =====================================
// AUTHENTICATION
// =====================================

function supabaseFor(req) {
  const token = (req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  if (!token || !URL || !KEY) return null;

  return createClient(URL, KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
}

async function auth(req, res, next) {
  try {
    const sb = supabaseFor(req);

    if (!sb) {
      return res.status(401).json({
        error: 'Sign in required.'
      });
    }

    const {
      data: { user },
      error
    } = await sb.auth.getUser();

    if (error || !user) {
      return res.status(401).json({
        error: 'Invalid or expired session.'
      });
    }

    req.sb = sb;
    req.user = user;

    next();
  } catch (error) {
    console.error('Authentication error:', error);

    res.status(500).json({
      error: 'Authentication error.'
    });
  }
}

function requirePaymentConfig(res) {
  if (!admin || !PAYSTACK_SECRET) {
    res.status(503).json({
      error: 'Payment service is not configured.'
    });

    return false;
  }

  return true;
}

// =====================================
// PHONE NUMBER NORMALIZATION
// =====================================

function normalizeKenyanPhone(value) {
  let phone = String(value || '').replace(/[\s()-]/g, '');

  // Accept 07XXXXXXXX, 01XXXXXXXX,
  // 2547XXXXXXXX, 2541XXXXXXXX,
  // +2547XXXXXXXX, +2541XXXXXXXX.

  if (/^0[17]\d{8}$/.test(phone)) {
    phone = '+254' + phone.slice(1);
  } else if (/^254[17]\d{8}$/.test(phone)) {
    phone = '+' + phone;
  } else if (/^\+254[17]\d{8}$/.test(phone)) {
    // Already normalized.
  } else {
    return null;
  }

  return phone;
}

// =====================================
// HEALTH CHECK
// =====================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ZawadiPay API'
  });
});

// =====================================
// PAYSTACK WEBHOOK
// IMPORTANT: RAW BODY BEFORE JSON
// =====================================

app.post(
  '/api/paystack/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    try {
      if (!admin || !PAYSTACK_SECRET || !req.body) {
        return res.sendStatus(400);
      }

      const signature =
        req.get('x-paystack-signature') || '';

      if (!/^[a-f0-9]{128}$/i.test(signature)) {
        return res.sendStatus(401);
      }

      const expectedSignature = crypto
        .createHmac('sha512', PAYSTACK_SECRET)
        .update(req.body)
        .digest();

      const receivedSignature = Buffer.from(
        signature,
        'hex'
      );

      if (
        !crypto.timingSafeEqual(
          expectedSignature,
          receivedSignature
        )
      ) {
        return res.sendStatus(401);
      }

      const event = JSON.parse(
        req.body.toString('utf8')
      );

      if (event.event !== 'charge.success') {
        return res.sendStatus(200);
      }

      const reference = event.data?.reference;

      if (!reference) {
        return res.sendStatus(200);
      }

      // Verify payment directly with Paystack.
      const verifyResponse = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET}`
          }
        }
      );

      const verification = await verifyResponse.json();
      const payment = verification.data;

      if (
        !verifyResponse.ok ||
        !verification.status ||
        payment?.status !== 'success' ||
        payment?.currency !== 'KES' ||
        payment?.reference !== reference
      ) {
        console.error('Payment verification failed:', reference);
        return res.sendStatus(200);
      }

      // Find the pending deposit.
      const {
        data: deposit,
        error: depositError
      } = await admin
        .from('paystack_deposits')
        .select('*')
        .eq('reference', reference)
        .maybeSingle();

      if (depositError) {
        console.error(depositError.message);
        return res.sendStatus(500);
      }

      if (!deposit) {
        console.error('Deposit not found:', reference);
        return res.sendStatus(200);
      }

      // Kenya M-PESA charge amount is in KSh.
      const paidAmount = Number(payment.amount);
      const expectedAmount = Number(deposit.amount_kes);

      if (
        !Number.isFinite(paidAmount) ||
        paidAmount !== expectedAmount
      ) {
        console.error('Payment amount mismatch:', {
          reference,
          paidAmount,
          expectedAmount
        });

        return res.sendStatus(200);
      }

      // Credit the wallet only through the database function.
      const { error: creditError } = await admin.rpc(
        'credit_paystack_deposit',
        {
          p_reference: reference
        }
      );

      if (creditError) {
        console.error(
          'Wallet credit failed:',
          creditError.message
        );

        return res.sendStatus(500);
      }

      return res.sendStatus(200);

    } catch (error) {
      console.error('Webhook error:', error);
      return res.sendStatus(500);
    }
  }
);

// =====================================
// JSON BODY PARSER
// =====================================

app.use(express.json({ limit: '100kb' }));

// =====================================
// PROFILE
// =====================================

app.get('/api/profile', auth, async (req, res) => {
  const { data, error } = await req.sb
    .from('profiles')
    .select('full_name,phone,address,referral_code')
    .eq('id', req.user.id)
    .maybeSingle();

  if (error) {
    return res.status(500).json({
      error: error.message
    });
  }

  if (!data) {
    const code =
      'ZP' +
      req.user.id
        .replace(/-/g, '')
        .slice(0, 8)
        .toUpperCase();

    const {
      data: created,
      error: insertError
    } = await req.sb
      .from('profiles')
      .insert({
        id: req.user.id,
        email: req.user.email,
        referral_code: code
      })
      .select('full_name,phone,address,referral_code')
      .single();

    if (insertError) {
      return res.status(500).json({
        error: insertError.message
      });
    }

    return res.json({
      profile: created
    });
  }

  res.json({
    profile: data
  });
});

app.put('/api/profile', auth, async (req, res) => {
  const full_name = String(
    req.body.full_name || ''
  ).trim();

  const phone = String(
    req.body.phone || ''
  ).trim();

  const address = String(
    req.body.address || ''
  ).trim();

  if (full_name.length < 2) {
    return res.status(400).json({
      error: 'Enter your full legal name.'
    });
  }

  if (
    full_name.length > 120 ||
    phone.length > 30 ||
    address.length > 300
  ) {
    return res.status(400).json({
      error: 'Profile field too long.'
    });
  }

  const { data, error } = await req.sb
    .from('profiles')
    .upsert({
      id: req.user.id,
      email: req.user.email,
      full_name,
      phone,
      address
    }, {
      onConflict: 'id'
    })
    .select('full_name,phone,address,referral_code')
    .single();

  if (error) {
    return res.status(500).json({
      error: error.message
    });
  }

  res.json({
    profile: data
  });
});

// =====================================
// WALLET
// =====================================

app.get('/api/wallet', auth, async (req, res) => {
  const { data, error } = await req.sb
    .from('wallet_ledger')
    .select('amount_kes')
    .eq('user_id', req.user.id)
    .eq('status', 'posted');

  if (error) {
    return res.status(500).json({
      error: error.message
    });
  }

  const balance = (data || []).reduce(
    (sum, row) =>
      sum + Number(row.amount_kes || 0),
    0
  );

  res.json({
    balance: Number(balance.toFixed(2))
  });
});

// =====================================
// TRANSACTIONS
// =====================================

app.get('/api/transactions', auth, async (req, res) => {
  const { data, error } = await req.sb
    .from('wallet_ledger')
    .select('id,entry_type,amount_kes,status,created_at')
    .eq('user_id', req.user.id)
    .order('created_at', {
      ascending: false
    })
    .limit(100);

  if (error) {
    return res.status(500).json({
      error: error.message
    });
  }

  res.json({
    transactions: data || []
  });
});

// =====================================
// START M-PESA DEPOSIT
// =====================================

app.post('/api/paystack/deposit', auth, async (req, res) => {
  if (!requirePaymentConfig(res)) return;

  try {
    const amount = Number(req.body.amount);

    const phone = normalizeKenyanPhone(
      req.body.phone
    );

    // Amount must be a whole number of KSh.
    if (
      !Number.isSafeInteger(amount) ||
      amount < 50 ||
      amount > 100000
    ) {
      return res.status(400).json({
        error: 'Enter a whole-number deposit between KSh 50 and KSh 100,000.'
      });
    }

    if (!phone) {
      return res.status(400).json({
        error: 'Invalid Kenyan phone number. Use 07XXXXXXXX, 01XXXXXXXX or +254XXXXXXXXX.'
      });
    }

    if (!req.user.email) {
      return res.status(400).json({
        error: 'Your account must have an email address before making a deposit.'
      });
    }

    const reference =
      'ZP-' + crypto.randomUUID();

    // Save pending deposit first.
    const { error: insertError } = await admin
      .from('paystack_deposits')
      .insert({
        reference,
        user_id: req.user.id,
        amount_kes: amount,
        phone,
        status: 'pending'
      });

    if (insertError) {
      console.error(
        'Deposit record error:',
        insertError.message
      );

      return res.status(500).json({
        error: 'Could not create deposit.'
      });
    }

    // Paystack Kenya M-PESA STK Push.
    const response = await fetch(
      'https://api.paystack.co/charge',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: amount,
          email: req.user.email,
          currency: 'KES',
          reference,
          mobile_money: {
            phone,
            provider: 'mpesa'
          }
        })
      }
    );

    const result = await response.json();

    if (!response.ok || !result.status) {
      await admin
        .from('paystack_deposits')
        .update({
          status: 'failed',
          paystack_status: 'failed'
        })
        .eq('reference', reference);

      console.error(
        'Paystack charge error:',
        result
      );

      return res.status(400).json({
        error:
          result.message ||
          'Paystack could not start the M-PESA payment.'
      });
    }

    await admin
      .from('paystack_deposits')
      .update({
        paystack_status:
          result.data?.status || 'pending'
      })
      .eq('reference', reference);

    res.json({
      message:
        result.data?.display_text ||
        'Check your phone for the M-PESA payment prompt.',
      reference,
      status:
        result.data?.status || 'pending'
    });

  } catch (error) {
    console.error('Deposit error:', error);

    res.status(500).json({
      error: 'Could not initiate deposit.'
    });
  }
});

// =====================================
// CHECK DEPOSIT STATUS
// =====================================

app.get(
  '/api/paystack/deposit/:reference',
  auth,
  async (req, res) => {
    if (!requirePaymentConfig(res)) return;

    try {
      const {
        data: deposit,
        error
      } = await admin
        .from('paystack_deposits')
        .select('reference,amount_kes,status,created_at')
        .eq('reference', req.params.reference)
        .eq('user_id', req.user.id)
        .maybeSingle();

      if (error || !deposit) {
        return res.status(404).json({
          error: 'Deposit not found.'
        });
      }

      if (deposit.status === 'success') {
        return res.json({
          status: 'success',
          deposit
        });
      }

      // Allow time for the customer to approve STK.
      const age =
        Date.now() -
        new Date(deposit.created_at).getTime();

      if (age < 10000) {
        return res.json({
          status: 'pending',
          deposit
        });
      }

      // Verify directly with Paystack.
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(deposit.reference)}`,
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET}`
          }
        }
      );

      const result = await response.json();
      const payment = result.data;

      if (
        response.ok &&
        result.status &&
        payment?.status === 'success' &&
        payment.currency === 'KES' &&
        payment.reference === deposit.reference
      ) {
        const paidAmount = Number(payment.amount);
        const expectedAmount =
          Number(deposit.amount_kes);

        if (paidAmount !== expectedAmount) {
          return res.status(400).json({
            error: 'Payment amount mismatch.'
          });
        }

        const { error: creditError } =
          await admin.rpc(
            'credit_paystack_deposit',
            {
              p_reference: deposit.reference
            }
          );

        if (creditError) {
          console.error(
            'Wallet credit failed:',
            creditError.message
          );

          return res.status(500).json({
            error: 'Wallet credit failed.'
          });
        }

        return res.json({
          status: 'success',
          deposit
        });
      }

      res.json({
        status: payment?.status || 'pending',
        deposit
      });

    } catch (error) {
      console.error(
        'Deposit verification error:',
        error
      );

      res.status(500).json({
        error: 'Could not verify payment.'
      });
    }
  }
);

// =====================================
// REFERRALS
// =====================================

app.get('/api/referrals', auth, async (req, res) => {
  const {
    data: profile,
    error
  } = await req.sb
    .from('profiles')
    .select('referral_code')
    .eq('id', req.user.id)
    .maybeSingle();

  if (error) {
    return res.status(500).json({
      error: error.message
    });
  }

  const {
    data: rows,
    error: refError
  } = await req.sb
    .from('referrals')
    .select('status,reward_kes')
    .eq('referrer_id', req.user.id);

  if (refError) {
    return res.status(500).json({
      error: refError.message
    });
  }

  const qualified = (rows || []).filter(
    row => row.status === 'qualified'
  );

  res.json({
    code: profile?.referral_code || '',
    count: qualified.length,
    earned: qualified.reduce(
      (sum, row) =>
        sum + Number(row.reward_kes || 100),
      0
    )
  });
});

// =====================================
// API FALLBACK
// =====================================

app.use('/api/*', (_req, res) => {
  res.status(404).json({
    error: 'API route not found.'
  });
});

// =====================================
// FRONTEND
// =====================================

const __dirname = path.dirname(
  fileURLToPath(import.meta.url)
);

const dist = path.join(__dirname, '..', 'dist');

app.use(express.static(dist));

app.get('*', (_req, res) => {
  res.sendFile(
    path.join(dist, 'index.html')
  );
});

// =====================================
// START SERVER
// =====================================

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ZawadiPay running on port ${PORT}`);
});
