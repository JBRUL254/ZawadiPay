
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
  ['Lipa na M-PESA', Smartphone],
  ['Pay wallet', CreditCard],
  ['Send money', Send],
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

  const [security, setSecurity] = useState({
    hasPin: false,
    lockedUntil: null,
    pinAttempts: 0
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState('signin');

  const [signupReferralCode, setSignupReferralCode] = useState(() => {
    return (
      new URLSearchParams(window.location.search)
        .get('ref')?.trim().toUpperCase() || ''
    );
  });

  const [amount, setAmount] = useState('');
  const [pin, setPin] = useState('');
  const [withdrawPhone, setWithdrawPhone] = useState('');

  const [setupPin, setSetupPin] = useState('');
  const [confirmSetupPin, setConfirmSetupPin] = useState('');

  const [resetPassword, setResetPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [showReset, setShowReset] = useState(false);

  const [withdrawalReference, setWithdrawalReference] = useState('');
  const [withdrawalStatus, setWithdrawalStatus] = useState('');

  const [depositPhone, setDepositPhone] = useState('');
  const [depositReference, setDepositReference] = useState('');

  // Wallet-to-wallet transfer fields
  const [transferPhone, setTransferPhone] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferPin, setTransferPin] = useState('');
  const [transferResult, setTransferResult] = useState(null);

  // Lipa na M-PESA fields
  const [merchantType, setMerchantType] = useState('Paybill');
  const [merchantNumber, setMerchantNumber] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [merchantAmount, setMerchantAmount] = useState('');

  const [show, setShow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [menu, setMenu] = useState(false);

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
      const [p, w, t, r, sec] = await Promise.all([
        api('/profile'),
        api('/wallet'),
        api('/transactions'),
        api('/referrals'),
        api('/security/status')
      ]);

      setProfile(p.profile || {
        full_name: '',
        phone: '',
        address: ''
      });

      setBalance(w.balance || 0);
      setTx(t.transactions || []);
      setRef(r);

      setSecurity({
        hasPin: Boolean(sec.hasPin),
        lockedUntil: sec.lockedUntil || null,
        pinAttempts: Number(sec.pinAttempts || 0)
      });

    } catch (error) {
      setNotice(error.message);
    }
  }

  function goTo(target) {
    setPage(target);
    setMenu(false);
    setNotice('');
    setTransferResult(null);
    setTransferPin('');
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
          'Account created. Verify your email, then sign in to create your PIN.'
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

  // CREATE FIRST PIN
  async function createPin(e) {
    e.preventDefault();

    if (!/^\d{4}$/.test(setupPin)) {
      setNotice('Your PIN must contain exactly 4 digits.');
      return;
    }

    if (setupPin !== confirmSetupPin) {
      setNotice('PIN entries do not match.');
      return;
    }

    setBusy(true);
    setNotice('');

    try {
      await api('/security/pin/setup', {
        method: 'POST',
        body: JSON.stringify({
          pin: setupPin,
          confirmPin: confirmSetupPin
        })
      });

      setSetupPin('');
      setConfirmSetupPin('');

      await loadData();
      setNotice('Your PIN has been created successfully.');

    } catch (error) {
      setNotice(error.message);

    } finally {
      setBusy(false);
    }
  }

  // RESET PIN USING ACCOUNT PASSWORD
  async function changePin(e) {
    e.preventDefault();

    if (!resetPassword) {
      setNotice('Enter your account password.');
      return;
    }

    if (!/^\d{4}$/.test(newPin)) {
      setNotice('Your new PIN must contain exactly 4 digits.');
      return;
    }

    if (newPin !== confirmNewPin) {
      setNotice('Your new PIN entries do not match.');
      return;
    }

    setBusy(true);
    setNotice('');

    try {
      await api('/security/pin/reset', {
        method: 'POST',
        body: JSON.stringify({
          password: resetPassword,
          pin: newPin,
          confirmPin: confirmNewPin
        })
      });

      setResetPassword('');
      setNewPin('');
      setConfirmNewPin('');
      setShowReset(false);

      await loadData();
      setNotice('Your PIN has been reset successfully.');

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
      setNotice('Please check your existing deposit before starting another.');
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

  // CHECK DEPOSIT STATUS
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

  // REQUEST M-PESA WITHDRAWAL
  async function requestWithdrawal() {
    const withdrawalAmount = Number(amount);

    if (
      !Number.isSafeInteger(withdrawalAmount) ||
      withdrawalAmount < 1
    ) {
      setNotice('Enter a valid whole-number withdrawal amount.');
      return;
    }

    if (!/^(\+?254|0)[17]\d{8}$/.test(
      withdrawPhone.replace(/[\s()-]/g, '')
    )) {
      setNotice('Enter a valid Kenyan M-PESA phone number.');
      return;
    }

    if (!/^\d{4}$/.test(pin)) {
      setNotice('Enter your 4-digit PIN.');
      return;
    }

    setBusy(true);
    setNotice('');

    try {
      const result = await api('/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          amount: withdrawalAmount,
          phone: withdrawPhone,
          pin
        })
      });

      setWithdrawalReference(result.reference);
      setWithdrawalStatus(result.status);
      setPin('');
      setAmount('');

      setNotice(result.message || 'Withdrawal submitted.');

      await loadData();

    } catch (error) {
      setNotice(error.message);
      setPin('');
      await loadData();

    } finally {
      setBusy(false);
    }
  }

  // CHECK WITHDRAWAL STATUS
  async function checkWithdrawalStatus() {
    if (!withdrawalReference) return;

    setBusy(true);

    try {
      const result = await api(
        '/withdrawals/' + encodeURIComponent(withdrawalReference)
      );

      const withdrawal = result.withdrawal;

      setWithdrawalStatus(withdrawal.status);

      if (withdrawal.status === 'success') {
        setNotice('Withdrawal successful. Paystack has confirmed the payout.');
      } else if (withdrawal.status === 'failed') {
        setNotice(
          'Withdrawal failed. The reserved amount has been returned to your wallet.'
        );
      } else if (withdrawal.status === 'review') {
        setNotice(
          'Your withdrawal is under review. The reserved amount has not been released.'
        );
      } else {
        setNotice('Your withdrawal is still processing.');
      }

      await loadData();

    } catch (error) {
      setNotice(error.message);

    } finally {
      setBusy(false);
    }
  }

  // PAY WALLET / SEND MONEY
  // Both actions send to a phone number registered with ZawadiPay.
  async function requestWalletTransfer(e) {
    e.preventDefault();

    const cleanPhone = transferPhone.replace(/[\s()-]/g, '');
    const sendAmount = Number(transferAmount);

    if (!/^(\+?254|0)[17]\d{8}$/.test(cleanPhone)) {
      setNotice('Enter a valid Kenyan phone number registered with ZawadiPay.');
      return;
    }

    if (
      !Number.isSafeInteger(sendAmount) ||
      sendAmount < 1 ||
      sendAmount > 100000
    ) {
      setNotice('Enter a whole-number amount between KSh 1 and KSh 100,000.');
      return;
    }

    if (!/^\d{4}$/.test(transferPin)) {
      setNotice('Enter your 4-digit transaction PIN.');
      return;
    }

    if (
      security.lockedUntil &&
      new Date(security.lockedUntil) > new Date()
    ) {
      setNotice(
        'Your PIN is locked. Reset it using your account password before sending money.'
      );
      return;
    }

    if (sendAmount > Number(balance)) {
      setNotice('Insufficient wallet balance.');
      return;
    }

    setBusy(true);
    setNotice('');
    setTransferResult(null);

    try {
      const result = await api('/wallet/transfer', {
        method: 'POST',
        body: JSON.stringify({
          phone: cleanPhone,
          amount: sendAmount,
          pin: transferPin
        })
      });

      setTransferResult(result);
      setTransferPhone('');
      setTransferAmount('');
      setTransferPin('');

      await loadData();

      setNotice(result.message || 'Money sent successfully.');

    } catch (error) {
      setNotice(error.message);
      setTransferPin('');
      await loadData();

    } finally {
      setBusy(false);
    }
  }

  // RESET TRANSFER FORM
  function resetTransfer() {
    setTransferPhone('');
    setTransferAmount('');
    setTransferPin('');
    setTransferResult(null);
    setNotice('');
  }

  // LIPA NA M-PESA INSTRUCTIONS
  function showMerchantInstructions(e) {
    e.preventDefault();

    const value = Number(merchantAmount);
    const number = merchantNumber.trim();
    const account = accountNumber.trim();

    if (!number || !/^\d+$/.test(number)) {
      setNotice('Enter a valid Paybill or Till number.');
      return;
    }

    if (
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > 100000
    ) {
      setNotice('Enter an amount between KSh 1 and KSh 100,000.');
      return;
    }

    if (merchantType === 'Paybill' && !account) {
      setNotice('Enter the Paybill account number.');
      return;
    }

    setNotice(
      'Payment details are ready. Open your M-PESA menu or app and follow the instructions below.'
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

          <p className="muted">Your money. Your growth.</p>

          {notice && <div className="notice">{notice}</div>}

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
                    setSignupReferralCode(e.target.value.toUpperCase().trim())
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
                setAuthMode(authMode === 'signup' ? 'signin' : 'signup');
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
            onClick={() => goTo(name)}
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

          <span>Wallet / <b>{page}</b></span>
          <Bell size={19} />
        </header>

        <div className="content">

          <div className="welcome">
            <div>
              <small>ZAWADIPAY WALLET</small>
              <h1>{page === 'Dashboard' ? 'Welcome back' : page}</h1>
              <p className="muted">Manage your wallet securely.</p>
            </div>

            <span className="tag">● Live account</span>
          </div>

          {notice && (
            <div className="notice">
              {notice}
              <button onClick={() => setNotice('')}>×</button>
            </div>
          )}

          {/* FIRST LOGIN PIN SETUP */}
          {!security.hasPin && (
            <section className="panel form">
              <h2>Create your PIN</h2>

              <p className="muted">
                Create a four-digit PIN. You will need it whenever you withdraw
                or send money.
              </p>

              <form onSubmit={createPin}>
                <label>New PIN</label>

                <input
                  type="password"
                  inputMode="numeric"
                  maxLength="4"
                  required
                  value={setupPin}
                  onChange={e =>
                    setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="Enter 4 digits"
                />

                <label>Confirm PIN</label>

                <input
                  type="password"
                  inputMode="numeric"
                  maxLength="4"
                  required
                  value={confirmSetupPin}
                  onChange={e =>
                    setConfirmSetupPin(
                      e.target.value.replace(/\D/g, '').slice(0, 4)
                    )
                  }
                  placeholder="Re-enter your PIN"
                />

                <button className="primary full" disabled={busy}>
                  {busy ? 'Saving PIN…' : 'Create PIN'}
                </button>
              </form>
            </section>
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

                  <button onClick={() => goTo('Deposit')}>
                    <Plus size={16} />
                    Deposit
                  </button>
                </div>
              </section>

              <section className="panel">
                <h2>Quick actions</h2>

                <div className="actions">
                  {[
                    [Smartphone, 'Lipa na M-PESA', 'Lipa na M-PESA'],
                    [CreditCard, 'Pay wallet', 'Pay wallet'],
                    [Send, 'Send money', 'Send money'],
                    [Gift, 'Referrals', 'Referrals'],
                    [FileText, 'Statement', 'Transactions'],
                    [History, 'Transactions', 'Transactions']
                  ].map(([Icon, name, target]) => (
                    <button onClick={() => goTo(target)} key={name}>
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
                    onClick={() => goTo('Transactions')}
                  >
                    View all
                  </button>
                </div>

                {tx.slice(0, 5).map(t => <Tx key={t.id} t={t} />)}

                {!tx.length && (
                  <p className="muted">Your transactions will appear here.</p>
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
                    setProfile({ ...profile, full_name: e.target.value })
                  }
                />

                <label>Phone number</label>

                <input
                  value={profile.phone || ''}
                  onChange={e =>
                    setProfile({ ...profile, phone: e.target.value })
                  }
                  placeholder="+254…"
                />

                <label>Residential address</label>

                <textarea
                  value={profile.address || ''}
                  onChange={e =>
                    setProfile({ ...profile, address: e.target.value })
                  }
                />

                <button className="primary full" disabled={busy}>
                  Save profile
                </button>
              </form>
            </section>
          )}

          {/* LIPA NA M-PESA */}
          {page === 'Lipa na M-PESA' && (
            <section className="panel form">
              <h2>Lipa na M-PESA</h2>

              <p className="muted">
                Make a payment to a merchant using their Paybill or Till number.
              </p>

              <label>Payment method</label>

              <select
                value={merchantType}
                onChange={e => {
                  setMerchantType(e.target.value);
                  setNotice('');
                }}
                disabled={busy}
              >
                <option value="Paybill">Paybill</option>
                <option value="Till">Buy Goods (Till)</option>
              </select>

              <label>
                {merchantType === 'Paybill' ? 'Business Paybill number' : 'Till number'}
              </label>

              <input
                type="text"
                inputMode="numeric"
                value={merchantNumber}
                onChange={e =>
                  setMerchantNumber(e.target.value.replace(/\D/g, ''))
                }
                placeholder="Enter merchant number"
                disabled={busy}
              />

              {merchantType === 'Paybill' && (
                <>
                  <label>Account number</label>

                  <input
                    type="text"
                    value={accountNumber}
                    onChange={e => setAccountNumber(e.target.value.trim())}
                    placeholder="Enter account/reference number"
                    disabled={busy}
                  />
                </>
              )}

              <label>Amount (KES)</label>

              <input
                type="number"
                min="1"
                max="100000"
                step="1"
                value={merchantAmount}
                onChange={e => setMerchantAmount(e.target.value)}
                placeholder="Enter amount"
                disabled={busy}
              />

              <button
                className="primary full"
                onClick={showMerchantInstructions}
                disabled={busy}
              >
                Show payment instructions
                <ChevronRight />
              </button>

              {merchantNumber && Number(merchantAmount) > 0 && (
                <div className="notice">
                  <b>Payment details</b>
                  <br />
                  Method: {merchantType}
                  <br />
                  Merchant number: {merchantNumber}
                  {merchantType === 'Paybill' && (
                    <>
                      <br />
                      Account number: {accountNumber || 'Not entered'}
                    </>
                  )}
                  <br />
                  Amount: {fmt(merchantAmount)}
                </div>
              )}

              <div className="panel">
                <h3>How to complete your payment</h3>

                <p className="muted">
                  ZawadiPay currently prepares the merchant payment details.
                  Complete the actual payment from your M-PESA app or SIM Toolkit.
                </p>

                {merchantType === 'Paybill' ? (
                  <ol>
                    <li>Open your M-PESA menu or app.</li>
                    <li>Select Lipa na M-PESA.</li>
                    <li>Select Pay Bill.</li>
                    <li>Enter the merchant Paybill number shown above.</li>
                    <li>Enter the account number shown above.</li>
                    <li>Enter the amount and confirm the merchant details.</li>
                    <li>Enter your M-PESA PIN to complete payment.</li>
                  </ol>
                ) : (
                  <ol>
                    <li>Open your M-PESA menu or app.</li>
                    <li>Select Lipa na M-PESA.</li>
                    <li>Select Buy Goods and Services.</li>
                    <li>Enter the Till number shown above.</li>
                    <li>Enter the amount and confirm the merchant details.</li>
                    <li>Enter your M-PESA PIN to complete payment.</li>
                  </ol>
                )}

                <p className="muted">
                  Always verify the merchant name and amount on your M-PESA
                  confirmation screen before entering your M-PESA PIN.
                </p>
              </div>

              <p className="muted">
                This screen does not deduct money from your ZawadiPay wallet
                or automatically send a payment to the merchant.
              </p>
            </section>
          )}

          {/* PAY WALLET */}
          {page === 'Pay wallet' && (
            <section className="panel form">
              <h2>Pay a ZawadiPay wallet</h2>

              <p className="muted">
                Pay another ZawadiPay user directly using the phone number
                registered to their account.
              </p>

              <div className="stats">
                <div>
                  <small>Available balance</small>
                  <b>{fmt(balance)}</b>
                </div>
              </div>

              {!security.hasPin ? (
                <div className="notice">
                  Create your four-digit PIN before making wallet payments.
                </div>
              ) : transferResult ? (
                <div className="notice">
                  <h3>Payment successful</h3>

                  <p>
                    Amount: <b>{fmt(transferResult.amount)}</b>
                  </p>

                  <p>
                    Recipient: <b>{transferResult.recipient?.name || 'ZawadiPay user'}</b>
                  </p>

                  <p>
                    Phone: <b>{transferResult.recipient?.phone || 'Registered number'}</b>
                  </p>

                  <p>
                    Reference: <b>{transferResult.reference}</b>
                  </p>

                  <button
                    className="primary full"
                    onClick={resetTransfer}
                  >
                    Make another payment
                  </button>
                </div>
              ) : (
                <form onSubmit={requestWalletTransfer}>
                  <label>Recipient's registered ZawadiPay phone number</label>

                  <input
                    type="tel"
                    required
                    value={transferPhone}
                    onChange={e => setTransferPhone(e.target.value)}
                    placeholder="0712345678"
                    disabled={busy}
                  />

                  <label>Amount (KES)</label>

                  <input
                    type="number"
                    min="1"
                    max="100000"
                    step="1"
                    required
                    value={transferAmount}
                    onChange={e => setTransferAmount(e.target.value)}
                    placeholder="Enter payment amount"
                    disabled={busy}
                  />

                  <label>Your ZawadiPay PIN</label>

                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength="4"
                    required
                    value={transferPin}
                    onChange={e =>
                      setTransferPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="Enter your 4-digit PIN"
                    disabled={busy}
                  />

                  <div className="notice">
                    This payment will be deducted from your ZawadiPay wallet
                    and credited to the recipient's ZawadiPay wallet.
                    Check the phone number carefully before sending.
                  </div>

                  <button
                    className="primary full"
                    type="submit"
                    disabled={busy}
                  >
                    {busy ? 'Processing payment…' : 'Pay wallet'}
                    <ChevronRight />
                  </button>
                </form>
              )}
            </section>
          )}

          {/* SEND MONEY */}
          {page === 'Send money' && (
            <section className="panel form">
              <h2>Send money</h2>

              <p className="muted">
                Send money to someone with a registered ZawadiPay account.
                You only need their registered phone number.
              </p>

              <div className="stats">
                <div>
                  <small>Available balance</small>
                  <b>{fmt(balance)}</b>
                </div>
              </div>

              {!security.hasPin ? (
                <div className="notice">
                  Create your four-digit PIN before sending money.
                </div>
              ) : transferResult ? (
                <div className="notice">
                  <h3>Money sent successfully</h3>

                  <p>
                    Amount sent: <b>{fmt(transferResult.amount)}</b>
                  </p>

                  <p>
                    Recipient: <b>{transferResult.recipient?.name || 'ZawadiPay user'}</b>
                  </p>

                  <p>
                    Recipient phone: <b>{transferResult.recipient?.phone || 'Registered number'}</b>
                  </p>

                  <p>
                    Transaction reference: <b>{transferResult.reference}</b>
                  </p>

                  <button
                    className="primary full"
                    onClick={resetTransfer}
                  >
                    Send more money
                  </button>
                </div>
              ) : (
                <form onSubmit={requestWalletTransfer}>
                  <label>Recipient's ZawadiPay phone number</label>

                  <input
                    type="tel"
                    required
                    value={transferPhone}
                    onChange={e => setTransferPhone(e.target.value)}
                    placeholder="0712345678"
                    disabled={busy}
                  />

                  <label>Amount to send (KES)</label>

                  <input
                    type="number"
                    min="1"
                    max="100000"
                    step="1"
                    required
                    value={transferAmount}
                    onChange={e => setTransferAmount(e.target.value)}
                    placeholder="Enter amount"
                    disabled={busy}
                  />

                  <label>Transaction PIN</label>

                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength="4"
                    required
                    value={transferPin}
                    onChange={e =>
                      setTransferPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="Enter your 4-digit PIN"
                    disabled={busy}
                  />

                  <div className="notice">
                    <b>Before sending</b>
                    <br />
                    Make sure the phone number belongs to the intended
                    ZawadiPay recipient. Transfers are processed immediately
                    and may not be reversible.
                  </div>

                  <button
                    className="primary full"
                    type="submit"
                    disabled={busy}
                  >
                    {busy ? 'Sending money…' : 'Send money'}
                    <ChevronRight />
                  </button>
                </form>
              )}
            </section>
          )}

          {/* DEPOSIT */}
          {page === 'Deposit' && (
            <section className="panel form">
              <h2>Deposit funds</h2>

              <p className="muted">
                Deposit directly from your M-PESA account. Minimum deposit KSh 50.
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
                    onClick={() => setNotice(
                      'Please check the existing payment before starting another deposit.'
                    )}
                  >
                    Keep current deposit
                  </button>
                </>
              )}
            </section>
          )}

          {/* WITHDRAWALS */}
          {page === 'Withdraw' && (
            <>
              {!security.hasPin ? (
                <section className="panel">
                  <h2>PIN required</h2>
                  <p className="muted">
                    Create your PIN above before withdrawing.
                  </p>
                </section>
              ) : (
                <section className="panel form">
                  <h2>Withdraw funds</h2>

                  <p className="muted">
                    Available balance: {fmt(balance)}
                  </p>

                  {security.lockedUntil &&
                    new Date(security.lockedUntil) > new Date() && (
                      <div className="notice">
                        Your PIN is locked until{' '}
                        {new Date(security.lockedUntil).toLocaleString()}.
                        Reset your PIN using your account password.
                      </div>
                    )}

                  <label>Amount (KES)</label>

                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    placeholder="Enter amount"
                    disabled={busy}
                  />

                  <label>M-PESA phone number</label>

                  <input
                    type="tel"
                    value={withdrawPhone}
                    onChange={e => setWithdrawPhone(e.target.value)}
                    placeholder="0712345678"
                    disabled={busy}
                  />

                  <label>PIN</label>

                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength="4"
                    value={pin}
                    onChange={e =>
                      setPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="Enter your 4-digit PIN"
                    disabled={busy}
                  />

                  <button
                    className="primary full"
                    onClick={requestWithdrawal}
                    disabled={busy}
                  >
                    {busy ? 'Submitting…' : 'Request M-PESA withdrawal'}
                  </button>

                  {withdrawalReference && (
                    <div className="notice">
                      <b>Withdrawal status: {withdrawalStatus}</b>
                      <br />
                      Reference: {withdrawalReference}

                      <button
                        className="secondary full"
                        onClick={checkWithdrawalStatus}
                        disabled={busy}
                      >
                        {busy ? 'Checking…' : 'Check withdrawal status'}
                      </button>
                    </div>
                  )}

                  <button
                    className="link"
                    type="button"
                    onClick={() => {
                      setShowReset(!showReset);
                      setNotice('');
                    }}
                  >
                    Forgot or locked your PIN? Reset PIN
                  </button>

                  {showReset && (
                    <form onSubmit={changePin}>
                      <h3>Reset your PIN</h3>

                      <p className="muted">
                        Verify your ZawadiPay account using your account password.
                      </p>

                      <label>Account password</label>

                      <input
                        type="password"
                        required
                        value={resetPassword}
                        onChange={e => setResetPassword(e.target.value)}
                        placeholder="Your account password"
                      />

                      <label>New 4-digit PIN</label>

                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength="4"
                        required
                        value={newPin}
                        onChange={e =>
                          setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                        }
                        placeholder="New PIN"
                      />

                      <label>Confirm new PIN</label>

                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength="4"
                        required
                        value={confirmNewPin}
                        onChange={e =>
                          setConfirmNewPin(
                            e.target.value.replace(/\D/g, '').slice(0, 4)
                          )
                        }
                        placeholder="Confirm new PIN"
                      />

                      <button className="primary full" disabled={busy}>
                        {busy ? 'Resetting…' : 'Verify password and reset PIN'}
                      </button>
                    </form>
                  )}
                </section>
              )}
            </>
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

              <input readOnly value={ref.code || 'Loading…'} />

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
                Invite friends to ZawadiPay. You earn KSh 100 when a referred
                user makes their first successful deposit of at least KSh 50
                and qualifies.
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

              {tx.map(t => <Tx key={t.id} t={t} />)}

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
