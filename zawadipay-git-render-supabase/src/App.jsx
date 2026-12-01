
import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  Wallet, Home, ArrowDownToLine, ArrowUpFromLine, Gift,
  History, UserRound, LogOut, Eye, EyeOff, Plus,
  Smartphone, CreditCard, FileText, Send, ChevronRight,
  Menu, X, Bell, ShieldCheck, Copy, Share2
} from 'lucide-react';

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

const fmt = n => new Intl.NumberFormat('en-KE', {
  style: 'currency',
  currency: 'KES'
}).format(Number(n || 0));

const nav = [
  ['Dashboard', Home],
  ['Deposit', ArrowDownToLine],
  ['Withdraw', ArrowUpFromLine],
  ['Referrals', Gift],
  ['Transactions', History],
  ['My profile', UserRound]
];

export default function App() {
  const [session, setSession] = useState(null);
  const [page, setPage] = useState('Dashboard');

  const [profile, setProfile] = useState({
    full_name: '',
    phone: '',
    address: ''
  });

  const [balance, setBalance] = useState(0);
  const [tx, setTx] = useState([]);

  const [ref, setRef] = useState({
    code: '',
    count: 0,
    earned: 0
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState('signin');

  // Capture referral code from shared referral URL.
  const [signupReferralCode, setSignupReferralCode] = useState(() => {
    return (
      new URLSearchParams(window.location.search)
        .get('ref')?.trim().toUpperCase() || ''
    );
  });

  const [amount, setAmount] = useState('');
  const [pin, setPin] = useState('');

  const [depositPhone, setDepositPhone] = useState('');
  const [depositReference, setDepositReference] = useState('');

  const [show, setShow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [menu, setMenu] = useState(false);

  // Referral sharing link.
  const referralLink = ref.code
    ? `${window.location.origin}/?ref=${encodeURIComponent(ref.code)}`
    : '';

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session) loadData();
  }, [session]);

  async function api(path, opts = {}) {
    const {
      data: { session: s }
    } = await supabase.auth.getSession();

    const response = await fetch('/api' + path, {
      ...opts,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + (s?.access_token || ''),
        ...opts.headers
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Request failed');
    }

    return result;
  }

  async function loadData() {
    try {
      const [p, w, t, r] = await Promise.all([
        api('/profile'),
        api('/wallet'),
        api('/transactions'),
        api('/referrals')
      ]);

      setProfile(p.profile || {
        full_name: '',
        phone: '',
        address: ''
      });

      setBalance(w.balance || 0);
      setTx(t.transactions || []);
      setRef(r);

    } catch (error) {
      setNotice(error.message);
    }
  }

  // SIGN IN / SIGN UP
  async function authenticate(e) {
    e.preventDefault();
    setBusy(true);
    setNotice('');

    try {
      if (authMode === 'signup') {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              referral_code: signupReferralCode || null
            }
          }
        });

        if (error) throw error;

        setNotice(
          'Account created. Check your email to verify your address, then sign in.'
        );

      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password
        });

        if (error) throw error;
      }

    } catch (error) {
      setNotice(error.message);

    } finally {
      setBusy(false);
    }
  }

  // COPY REFERRAL LINK
  async function copyReferralLink() {
    if (!referralLink) {
      setNotice('Your referral link is not available yet.');
      return;
    }

    try {
      await navigator.clipboard.writeText(referralLink);
      setNotice('Referral link copied. Share it with your friends!');

    } catch {
      setNotice('Could not copy automatically. Please copy the link manually.');
    }
  }

  // SHARE REFERRAL LINK
  async function shareReferralLink() {
    if (!referralLink) return;

    const shareData = {
      title: 'Join ZawadiPay',
      text: 'Join ZawadiPay using my referral link. You can earn rewards when you qualify!',
      url: referralLink
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await copyReferralLink();
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        setNotice('Unable to share referral link.');
      }
    }
  }

  // SAVE PROFILE
  async function saveProfile(e) {
    e.preventDefault();
    setBusy(true);

    try {
      await api('/profile', {
        method: 'PUT',
        body: JSON.stringify(profile)
      });

      setNotice('Profile saved.');

    } catch (error) {
      setNotice(error.message);

    } finally {
      setBusy(false);
    }
  }

  // PAYSTACK M-PESA DEPOSIT
  async function requestDeposit() {
    const depositAmount = Number(amount);
    const cleanPhone = depositPhone.replace(/[\s()-]/g, '');

    if (
      !Number.isSafeInteger(depositAmount) ||
      depositAmount < 50 ||
      depositAmount > 100000
    ) {
      setNotice(
        'Minimum deposit is KSh 50. Maximum deposit is KSh 100,000. Enter a whole number.'
      );
      return;
    }

    if (!/^(\+?254|0)[17]\d{8}$/.test(cleanPhone)) {
      setNotice(
        'Enter a valid Kenyan M-PESA number, e.g. 0712345678 or 0112345678.'
      );
      return;
    }

    if (depositReference) {
      setNotice(
        'Please check your existing deposit before starting another.'
      );
      return;
    }

    setBusy(true);
    setNotice('');

    try {
      const result = await api('/paystack/deposit', {
        method: 'POST',
        body: JSON.stringify({
          amount: depositAmount,
          phone: cleanPhone
        })
      });

      setDepositReference(result.reference);

      setNotice(
        result.message ||
        'Payment request sent. Check your phone for the M-PESA prompt.'
      );

    } catch (error) {
      setNotice(error.message);

    } finally {
      setBusy(false);
    }
  }

  // CHECK PAYMENT STATUS
  async function checkDepositStatus() {
    if (!depositReference) {
      setNotice('No pending deposit found.');
      return;
    }

    setBusy(true);

    try {
      const result = await api(
        '/paystack/deposit/' + encodeURIComponent(depositReference)
      );

      if (result.status === 'success') {
        setNotice('Payment successful! Your wallet has been credited.');

        setDepositReference('');
        setAmount('');

        await loadData();

      } else if (
        result.status === 'failed' ||
        result.status === 'abandoned'
      ) {
        setNotice('Payment failed or expired. You can start a new deposit.');
        setDepositReference('');

      } else {
        setNotice(
          'Payment is still pending. Check your M-PESA phone and try again.'
        );
      }

    } catch (error) {
      setNotice(error.message);

    } finally {
      setBusy(false);
    }
  }

  // WITHDRAWAL PLACEHOLDER
  async function requestWithdrawal() {
    if (
      !Number.isFinite(Number(amount)) ||
      Number(amount) <= 0 ||
      pin.length < 4
    ) {
      setNotice('Enter a valid amount and authorization PIN.');
      return;
    }

    setNotice(
      'Withdrawal payout is not enabled yet. No money was transferred.'
    );
  }

  // SIGN OUT
  async function signout() {
    await supabase.auth.signOut();
    setSession(null);
  }

  // AUTHENTICATION SCREEN
  if (!session) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">

          <div className="brand">
            <span className="brand-mark">Z</span>
            Zawadi<span className="brand-pay">Pay</span>
          </div>

          <h1>
            {authMode === 'signup'
              ? 'Create your account'
              : 'Welcome back'}
          </h1>

          <p className="muted">
            Your money. Your growth.
          </p>

          {notice && (
            <div className="notice">{notice}</div>
          )}

          <form onSubmit={authenticate}>
            <label>Email address</label>

            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
            />

            <label>Password</label>

            <input
              type="password"
              minLength="8"
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />

            {authMode === 'signup' && (
              <>
                <label>Referral code (optional)</label>

                <input
                  value={signupReferralCode}
                  onChange={e =>
                    setSignupReferralCode(
                      e.target.value.toUpperCase().trim()
                    )
                  }
                  placeholder="Enter referral code"
                />

                {signupReferralCode && (
                  <small className="muted">
                    Referral code applied: {signupReferralCode}
                  </small>
                )}
              </>
            )}

            <button className="primary full" disabled={busy}>
              {busy
                ? 'Please wait…'
                : authMode === 'signup'
                  ? 'Create account'
                  : 'Sign in'}
            </button>
          </form>

          <p className="switch">
            {authMode === 'signup'
              ? 'Already have an account?'
              : 'New to ZawadiPay?'}{' '}

            <button
              onClick={() => {
                setAuthMode(
                  authMode === 'signup' ? 'signin' : 'signup'
                );
                setNotice('');
              }}
            >
              {authMode === 'signup' ? 'Sign in' : 'Create account'}
            </button>
          </p>

          <small className="disclaimer">
            Use test accounts only until payments and compliance are configured.
          </small>

        </div>
      </div>
    );
  }

  // MAIN APPLICATION
  return (
    <div className="layout">

      <aside className={'sidebar ' + (menu ? 'open' : '')}>

        <div className="brand">
          <span className="brand-mark">Z</span>
          Zawadi<span className="brand-pay">Pay</span>

          <button className="close" onClick={() => setMenu(false)}>
            <X />
          </button>
        </div>

        <small className="side-label">YOUR WALLET</small>

        {nav.map(([name, Icon]) => (
          <button
            className={'nav ' + (page === name ? 'active' : '')}
            onClick={() => {
              setPage(name);
              setMenu(false);
              setNotice('');
            }}
            key={name}
          >
            <Icon size={18} />
            {name}
          </button>
        ))}

        <div className="side-foot">
          <ShieldCheck size={17} />
          Protected account

          <button onClick={signout}>
            <LogOut size={16} />
            Sign out
          </button>
        </div>

      </aside>

      {menu && (
        <div className="scrim" onClick={() => setMenu(false)} />
      )}

      <main className="main">

        <header>
          <button className="hamb" onClick={() => setMenu(true)}>
            <Menu />
          </button>

          <span>
            Wallet / <b>{page}</b>
          </span>

          <Bell size={19} />
        </header>

        <div className="content">

          <div className="welcome">
            <div>
              <small>ZAWADIPAY WALLET</small>

              <h1>
                {page === 'Dashboard' ? 'Welcome back' : page}
              </h1>

              <p className="muted">
                Manage your wallet securely.
              </p>
            </div>

            <span className="tag">● Live account</span>
          </div>

          {notice && (
            <div className="notice">
              {notice}
              <button onClick={() => setNotice('')}>×</button>
            </div>
          )}

          {/* DASHBOARD */}
          {page === 'Dashboard' && (
            <>
              <section className="hero">
                <small>WALLET BALANCE (KES)</small>

                <div className="balance">
                  {show ? fmt(balance) : '••••••'}

                  <button onClick={() => setShow(!show)}>
                    {show ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                </div>

                <div className="hero-bottom">
                  Available balance

                  <button onClick={() => setPage('Deposit')}>
                    <Plus size={16} />
                    Deposit
                  </button>
                </div>
              </section>

              <section className="panel">
                <h2>Quick actions</h2>

                <div className="actions">
                  {[
                    [Smartphone, 'Lipa na M-PESA', 'Deposit'],
                    [CreditCard, 'Pay wallet', 'Deposit'],
                    [Send, 'Send money', 'Withdraw'],
                    [Gift, 'Referrals', 'Referrals'],
                    [FileText, 'Statement', 'Transactions'],
                    [History, 'Transactions', 'Transactions']
                  ].map(([Icon, name, target]) => (
                    <button onClick={() => setPage(target)} key={name}>
                      <span><Icon /></span>
                      {name}
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="head">
                  <h2>Recent transactions</h2>

                  <button
                    className="link"
                    onClick={() => setPage('Transactions')}
                  >
                    View all
                  </button>
                </div>

                {tx.slice(0, 5).map(t => (
                  <Tx key={t.id} t={t} />
                ))}

                {!tx.length && (
                  <p className="muted">
                    Your transactions will appear here.
                  </p>
                )}
              </section>
            </>
          )}

          {/* PROFILE */}
          {page === 'My profile' && (
            <section className="panel form">
              <h2>Profile details</h2>

              <p className="muted">
                Enter your full name as it appears on your ID.
              </p>

              <form onSubmit={saveProfile}>
                <label>Full name</label>

                <input
                  required
                  value={profile.full_name || ''}
                  onChange={e =>
                    setProfile({
                      ...profile,
                      full_name: e.target.value
                    })
                  }
                />

                <label>Phone number</label>

                <input
                  value={profile.phone || ''}
                  onChange={e =>
                    setProfile({
                      ...profile,
                      phone: e.target.value
                    })
                  }
                  placeholder="+254…"
                />

                <label>Residential address</label>

                <textarea
                  value={profile.address || ''}
                  onChange={e =>
                    setProfile({
                      ...profile,
                      address: e.target.value
                    })
                  }
                />

                <button className="primary full" disabled={busy}>
                  Save profile
                </button>
              </form>
            </section>
          )}

          {/* DEPOSIT */}
          {page === 'Deposit' && (
            <section className="panel form">
              <h2>Deposit funds</h2>

              <p className="muted">
                Deposit directly from your M-PESA account.
                Minimum deposit KSh 50.
              </p>

              {!depositReference ? (
                <>
                  <label>Amount (KES)</label>

                  <input
                    type="number"
                    min="50"
                    max="100000"
                    step="1"
                    required
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    placeholder="Minimum KSh 50"
                    disabled={busy}
                  />

                  <small className="muted">
                    Minimum: KSh 50. Maximum: KSh 100,000.
                  </small>

                  <label>M-PESA phone number</label>

                  <input
                    type="tel"
                    required
                    value={depositPhone}
                    onChange={e => setDepositPhone(e.target.value)}
                    placeholder="0712345678"
                    disabled={busy}
                  />

                  <button
                    className="primary full"
                    onClick={requestDeposit}
                    disabled={busy}
                  >
                    {busy ? 'Processing…' : 'Pay with M-PESA'}
                    <ChevronRight />
                  </button>
                </>
              ) : (
                <>
                  <div className="notice">
                    <b>Payment initiated</b>
                    <br />
                    Reference: {depositReference}
                    <br />
                    Check your phone and authorize the M-PESA payment.
                  </div>

                  <button
                    className="primary full"
                    onClick={checkDepositStatus}
                    disabled={busy}
                  >
                    {busy ? 'Checking…' : 'Check payment status'}
                  </button>

                  <button
                    className="secondary full"
                    disabled={busy}
                    onClick={() => {
                      setNotice(
                        'Please check the existing payment before starting another deposit.'
                      );
                    }}
                  >
                    Keep current deposit
                  </button>
                </>
              )}
            </section>
          )}

          {/* WITHDRAWALS */}
          {page === 'Withdraw' && (
            <section className="panel form">
              <h2>Withdraw funds</h2>

              <p className="muted">
                Available balance: {fmt(balance)}
              </p>

              <label>Amount (KES)</label>

              <input
                type="number"
                min="1"
                value={amount}
                onChange={e => setAmount(e.target.value)}
              />

              <label>Authorization PIN</label>

              <input
                type="password"
                maxLength="6"
                value={pin}
                onChange={e =>
                  setPin(e.target.value.replace(/\D/g, ''))
                }
                placeholder="PIN"
              />

              <button className="primary full" onClick={requestWithdrawal}>
                Request withdrawal
              </button>
            </section>
          )}

          {/* REFERRALS */}
          {page === 'Referrals' && (
            <section className="panel form">
              <h2>Referral rewards</h2>

              <div className="stats">
                <div>
                  <small>Qualified referrals</small>
                  <b>{ref.count || 0} / 10</b>
                </div>

                <div>
                  <small>Referral rewards</small>
                  <b>{fmt(ref.earned || 0)}</b>
                </div>
              </div>

              <label>Your referral code</label>

              <input
                readOnly
                value={ref.code || 'Loading…'}
              />

              <label>Your referral link</label>

              <input
                readOnly
                value={referralLink || 'Loading referral link…'}
              />

              <button
                type="button"
                className="primary full"
                onClick={copyReferralLink}
                disabled={!referralLink}
              >
                <Copy size={17} />
                Copy referral link
              </button>

              <button
                type="button"
                className="secondary full"
                onClick={shareReferralLink}
                disabled={!referralLink}
              >
                <Share2 size={17} />
                Share referral link
              </button>

              <p className="muted">
                Invite friends to ZawadiPay. You earn KSh 100
                when a referred user makes their first successful
                deposit of at least KSh 50 and qualifies.
              </p>

              <p className="muted">
                Each invited user can qualify only once.
                Self-referrals and duplicate rewards are not allowed.
              </p>
            </section>
          )}

          {/* TRANSACTIONS */}
          {page === 'Transactions' && (
            <section className="panel">
              <h2>Transaction history</h2>

              {tx.map(t => (
                <Tx key={t.id} t={t} />
              ))}

              {!tx.length && (
                <p className="muted">No transactions yet.</p>
              )}
            </section>
          )}

          <footer>
            © ZawadiPay · Secure wallet service concept
          </footer>

        </div>
      </main>
    </div>
  );
}

// TRANSACTION ROW
function Tx({ t }) {
  return (
    <div className="tx">
      <span className="tx-icon">
        <History size={17} />
      </span>

      <div>
        <b>{t.type || t.entry_type || 'Transaction'}</b>
        <small>{new Date(t.created_at).toLocaleString()}</small>
      </div>

      <strong>
        {fmt(t.amount_kes || t.amount || 0)}
      </strong>
    </div>
  );
}
