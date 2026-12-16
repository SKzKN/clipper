// #/privacy and #/terms. Plain descriptions of what Zhorts really does with data, kept next to the code that does it:
// update these when a new service or data flow is added. Not legal advice; have them reviewed before launch.
import { esc } from './util.js';
import { CONTACT_EMAIL } from './config.js';
import { headerHTML, footerHTML, bindHeader } from './marketing.js';

const UPDATED = '15 December 2026';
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
    <li><b>Your media.</b> Video, photo and audio files you add to a project are uploaded to private storage that only your account can read. Files over 50 MB stay on your device only.</li>
    <li><b>AI usage.</b> For each AI request we record when it happened, which model handled it, how many tokens or seconds it used, what it cost and how many credits it took. We use this to bill credits and to spot problems.</li>
    <li><b>In your browser.</b> Projects and media are also kept in your browser's local storage and IndexedDB so the editor is fast and works offline. If you add your own Claude API key, it is stored only in your browser.</li>
    <li><b>Your YouTube channel, if you connect it.</b> When you choose Connect YouTube, Google asks whether Zhorts may use your YouTube account. Zhorts then reads your channel's name and picture, your latest uploads, and the captions of a video you pick. The access lasts about an hour, is kept only in that browser tab and never reaches our servers. The captions you use are saved with the project as its transcript. You can disconnect in the link box, or remove Zhorts at <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener">myaccount.google.com/permissions</a>.</li>
  </ul>
  <p>Zhorts's use of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements. Zhorts never changes, uploads or deletes anything on your channel, and YouTube data is used only to make your Shorts. Use of YouTube is also subject to the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a> and the <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>.</p>
  <p>We don't use advertising or analytics trackers, and we don't sell your data.</p>

  <h2>Who else handles your data</h2>
  <ul>
    <li><b>Supabase</b> hosts accounts, the project database, media storage and the server that runs AI requests.</li>
    <li><b>DeepSeek</b> receives the text of an AI edit (your prompt, scripts, captions and project details) and, for transcription, short audio segments from your clips.</li>
    <li><b>OpenRouter</b> passes some AI steps to other model providers (such as OpenAI, Alibaba Qwen, Google and Meta), depending on the model chosen. For the step that looks at your footage, a few still frames from your clips are sent.</li>
    <li><b>Anthropic</b> receives your project details only if you add your own Claude API key, and then directly from your browser.</li>
    <li><b>Google Fonts</b> serves the site's fonts, and <b>YouTube</b> provides a video's title and thumbnail when you paste a YouTube link. Both see your IP address when your browser loads them.</li>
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
  <p>AI edits use credits. Free accounts get a monthly allowance that resets each month and doesn't roll over. Credits have no cash value and can't be transferred. Paid plans aren't available yet; when they are, their prices and terms will be shown before you pay.</p>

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
    <article class="z-wrap z-legal">${page === 'terms' ? TERMS() : PRIVACY()}</article>
    ${footerHTML()}
  </div>`;
  bindHeader(root);
  return () => {};
}
