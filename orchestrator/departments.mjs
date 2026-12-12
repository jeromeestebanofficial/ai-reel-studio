import { fileURLToPath } from 'node:url';

// Non-reel departments of the AI Office: rooms, employees and the task pipelines they run.
// Reels keep their own pipeline (roster.mjs STAGES); everything else is a "task" run by orchestrator/task.mjs.

export const EXTRA_ROOMS = [
  { id: 'social',    name: 'Social Media HQ', color: '#F43F5E', grid: [3, 2], dept: 'social' },
  { id: 'dev',       name: 'Dev Studio',      color: '#22C55E', grid: [0, 3], dept: 'dev' },
  { id: 'assistant', name: 'Assistant Desk',  color: '#F97316', grid: [1, 3], dept: 'assistant' },
  { id: 'career',    name: 'Career Office',   color: '#3B82F6', grid: [2, 3], dept: 'career' },
  { id: 'cafe',      name: 'Cafeteria',       color: '#A16207', grid: [3, 3], amenity: true },
  { id: 'reception', name: 'Reception',       color: '#8B5CF6', grid: [2, 4], amenity: true },
];

export const EXTRA_AGENTS = [
  // the Front Desk: talks to the owner first, clarifies every request, then hands it to the right room (server/frontdesk.mjs)
  { id: 'receptionist',      name: 'Front Desk',          room: 'reception', prompt: 'receptionist.md',      color: '#8B5CF6' },
  { id: 'dev_lead',          name: 'Dev Lead',            room: 'dev',       prompt: 'dev-lead.md',          color: '#22C55E' },
  { id: 'dev_reviewer',      name: 'Code Reviewer',       room: 'dev',       prompt: 'dev-reviewer.md',      color: '#16A34A' },
  { id: 'exec_assistant',    name: 'Executive Assistant', room: 'assistant', prompt: 'exec-assistant.md',    color: '#F97316' },
  { id: 'job_scout',         name: 'Job Scout',           room: 'career',    prompt: 'job-scout.md',         color: '#3B82F6' },
  { id: 'career_coach',      name: 'Career Coach',        room: 'career',    prompt: 'career-coach.md',      color: '#60A5FA' },
  { id: 'social_manager',    name: 'Social Media Manager', room: 'social',   prompt: 'social-manager.md',    color: '#F43F5E' },
  { id: 'community_manager', name: 'Community Manager',   room: 'social',    prompt: 'community-manager.md', color: '#FB7185' },
];

// Gmail + Calendar go through the office's OWN Google connection (tools/google.mjs), not a claude.ai connector,
// so they keep working when the Claude Code account changes or a free model does the job. Read + drafts only.
const GTOOL = `node "${fileURLToPath(new URL('../tools/google.mjs', import.meta.url))}"`;
export const GOOGLE_HOWTO = `Email & calendar tool (the office's own Google account; run it with Bash, output is JSON):
  ${GTOOL} inbox [--box unread|important|starred|sent] [--q "<gmail search, e.g. newer_than:2d>"] [--max 30]
  ${GTOOL} read <messageId>
  ${GTOOL} draft <messageId> --file <reply.txt>   (saves a reply DRAFT in Gmail; there is no send command)
  ${GTOOL} calendar [--days 7]
Do NOT use claude.ai Gmail/Calendar connectors. If the tool says Google is not connected, write that in result.md and stop.`;

