// One-time Facebook Page setup. Needs FB_APP_ID, FB_APP_SECRET, FB_USER_TOKEN (short-lived, from Graph API Explorer
// with pages_show_list, pages_read_engagement, pages_manage_posts, read_insights) and optionally FB_PAGE_ID in secrets/publish.env.
// Run: node publish/facebook-auth.mjs
// Turns it into a long-lived Page token, saves FB_PAGE_TOKEN + FB_PAGE_ID, and deletes FB_USER_TOKEN. Nothing is printed.
import { readEnv, writeEnv, need, CFG } from './env.mjs';

const env = readEnv(); need(env, ['FB_APP_ID', 'FB_APP_SECRET', 'FB_USER_TOKEN']);
const G = `https://graph.facebook.com/${CFG.publish.facebook.graphVersion}`;

const long = await (await fetch(`${G}/oauth/access_token?` + new URLSearchParams({
  grant_type: 'fb_exchange_token', client_id: env.FB_APP_ID, client_secret: env.FB_APP_SECRET, fb_exchange_token: env.FB_USER_TOKEN }))).json();
if (!long.access_token) throw new Error('Token exchange failed: ' + (long.error?.message || 'unknown'));

const pages = await (await fetch(`${G}/me/accounts?fields=id,name,access_token,tasks&limit=100&access_token=${encodeURIComponent(long.access_token)}`)).json();
if (!pages.data?.length) throw new Error('No Pages found. Did you grant pages_show_list and select your Page? ' + (pages.error?.message || ''));
const page = env.FB_PAGE_ID ? pages.data.find(p => p.id === env.FB_PAGE_ID) : pages.data.length === 1 ? pages.data[0] : null;
if (!page) {
  console.log('Several Pages found. Put the right FB_PAGE_ID in secrets/publish.env and run again:');
  for (const p of pages.data) console.log(`  ${p.id}  ${p.name}`);
  process.exit(1);
}
writeEnv({ FB_PAGE_ID: page.id, FB_PAGE_TOKEN: page.access_token, FB_USER_TOKEN: null });
console.log(`Facebook connected to Page "${page.name}" (${page.id}). Long-lived Page token saved; short user token removed.`);
