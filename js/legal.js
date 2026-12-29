// #/privacy and #/terms. Plain descriptions of what Zhorts really does with data, kept next to the code that does it:
// update these when a new service or data flow is added. Not legal advice; have them reviewed before launch.
import { esc } from './util.js';
import { CONTACT_EMAIL, BILLING } from './config.js';
import { headerHTML, footerHTML, bindHeader } from './marketing.js';
import { legalPages, lang } from './i18n.js';

const UPDATED = '29 December 2026';
// In another language the whole page comes from its dictionary (js/lang/et.js): change it there too.
const translated = page => {
  const L = legalPages(); if (!L) return null;
  return L[page]({ updated: new Date(UPDATED + ' 12:00').toLocaleDateString(lang(), { day: 'numeric', month: 'long', year: 'numeric' }), contact: L.contact(esc(CONTACT_EMAIL)), billing: BILLING });
};
const contact = () => CONTACT_EMAIL
  ? `email <a href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a>`
  : 'contact us (a contact address will be listed here)';

const PRIVACY = () => `
  <h1 class="z-h1">Privacy Policy</h1>
  <p class="z-legal-date">Last updated ${UPDATED}</p>
  <p>This page explains what Zhorts collects when you use it, why, and who else handles it. Zhorts is in early access, and this page will change as the product does.</p>

  <h2>What we collect</h2>
  <ul>
    <li><b>Your account.</b> Your email address and a password. The password is stored only as a hash by our login provider; we never see it.</li>
    <li><b>Your projects.</b> Project names, scripts, captions, edit history and settings, so you can open them on any device.</li>
    <li><b>Your media.</b> Video, photo and audio files you add to a project are uploaded to private storage that only your account can read. Files over 1 GB stay on your device only.</li>
    <li><b>AI usage.</b> For each AI request we record when it happened, which model handled it, how many tokens or seconds it used, what it cost and how many credits it took. We use this to bill credits and to spot problems. The answer itself is kept for about a day, so that a lost connection doesn't cost you twice.</li>
    <li><b>A technical log.</b> The app notes what it did and what went wrong, and sends that to our server when you are logged in: error messages, how long edits, uploads and exports took, which AI models answered, and your kind of device and browser. We use it only to find and fix problems. It holds nothing you say, type or film, and no names of your files or projects. It is kept for about 30 days.</li>
    <li><b>Your taste.</b> What you say in the chat that you like or don't like, and the look of the videos you export, so that new videos suit you better. It is stored with your account, sent along with your AI edits, and you can see and remove it in AI settings.</li>
    <li><b>In your browser.</b> Projects and media are also kept in your browser's local storage and IndexedDB so the editor is fast and works offline. If you add your own Claude API key, it is stored only in your browser.</li>
  </ul>
  <p>We count visits to the site: how many there were, to which page, in which language and from which site people came. These are plain numbers, kept without a cookie and without anything that points to you.</p>
  <p>We don't use advertising or analytics trackers, and we don't sell your data.</p>

  <h2>Who else handles your data</h2>
  <ul>
    <li><b>Supabase</b> hosts accounts, the project database, media storage and the server that runs AI requests.</li>
    <li><b>DeepSeek</b> receives the text of an AI edit (your prompt, scripts, captions and project details) and, for transcription, short audio segments from your clips.</li>
    <li><b>RunPod</b> runs our Estonian speech server. It receives the speech from your clips when you choose Estonian as the spoken language.</li>
    <li><b>OpenRouter</b> passes some AI steps to other model providers (such as OpenAI, Anthropic, Alibaba Qwen, Google and Meta), depending on the model chosen. For the steps that look at your footage, a few still frames from your clips are sent.</li>
    <li><b>Anthropic</b> also receives your project details directly from your browser if you add your own Claude API key.</li>
    ${BILLING ? `<li><b>Stripe</b> and its company <b>Link</b> sell our paid plans and process the payments. They receive your email address and the payment and billing details you enter at checkout. We see your plan and payment status, never your card number.</li>
    ` : ''}<li><b>Google Fonts</b> serves the site's fonts, and <b>YouTube</b> provides a video's title and thumbnail when you paste a YouTube link. Both see your IP address when your browser loads them.</li>
  </ul>
  <p>These providers process data to run Zhorts for you. Their own privacy policies apply to how they handle it.</p>

  <h2>How long we keep it</h2>
  <p>We keep your projects and media until you delete them or your account. Deleting a project removes it from your account. Credit history is kept while your account exists.</p>

  <h2>Your choices and rights</h2>
  <p>You can see, change or delete your projects at any time. To get a copy of your data, correct it, or delete your account and everything in it, ${contact()}. If you are in the EU, UK or a similar jurisdiction, you also have the right to object to processing and to complain to your data protection authority.</p>

  <h2>Children</h2>
  <p>Zhorts is not meant for children under 16, and we don't knowingly collect their data.</p>`;

