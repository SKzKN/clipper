// #/login — sign in with Google or an email magic link.
import { LOGO_SVG, WORDMARK, esc, toast, $ } from './util.js';
import { GOOGLE_SIGN_IN } from './config.js';
import { cloudEnabled, user, signInWithEmail, signInWithGoogle } from './cloud.js';

const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

export function mountLogin(root, { home }) {
  if (user()) { home(); return () => {}; }
  root.innerHTML = `
  <div class="landing auth">
    <div class="landing-glow soft"></div>
    <a class="auth-brand" href="#/">${LOGO_SVG(26)}${WORDMARK}</a>
    <div class="auth-card" id="card">
      ${LOGO_SVG(40)}
      <h1>Log in to Zhorts</h1>
      <p class="auth-sub">Your projects, on every device.</p>
      ${!cloudEnabled ? `<div class="auth-note">Accounts aren't connected yet. Add your Supabase details to <code>js/config.js</code>. Until then everything is saved in this browser.</div><a class="btn primary full" href="#/">Continue without an account</a>` : `
      ${GOOGLE_SIGN_IN ? `<button class="btn full auth-google" id="google">${GOOGLE_G} Continue with Google</button><div class="auth-or"><span>or</span></div>` : ''}
      <form id="form" class="auth-form">
        <label for="email">Email</label>
        <input id="email" type="email" autocomplete="email" required placeholder="you@example.com">
        <button class="btn primary full" id="go" type="submit">Continue with email</button>
      </form>
      <p class="auth-fine">We'll email you a magic link to sign in. No password needed.</p>`}
    </div>
  </div>`;
  if (!cloudEnabled) return () => {};

  const card = $('#card', root);
  $('#google', root)?.addEventListener('click', async () => {
    try { await signInWithGoogle(); } catch (e) { toast(e.message, 'error', 4000); }
  });
  const form = $('#form', root), email = $('#email', root), go = $('#go', root);
  setTimeout(() => email.focus(), 60);
  form.onsubmit = async e => {
    e.preventDefault();
    const addr = email.value.trim(); if (!addr) return;
    go.disabled = true; go.textContent = 'Sending…';
    try {
      await signInWithEmail(addr);
      card.innerHTML = `${LOGO_SVG(40)}<h1>Check your email</h1>
        <p class="auth-sub">We sent a sign-in link to <b>${esc(addr)}</b>.<br>Open it on this device to continue.</p>
        <button class="btn full" id="again">Use a different email</button>`;
      $('#again', root).onclick = () => mountLogin(root, { home });
    } catch (err) {
      go.disabled = false; go.textContent = 'Continue with email';
      toast(/rate|limit|seconds/i.test(err.message) ? 'Too many sign-in emails. Wait a minute and try again.' : err.message, 'error', 5000);
    }
  };
  return () => {};
}
