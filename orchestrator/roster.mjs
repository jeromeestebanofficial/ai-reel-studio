// Office employees, their rooms and the reel production stages they own.
import path from 'node:path';
import { WORKFLOWS } from './config.mjs';
import { EXTRA_ROOMS, EXTRA_AGENTS } from './departments.mjs';
export const ROOMS = [
  { id: 'exec',     name: 'Executive Room',  color: '#8B5CF6', grid: [0, 0] },
  { id: 'research', name: 'Research Lab',    color: '#0EA5E9', grid: [1, 0] },
  { id: 'script',   name: 'Script Room',     color: '#F59E0B', grid: [2, 0] },
  { id: 'scenes',   name: 'Scene Studio 3D', color: '#10B981', grid: [0, 1] },
  { id: 'lounge',   name: 'Lounge',          color: '#64748B', grid: [1, 1] },
  { id: 'voice',    name: 'Recording Booth', color: '#EC4899', grid: [2, 1] },
  { id: 'edit',     name: 'Edit Suite',      color: '#6366F1', grid: [0, 2] },
  { id: 'qa',       name: 'Quality Control', color: '#EF4444', grid: [1, 2] },
  { id: 'owner',    name: 'Owner Approval',  color: '#EAB308', grid: [2, 2] },
  { id: 'analytics', name: 'Analytics Lab',  color: '#06B6D4', grid: [3, 1] },
  { id: 'checker',  name: 'Content Checker', color: '#14B8A6', grid: [3, 0] },
  ...EXTRA_ROOMS,
];

export const AGENTS = [
  { id: 'producer',        name: 'Executive Producer', room: 'exec',     prompt: 'producer.md',        color: '#8B5CF6' },
  { id: 'format_director', name: 'Format Director',    room: 'exec',     prompt: 'format-director.md', color: '#A78BFA' },
  { id: 'researcher',      name: 'Researcher',         room: 'research', prompt: 'researcher.md',      color: '#0EA5E9' },
  { id: 'scriptwriter',    name: 'Scriptwriter',       room: 'script',   prompt: 'scriptwriter.md',    color: '#F59E0B' },
  { id: 'scene_director',  name: 'Scene Director',     room: 'scenes',   prompt: 'scene-director.md',  color: '#10B981' },
  { id: 'voice_artist',    name: 'Voice Artist',       room: 'voice',    prompt: 'voice-artist.md',    color: '#EC4899' },
  { id: 'editor',          name: 'Video Editor',       room: 'edit',     prompt: 'editor.md',          color: '#6366F1' },
  { id: 'qa',              name: 'QA Inspector',       room: 'qa',       prompt: 'qa.md',              color: '#EF4444' },
  { id: 'analyst',         name: 'Video Analyst',      room: 'analytics', prompt: 'analyst.md',        color: '#06B6D4' },
  { id: 'checker',         name: 'Content Checker',    room: 'checker',  prompt: 'checker.md',         color: '#14B8A6' },
  { id: 'publisher',       name: 'Publisher',          room: 'owner',    prompt: null,                 color: '#EAB308' },
  ...EXTRA_AGENTS,
];

const OWNER_NOTE = 'If owner_notes.md exists, apply every note in it first.';

// qa: name of the QA gate that must PASS before the next stage starts.
export const STAGES = [
  { id: 'brief',    agent: 'producer',        out: ['brief.json'],
    task: `Write brief.json for today's reel. ${OWNER_NOTE}` },
  { id: 'route',    agent: 'format_director', out: ['route.json'],
    task: `Read brief.json and decide the format; write route.json. ${OWNER_NOTE}` },
  { id: 'research', agent: 'researcher',      out: ['research.md'],
    task: `Research the topic in brief.json; write research.md. ${OWNER_NOTE}` },
  { id: 'script',   agent: 'scriptwriter',    out: ['script.md'], qa: 'script',
    task: `Write script.md. ${OWNER_NOTE}` },
  // clip-mix reels only: fetch the YouTube inserts and stop for the owner's approval BEFORE any scene is built
  { id: 'clips',    agent: 'scene_director',  out: ['inserts/inserts.json', 'inserts/preview.mp4'], clipMixOnly: true, ownerGate: true,
    task: `CLIPS STAGE (clip-mix reel). Do NOT build scenes yet. Follow the "Clips" section of "${path.join(WORKFLOWS, '_clipmix.md')}": download every insert in the script's Inserts plan into inserts/, check each one, then make inserts/preview.mp4 (the clip reel the owner approves). ${OWNER_NOTE}` },
  { id: 'scenes',   agent: 'scene_director',  out: ['scenes.json'], qa: 'scenes',
    task: `Build the scenes and review contact sheets; write scenes.json and scenes/sheet_*.png. ${OWNER_NOTE}` },
  { id: 'sound',    agent: 'voice_artist',    out: ['audio/narration.mp3'], qa: 'sound',
    task: `Generate narration, music and timing into audio/. ${OWNER_NOTE}` },
  { id: 'final',    agent: 'editor',          out: ['final/reel.mp4', 'final/thumbnail.png', 'final/post_facebook.md', 'final/post_youtube.md'], qa: 'final',
    task: `Render final/reel.mp4 and the finish pack. ${OWNER_NOTE}` },
];

export const STAGE_ROOM = Object.fromEntries(
  STAGES.map(s => [s.id, AGENTS.find(a => a.id === s.agent).room]));