const TERMS = () => `
  <h1 class="z-h1">Terms of Service</h1>
  <p class="z-legal-date">Last updated ${UPDATED}</p>
  <p>These terms apply when you use Zhorts. By creating an account or using the editor, you agree to them.</p>

  <h2>Early access</h2>
  <p>Zhorts is in early access. Features can change, break or be removed, and the service is provided as is, without warranties. Keep your own copies of footage and exports that matter to you.</p>

  <h2>Your account</h2>
  <p>You need an account to edit. Keep your password private; you are responsible for what happens under your account. Give us a real email address so you can recover it.</p>

  <h2>Your content</h2>
  <p>You keep all rights to the videos, audio, images and text you bring to Zhorts and to the videos you make with it. You give us permission to store, process and send your content to the providers listed in the <a href="#/privacy">Privacy Policy</a>, only as needed to run the editor for you.</p>
  <p>Only upload content you own or have permission to use, including videos from YouTube. Don't use Zhorts to make content that is illegal, infringes someone else's rights, harasses people, or impersonates someone.</p>

  <h2>AI output</h2>
  <p>Edits, scripts, captions and graphics made by AI can be wrong or unexpected. Check your video before you publish it; you are responsible for what you post.</p>

  <h2>Credits and plans</h2>
  <p>AI edits use credits. Free accounts get a monthly allowance that resets each month and doesn't roll over. Credits have no cash value and can't be transferred.${BILLING ? '' : " Paid plans aren't available yet; when they are, their prices and terms will be shown before you pay."}</p>
  ${BILLING ? `<p>Paid plans are monthly subscriptions sold through Link, a Stripe company, which is the seller shown at checkout. VAT or sales tax is added to the price where it applies, and checkout shows the total before you pay. They renew every month until you cancel. You can cancel at any time under Manage billing on the <a href="#/pricing">Pricing page</a>; you keep the plan until the end of the period you paid for, and then go back to Free. A paid plan's monthly credits refill when it renews and don't roll over. Nothing here limits your right to withdraw from or cancel a purchase under consumer law.</p>` : ''}

  <h2>Fair use</h2>
  <p>Don't try to break, overload or get around the limits of the service, use the AI for things unrelated to editing your videos, or create accounts in bulk. We may suspend accounts that do.</p>

  <h2>Ending your account</h2>
  <p>You can stop using Zhorts at any time. To delete your account and its data, ${contact()}. We may close accounts that break these terms.</p>

  <h2>Liability</h2>
  <p>To the extent the law allows, Zhorts isn't liable for indirect or consequential losses, or for lost content, revenue or data. Nothing here limits rights you have under consumer law that can't be waived.</p>

  <h2>Changes</h2>
  <p>We may update these terms. If a change is significant, we'll tell you in the app or by email before it applies.</p>`;

export function mountLegal(root, page) {
  root.innerHTML = `
  <div class="landing z">
    ${headerHTML(page)}
    <article class="z-wrap z-legal">${translated(page === 'terms' ? 'terms' : 'privacy') || (page === 'terms' ? TERMS() : PRIVACY())}</article>
    ${footerHTML()}
  </div>`;
  bindHeader(root);
  return () => {};
}
