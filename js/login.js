// #/login — create an account or log in with email + password (or Google); password reset by email.
import { esc, toast, $ } from './util.js';
import { GOOGLE_SIGN_IN } from './config.js';
import { langHTML } from './i18n.js';
import { zMark, zArt, vidHTML } from './site.js';
import { Live, DONE, takeVideo } from './take.js';
import { cloudEnabled, user, signInWithGoogle, signUpWithPassword, signInWithPassword, sendPasswordReset, setPassword, passwordResetPending, cloudUnavailable, CLOUD_DOWN, waitingPrompt } from './cloud.js';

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
  // The form on the left; on the right a finished Short, with what the visitor asked for before coming here.
  const asked = waitingPrompt();
  root.innerHTML = `<div class="landing z"><div class="z-auth">
    <main class="z-auth-l"><div class="z-auth-top"><a class="z-brand" href="#/" aria-label="Zhorts home">${zMark(30)}<span>Zhorts</span></a>${langHTML()}</div><div class="z-auth-f" id="card"></div></main>
    <div class="z-auth-r z-on z-night" aria-hidden="true">${zArt()}${vidHTML('authvid', '')}<p class="z-said-it"${asked ? ' translate="no"' : ''}>${esc(asked || 'Make a Short from my clip')}</p></div>
  </div></div>`;
  takeVideo($('#authvid', root), { on: DONE, words: asked });
  const card = $('#card', root), done = () => Live.clear(root); // the answers come later, so everything is looked up in the card itself
  if (!cloudEnabled) {
    card.innerHTML = `<h1>Log in to Zhorts</h1><p class="sub">Your projects, on every device.</p>
      <div class="z-note-box">Accounts aren't connected yet. Add your Supabase details to <code>js/config.js</code>. Until then everything is saved in this browser.</div><a class="zb primary full" href="#/">Continue without an account</a>`;
    return done;
  }
  const T = {
    signup: { h: 'Create your account', sub: asked ? 'Your Short is ready to be made. One step left.' : 'Choose a password and start editing.', go: 'Create account', busy: 'Creating…' },
    login: { h: 'Log in to Zhorts', sub: 'Your projects, on every device.', go: 'Log in', busy: 'Logging in…' },
    forgot: { h: 'Reset your password', sub: 'We\'ll email you a link to choose a new one.', go: 'Send reset link', busy: 'Sending…' },
    new: { h: 'Choose a new password', sub: 'Then you\'re back in.', go: 'Save password', busy: 'Saving…' },
  };
  const sent = (title, body) => {
    card.innerHTML = `<h1>${title}</h1><p class="sub">${body}</p><button class="zb line full" type="button" id="again">Back to log in</button>`;
    $('#again', card).onclick = () => { mode = 'login'; draw(); };
  };
  function draw() {
    const t = T[mode], pw = mode !== 'forgot', em = mode !== 'new', google = GOOGLE_SIGN_IN && (mode === 'signup' || mode === 'login');
    card.innerHTML = `<h1>${t.h}</h1><p class="sub">${t.sub}</p>
      ${cloudUnavailable() ? `<p class="z-note-box warn" role="alert">${CLOUD_DOWN}</p>` : ''}
      ${google ? `<button class="zb line full" type="button" id="google">${GOOGLE_G} Continue with Google</button><div class="z-or"><span>or</span></div>` : ''}
      <form id="form" novalidate>
        ${em ? `<label class="z-field"><span>Email</span><input id="email" type="email" autocomplete="email" required placeholder="you@example.com" value="${esc(keepEmail)}"></label>` : ''}
        ${pw ? `<label class="z-field"><span>${mode === 'new' ? 'New password' : 'Password'}</span><input id="pw" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required minlength="${MIN_PW}" placeholder="${mode === 'login' ? 'Your password' : `At least ${MIN_PW} characters`}"></label>` : ''}
        <button class="zb primary full" id="go" type="submit">${t.go}</button>
      </form>
      ${mode === 'signup' ? '<p class="small">By creating an account you agree to the <a href="#/terms">Terms</a> and <a href="#/privacy">Privacy Policy</a>.</p>' : ''}
      <p class="alt">${mode === 'signup' ? '<span>Already have an account?</span> <a href="#" data-mode="login">Log in</a>'
        : mode === 'login' ? '<span>New here?</span> <a href="#" data-mode="signup">Create an account</a><a href="#" data-mode="forgot" class="far">Forgot password?</a>'
        : mode === 'forgot' ? '<a href="#" data-mode="login">Back to log in</a>' : ''}</p>`;
    const form = $('#form', card), email = $('#email', card), pass = $('#pw', card), go = $('#go', card);
    setTimeout(() => (email && !email.value ? email : pass || email)?.focus(), 60);
    card.querySelectorAll('[data-mode]').forEach(a => { a.onclick = e => { e.preventDefault(); keepEmail = email?.value.trim() || ''; mode = a.dataset.mode; draw(); }; });
    $('#google', card)?.addEventListener('click', async () => {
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
