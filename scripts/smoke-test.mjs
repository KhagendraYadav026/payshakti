// End-to-end automated smoke test for PayShakti API
// Usage: BASE_URL=http://127.0.0.1:3000 node scripts/smoke-test.mjs

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const suffix = String(Math.floor(100000 + Math.random() * 899999));
const phoneA = `98${suffix}11`.slice(0, 10);
const phoneB = `97${suffix}22`.slice(0, 10);

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    throw new Error(`ASSERT FAILED: ${msg}`);
  }
  passed += 1;
}

async function req(method, path, { body, token, expectedStatus = 200 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  assert(
    res.status === expectedStatus,
    `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${JSON.stringify(data)}`
  );
  return data;
}

async function main() {
  console.log(`Running PayShakti smoke tests against ${BASE_URL} (phones: ${phoneA}, ${phoneB})`);

  // 1. Health check & static PWA assets
  const health = await req('GET', '/api/health');
  assert(health.ok === true && health.name === 'PayShakti', 'health ok');
  const indexRes = await fetch(`${BASE_URL}/`);
  assert(indexRes.status === 200 && (await indexRes.text()).includes('PayShakti'), 'SPA index served');
  const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
  assert(manifestRes.status === 200, 'manifest served');
  const swRes = await fetch(`${BASE_URL}/sw.js`);
  assert(swRes.status === 200, 'service worker served');

  // 2. OTP Login flow (auto-create User A)
  const otpRes = await req('POST', '/api/auth/send-otp', {
    body: { phone: phoneA, purpose: 'login' },
  });
  assert(otpRes.ok && /^\d{6}$/.test(otpRes.devOtp), 'devOtp returned for login');

  // 3. Resend cooldown enforced
  await req('POST', '/api/auth/send-otp', {
    body: { phone: phoneA, purpose: 'login' },
    expectedStatus: 429,
  });

  // 4. Verify invalid OTP rejected
  await req('POST', '/api/auth/login-otp', {
    body: { phone: phoneA, otp: '000000' },
    expectedStatus: 400,
  });

  // 5. Login with valid OTP
  const loginA = await req('POST', '/api/auth/login-otp', {
    body: { phone: phoneA, otp: otpRes.devOtp },
  });
  assert(loginA.token && loginA.user.inviteCode, 'User A logged in with invite code');
  const tokenA = loginA.token;
  const inviteCodeA = loginA.user.inviteCode;

  // 6. Register User B with User A's invite code
  const otpB = await req('POST', '/api/auth/send-otp', {
    body: { phone: phoneB, purpose: 'register' },
  });
  const regB = await req('POST', '/api/auth/register', {
    body: { phone: phoneB, otp: otpB.devOtp, password: 'Password123', name: 'Test Friend', inviteCode: inviteCodeA },
    expectedStatus: 201,
  });
  assert(regB.token && regB.user.referredByCode === inviteCodeA, 'User B registered with referral');

  // 7. Password login for User B
  const pwLogin = await req('POST', '/api/auth/login', {
    body: { phone: phoneB, password: 'Password123' },
  });
  assert(pwLogin.token && pwLogin.user.name === 'Test Friend', 'User B password login OK');

  // 8. Profile & PIN setup
  const prof = await req('PATCH', '/api/user/profile', {
    token: tokenA,
    body: { name: 'Raghav Tester' },
  });
  assert(prof.user.name === 'Raghav Tester', 'profile updated');

  await req('POST', '/api/user/pin/set', { token: tokenA, body: { pin: '246810' } });
  const pinOk = await req('POST', '/api/user/pin/verify', { token: tokenA, body: { pin: '246810' } });
  const pinBad = await req('POST', '/api/user/pin/verify', { token: tokenA, body: { pin: '111111' } });
  assert(pinOk.valid === true && pinBad.valid === false, 'PIN verify works');

  // 9. Newcomer reward claim (once only)
  const nc = await req('POST', '/api/home/newcomer-reward/claim', { token: tokenA });
  assert(nc.ok && nc.balancePaise === 10000, 'newcomer reward credited ₹100');
  await req('POST', '/api/home/newcomer-reward/claim', { token: tokenA, expectedStatus: 409 });

  // 10. Add wallet + prevent invalid UPI
  await req('POST', '/api/wallets', {
    token: tokenA,
    body: { type: 'upi', provider: 'Google Pay', label: 'Bad UPI', identifier: 'invalid-upi', holderName: 'Raghav' },
    expectedStatus: 400,
  });
  const walletRes = await req('POST', '/api/wallets', {
    token: tokenA,
    body: { type: 'upi', provider: 'PhonePe', label: 'Primary UPI', identifier: 'raghav@ybl', holderName: 'Raghav Tester', isDefault: true },
    expectedStatus: 201,
  });
  const walletId = walletRes.wallet.id;
  assert(walletRes.wallet.isDefault === true, 'wallet added as default');

  // 11. Deposit order create + submit & settle
  const dep = await req('POST', '/api/orders', {
    token: tokenA,
    body: { type: 'deposit', method: 'upi', amountPaise: 50000, note: 'Sandbox top-up' },
    expectedStatus: 201,
  });
  assert(dep.order.status === 'pending', 'deposit created pending');
  const depSettled = await req('POST', `/api/orders/${dep.order.id}/submit`, {
    token: tokenA,
    body: { referenceUtr: 'UTR123456789', settleNow: true },
  });
  assert(depSettled.order.status === 'completed' && depSettled.user.balancePaise === 60000, 'deposit settled (+₹500)');

  // 12. Payout order with PIN + cancel refund
  await req('POST', '/api/orders', {
    token: tokenA,
    body: { type: 'payout', method: 'upi', walletId, amountPaise: 20000, pin: '000000' },
    expectedStatus: 403,
  });
  const payout = await req('POST', '/api/orders', {
    token: tokenA,
    body: { type: 'payout', method: 'upi', walletId, amountPaise: 20000, pin: '246810' },
    expectedStatus: 201,
  });
  assert(payout.user.balancePaise === 40000 && payout.user.frozenPaise === 20000, 'payout froze ₹200');
  const cancelled = await req('POST', `/api/orders/${payout.order.id}/cancel`, { token: tokenA });
  assert(cancelled.order.status === 'cancelled' && cancelled.user.balancePaise === 60000 && cancelled.user.frozenPaise === 0, 'cancel refunded ₹200');

  // 13. Home summary + claim completed tasks
  const home = await req('GET', '/api/home/summary', { token: tokenA });
  const claimable = home.tasks.filter((t) => t.completed && !t.claimed);
  assert(claimable.length >= 3, `expected >=3 claimable tasks, got ${claimable.length}`);
  for (const t of claimable) {
    const cl = await req('POST', `/api/home/tasks/${t.id}/claim`, { token: tokenA });
    assert(cl.ok, `claimed task ${t.id}`);
  }

  // 14. Stats & Team
  const stats = await req('GET', '/api/stats?days=7', { token: tokenA });
  assert(stats.series.length === 7 && stats.totals.depositPaise === 50000, 'stats 7d OK');
  const team = await req('GET', '/api/team', { token: tokenA });
  assert(team.summary.totalMembers === 1 && team.members[0].maskedPhone.includes('****'), 'team referral OK');

  // 15. Points, Messages, Support
  const pts = await req('GET', '/api/user/points', { token: tokenA });
  assert(pts.entries.length > 0 && pts.balancePoints > 0, 'points ledger populated');
  const msgs = await req('GET', '/api/user/messages', { token: tokenA });
  assert(msgs.messages.length > 0, 'messages populated');
  await req('POST', '/api/user/messages/read-all', { token: tokenA });
  const ticket = await req('POST', '/api/user/support', {
    token: tokenA,
    body: { subject: 'Test Support', category: 'General', message: 'Testing support ticket submission.' },
    expectedStatus: 201,
  });
  assert(ticket.ticket.status === 'open', 'support ticket created');

  // 16. Crypto config, claims, and unconfigured/invalid tx verification
  const cryptoCfg = await req('GET', '/api/crypto/config', { token: tokenA });
  assert(
    cryptoCfg.mode === 'testnet' && Array.isArray(cryptoCfg.networks) && cryptoCfg.networks.length === 3,
    'crypto config returns 3 testnet networks'
  );
  const claims = await req('GET', '/api/crypto/claims', { token: tokenA });
  assert(Array.isArray(claims.claims), 'crypto claims list returned');
  await req('POST', '/api/crypto/verify', {
    token: tokenA,
    body: { network: 'polygon', txHash: '0x' + 'a'.repeat(64) },
    expectedStatus: 400,
  });

  // 17. Logout invalidates token
  await req('POST', '/api/auth/logout', { token: tokenA });
  await req('GET', '/api/auth/me', { token: tokenA, expectedStatus: 401 });

  console.log(`\nALL SMOKE TESTS PASSED (${passed} assertions, ${failed} failed)!`);
}

main().catch((err) => {
  console.error('\n' + err.message);
  process.exit(1);
});
