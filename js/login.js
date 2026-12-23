// #/login — create an account or log in with email + password (or Google); password reset by email.
import { LOGO_SVG, WORDMARK, esc, toast, $ } from './util.js';
import { GOOGLE_SIGN_IN } from './config.js';
import { tr, langHTML } from './i18n.js';
import { cloudEnabled, user, signInWithGoogle, signUpWithPassword, signInWithPassword, sendPasswordReset, setPassword, passwordResetPending, cloudUnavailable, CLOUD_DOWN } from './cloud.js';

const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

const MIN_PW = 8;
const KNOWN = 'zhorts.known'; // this browser has signed in before, so open on "Log in" rather than "Create account"
const nice = msg => /invalid login credentials/i.test(msg) ? 'Wrong email or password.'
  : /rate|limit|seconds/i.test(msg) ? 'Too many tries. Wait a minute and try again.'
  : /not confirmed/i.test(msg) ? 'Confirm your email first: open the link we sent you.'
  : /failed to fetch|networkerror|load failed|fetch failed/i.test(msg) ? CLOUD_DOWN
  : msg;

export function mountLogin(root, { home }) {
  if (user() && !passwordResetPending()) { localStorage.setItem(KNOWN, '1'); home(); return () => {}; }
  let mode = passwordResetPending() ? 'new' : localStorage.getItem(KNOWN) ? 'login' : 'signup';
  let keepEmail = '';
  // Form on the left; on the right, the aurora with a prompt that types itself.
  const shell = inner => `
  <div class="landing auth z auth-split">
    <div class="auth-left">${langHTML()}<div class="auth-card" id="card">${inner}</div></div>
    <div class="auth-art z-aurora-bg" aria-hidden="true"><div class="auth-demo"><span>Ask Zhorts to make <span id="typed"></span><i class="caret"></i></span><b class="send"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></b></div></div>
  </div>`;
  const LOGO = `<a class="auth-logo" href="#/" aria-label="Zhorts home">${LOGO_SVG(48)}</a>`;
  const PHRASES = ['a Short from my podcast.', 'a launch teaser for my app.', 'a recap of my trip to Lisbon.', 'three tips for better sleep.'].map(tr);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pi = 0, ci = still ? PHRASES[0].length : 0, dir = 1, hold = 0;
  const type = () => {
    const el = root.querySelector('#typed'); if (!el) return;
    if (!still) {
      if (hold > 0) hold--;
      else { ci += dir; if (ci >= PHRASES[pi].length) { dir = -1; hold = 28; } else if (ci <= 0) { dir = 1; pi = (pi + 1) % PHRASES.length; hold = 6; } }
    }
    el.textContent = PHRASES[pi].slice(0, Math.max(0, ci));
  };
  const timer = setInterval(type, 55);
  const done = () => clearInterval(timer);
  if (!cloudEnabled) {
    root.innerHTML = shell(`${LOGO}<h1>Log in to Zhorts</h1><p class="auth-sub">Your projects, on every device.</p>
      <div class="auth-note">Accounts aren't connected yet. Add your Supabase details to <code>js/config.js</code>. Until then everything is saved in this browser.</div><a class="btn primary full" href="#/">Continue without an account</a>`);
    type();
    return done;
  }
  const T = {
    signup: { h: 'Create your account', sub: 'Choose a password and start editing.', go: 'Create account', busy: 'Creating…' },
    login: { h: 'Log in to Zhorts', sub: 'Your projects, on every device.', go: 'Log in', busy: 'Logging in…' },
    forgot: { h: 'Reset your password', sub: 'We\'ll email you a link to choose a new one.', go: 'Send reset link', busy: 'Sending…' },
    new: { h: 'Choose a new password', sub: 'Then you\'re back in.', go: 'Save password', busy: 'Saving…' },
  };
  const sent = (title, body) => {
    $('#card', root).innerHTML = `${LOGO}<h1>${title}</h1><p class="auth-sub">${body}</p><button class="btn full" id="again">Back to log in</button>`;
    $('#again', root).onclick = () => { mode = 'login'; draw(); };
  };
  function draw() {
    const t = T[mode], pw = mode !== 'forgot', em = mode !== 'new', google = GOOGLE_SIGN_IN && (mode === 'signup' || mode === 'login');
    root.innerHTML = shell(`${LOGO}
      <h1>${t.h}</h1>
      <p class="auth-sub">${t.sub}</p>
      ${cloudUnavailable() ? `<p class="auth-down" role="alert">${CLOUD_DOWN}</p>` : ''}
      ${google ? `<button class="btn full auth-google" id="google">${GOOGLE_G} Continue with Google</button><div class="auth-or"><span>or</span></div>` : ''}
      <form id="form" class="auth-form" novalidate>
        ${em ? `<label for="email">Email</label><input id="email" type="email" autocomplete="email" required placeholder="you@example.com" value="${esc(keepEmail)}">` : ''}
        ${pw ? `<label for="pw">${mode === 'new' ? 'New password' : 'Password'}</label><input id="pw" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required minlength="${MIN_PW}" placeholder="${mode === 'login' ? 'Your password' : `At least ${MIN_PW} characters`}">` : ''}
        <button class="btn primary full" id="go" type="submit">${t.go}</button>
      </form>
      ${mode === 'signup' ? '<p class="auth-legal">By creating an account you agree to the <a href="#/terms">Terms</a> and <a href="#/privacy">Privacy Policy</a>.</p>' : ''}
      <p class="auth-fine">${mode === 'signup' ? 'Already have an account? <a href="#" data-mode="login">Log in</a>'
        : mode === 'login' ? 'New here? <a href="#" data-mode="signup">Create an account</a> · <a href="#" data-mode="forgot">Forgot password?</a>'
        : mode === 'forgot' ? '<a href="#" data-mode="login">Back to log in</a>' : ''}</p>`);
    type();
    const form = $('#form', root), email = $('#email', root), pass = $('#pw', root), go = $('#go', root);
    setTimeout(() => (email && !email.value ? email : pass || email)?.focus(), 60);
    root.querySelectorAll('[data-mode]').forEach(a => { a.onclick = e => { e.preventDefault(); keepEmail = email?.value.trim() || ''; mode = a.dataset.mode; draw(); }; });
    $('#google', root)?.addEventListener('click', async () => {
      try { await signInWithGoogle(); } catch (e) { toast(e.message, 'error', 4000); }
    });
    form.onsubmit = async e => {
      e.preventDefault();
      const addr = email?.value.trim() || '', pwd = pass?.value || '';
      if (em && !/^\S+@\S+\.\S+$/.test(addr)) { toast('Enter your email address.', 'error', 3000); email.focus(); return; }
      if (pw && mode !== 'login' && pwd.length < MIN_PW) { toast(`Use at least ${MIN_PW} characters for the password.`, 'error', 3500); pass.focus(); return; }
      if (pw && !pwd) { pass.focus(); return; }
      go.disabled = true; go.textContent = t.busy;
      try {
        if (mode === 'signup') {
          const r = await signUpWithPassword(addr, pwd);
          if (!r.signedIn) sent('Check your email', `We sent a confirmation link to <b>${esc(addr)}</b>.<br>Open it on this device to finish.`);
        } else if (mode === 'login') await signInWithPassword(addr, pwd);
        else if (mode === 'forgot') { await sendPasswordReset(addr); sent('Check your email', `If <b>${esc(addr)}</b> has an account, a reset link is on its way.<br>Open it on this device.`); }
        else { await setPassword(pwd); toast('Password saved'); localStorage.setItem(KNOWN, '1'); home(); }
        // signing in fires the auth change, which routes away from this page
      } catch (err) {
        go.disabled = false; go.textContent = t.go;
        toast(nice(err.message || 'Something went wrong'), 'error', 5000);
      }
    };
  }
  draw();
  return done;
}
