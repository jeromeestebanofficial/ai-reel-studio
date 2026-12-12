import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKFLOWS = path.join(ROOT, 'orchestrator', 'workflows');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'studio.config.json'), 'utf8'));
const env = process.env;

if (env.PORT) cfg.port = +env.PORT;
cfg.host = env.HOST || cfg.host || '127.0.0.1';
cfg.projectsRoot = path.resolve(ROOT, env.PROJECTS_ROOT || cfg.projectsRoot);
cfg.openMontage = path.resolve(ROOT, env.OPENMONTAGE_DIR || cfg.openMontage);
cfg.assetLibrary = path.resolve(ROOT, env.ASSET_LIBRARY_DIR || path.join(cfg.projectsRoot, '3d-library'));
cfg.opencodeBin = env.OPENCODE_BIN || cfg.opencodeBin;
if (env.DAILY_RUN_TIME) cfg.dailyRunTime = env.DAILY_RUN_TIME;
if (env.TZ_STUDIO) cfg.timezone = env.TZ_STUDIO;
cfg.dataDir = env.DATA_DIR ? path.resolve(env.DATA_DIR) : ROOT;     // jobs/, secrets/, history.json live here
cfg.jobsDir = path.join(cfg.dataDir, 'jobs');
cfg.publish.secretsFile = env.SECRETS_FILE || path.join(cfg.dataDir, cfg.publish.secretsFile);

// owner settings saved from the Settings screen (persist in DATA_DIR, override studio.config.json)
cfg.settingsFile = path.join(cfg.dataDir, 'settings.json');
try {
  const s = JSON.parse(fs.readFileSync(cfg.settingsFile, 'utf8'));
  if (s.youtube) Object.assign(cfg.publish.youtube, s.youtube);
  if (s.facebook) Object.assign(cfg.publish.facebook, s.facebook);
  if (s.archive) cfg.publish.archive = { ...(cfg.publish.archive || {}), ...s.archive };
  if (typeof s.onApprove === 'boolean') cfg.publish.onApprove = s.onApprove;
  if (Array.isArray(s.niche)) cfg.niche = s.niche;
  if (typeof s.region === 'string') cfg.region = s.region;
  if (typeof s.autopilot === 'boolean') cfg.autopilot = s.autopilot;
  if (s.dailyRunTime) cfg.dailyRunTime = s.dailyRunTime;
  if (s.analyzeTime) cfg.analyzeTime = s.analyzeTime;
} catch {}

export const CFG = cfg;