// kinds: what the owner can ask each department for. steps run in order, each by one agent.
export const DEPARTMENTS = {
  dev: {
    name: 'Development', room: 'dev', icon: '⌨', tier: 'claude:sonnet',
    fields: ['project', 'request'],
    kinds: {
      build:  { label: 'Build / fix something', steps: [
        { agent: 'dev_lead', task: 'Do the request in the project folder named in job.json. Make small, safe changes, run the project\'s tests or a quick check if one exists, and write out/dev-lead.md: what you changed (file list), how you checked it, anything left to do.' },
        { agent: 'dev_reviewer', task: 'Review what Dev Lead changed for this request (read out/dev-lead.md, then the changed files). Fix only clear bugs. Write out/review.md with findings, then write result.md: a short owner summary (what was done, how to try it, risks).' } ] },
      review: { label: 'Review / explain code', steps: [
        { agent: 'dev_reviewer', task: 'Read the project folder named in job.json and answer the request WITHOUT changing any file. Write result.md for the owner.' } ] },
    },
  },
  assistant: {
    name: 'Calendar & Email', room: 'assistant', icon: '✉', tier: 'claude:haiku', howto: GOOGLE_HOWTO,
    fields: ['request'],
    kinds: {
      triage:   { label: 'Triage my inbox', steps: [
        { agent: 'exec_assistant', task: 'Triage the owner\'s Gmail inbox from the last 2 days: group threads into Urgent / Reply soon / FYI / Ignore, one line each with sender and why. For each "Urgent" or "Reply soon" thread, create a Gmail DRAFT reply in the owner\'s voice (never send). Write result.md with the triage table and the list of drafts you created.' } ] },
      day:      { label: 'Plan my day', steps: [
        { agent: 'exec_assistant', task: 'Read today\'s and tomorrow\'s Google Calendar events (if the calendar tool is unavailable, say so) and the inbox for anything time-sensitive. Write result.md: a time-blocked plan for today with focus blocks, breaks and lunch (protect work-life balance: nothing after the owner\'s evening cut-off), plus conflicts and prep needed.' } ] },
      custom:   { label: 'Other request', steps: [
        { agent: 'exec_assistant', task: 'Do the request in job.json. You may read email/calendar and create email DRAFTS; never send, delete or accept/decline anything. Write result.md for the owner.' } ] },
    },
  },
  career: {
    name: 'Job Hunting', room: 'career', icon: '💼', tier: 'claude:haiku',
    fields: ['request'],
    kinds: {
      hunt:   { label: 'Hunt jobs for me', steps: [
        { agent: 'job_scout', task: 'Read the owner profile (path in job.json "careerProfile") and their search preferences in job.json "request". Search the web for 8-15 CURRENT, real job openings that fit it (job boards, company career pages; respect location/remote/salary preferences). Skip every posting whose URL is already listed in the file at job.json "knownLeads" (jobs the owner has already seen). Open each posting to confirm it is live. Write leads.json: [{"title","company","location","remote":true|false,"salary","url","posted","fit":0-100,"why":"one sentence on why it fits","gaps":"one sentence on what is missing"}] and out/scout.md with a ranked table.' },
        { agent: 'career_coach', task: 'Read the owner profile and leads.json. For the top 3 leads by fit, write out/apply-<company>.md: tailored cover letter + 5 resume bullet tweaks + 3 likely interview questions with answer outlines. Write result.md: ranked shortlist with links and what to do next. Never apply or submit anything.' } ] },
      apply:  { label: 'Application kit for one job', steps: [
        { agent: 'career_coach', task: 'The request in job.json describes one job posting (title, company, URL). Open the posting, read the owner profile, and write result.md: a tailored cover letter (under 250 words), 5 resume bullet tweaks for this posting, the key words to mirror, and 5 likely interview questions with answer outlines. Never apply or submit anything.' } ] },
      prep:   { label: 'Interview prep', steps: [
        { agent: 'career_coach', task: 'Using the owner profile and the request (company / role), research the company and write result.md: company brief, 10 likely questions with STAR answer outlines from the owner\'s experience, questions to ask them, and a 30-minute prep plan.' } ] },
      resume: { label: 'Improve my resume', steps: [
        { agent: 'career_coach', task: 'Read the owner profile (which includes their resume) and the request. Write result.md: a rewritten, ATS-friendly resume in Markdown plus a list of what changed and why.' } ] },
    },
  },
  social: {
    name: 'Social Media', room: 'social', icon: '📣', tier: 'free',
    fields: ['request'],
    kinds: {
      week:     { label: 'Plan this week\'s posts (FB + YT)', steps: [
        { agent: 'social_manager', task: 'Read the latest analytics (path in job.json "analytics") and the owner\'s niche. Write result.md: a 7-day content calendar for the Facebook Page and YouTube channel (day, platform, format, hook, caption draft, best time to post, hashtags), plus 3 community-engagement ideas. Drafts only; never post.' } ] },
      comments: { label: 'Reply plan for comments', steps: [
        { agent: 'community_manager', task: 'Read the latest analytics data (path in job.json "analytics"; it may contain comments). Write result.md: suggested replies to the most important comments/questions in the brand voice, comments to pin, and anything that needs the owner (complaints, collabs). Never post.' } ] },
      audit:    { label: 'Channel health check', steps: [
        { agent: 'social_manager', task: 'Using the latest analytics, audit the YouTube channel and Facebook Page: what is working, what is not, 5 concrete experiments for the next 2 weeks with success metrics. Write result.md.' } ] },
      custom:   { label: 'Other request', steps: [
        { agent: 'social_manager', task: 'Do the request in job.json for the owner\'s Facebook Page and YouTube channel. Drafts and plans only; never post. Write result.md.' } ] },
    },
  },
};

// tier per new agent (studio.config.json agentTier still wins if set)
export const DEPT_TIER = Object.fromEntries(Object.values(DEPARTMENTS).flatMap(d =>
  Object.values(d.kinds).flatMap(k => k.steps.map(s => [s.agent, d.tier]))));
