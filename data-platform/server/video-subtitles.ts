import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SubtitleCue } from '../src/components/VideoSubtitles';
import { canAccessVideoSubtitles } from '../src/utils/subtitleAccess';

type TranslationLanguage = 'en' | 'ja';
const lifetime = 15 * 60_000;
const tickets = new Map<string, { cues: SubtitleCue[]; session: string; expires: number; path: string }>();
const jobs = new Map<string, Promise<string[]>>();
const cacheDir = process.env.STATE_DIRECTORY;

export async function sessionHasSubtitleAccess(upstream: string, session?: string) {
    if (!session) return false;
    try {
        const response = await fetch(upstream + '/api/auth/me', {
            headers: { Authorization: session, 'X-BeeEVAL-Website': '1' },
            redirect: 'error',
            signal: AbortSignal.timeout(3000),
        });
        return response.ok && canAccessVideoSubtitles(await response.json());
    } catch {
        return false;
    }
}

function hash(value: string) {
    return createHash('sha256').update(value).digest('hex');
}

export function subtitleTicket(path: string, cues: SubtitleCue[], session?: string) {
    if (!session || !cacheDir || !cues.some(cue => cue.text.zh?.trim()) ||
        ['en', 'ja'].every(lang => cues.every(cue => cue.text[lang as TranslationLanguage]))) return;
    const now = Date.now();
    for (const [id, ticket] of tickets) if (ticket.expires <= now) tickets.delete(id);
    if (tickets.size >= 4096) tickets.delete(tickets.keys().next().value!);
    const id = randomUUID();
    tickets.set(id, { path, cues, session: hash(session), expires: now + lifetime });
    return id;
}

async function parseRequest(req: IncomingMessage) {
    let body = '';
    for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 1024) return null;
    }
    try { return JSON.parse(body); } catch { return null; }
}

export async function handleSubtitleTranslation(
    req: IncomingMessage,
    res: ServerResponse,
    upstream: string,
    session?: string,
) {
    function respond(status: number, data: object) {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
        res.end(JSON.stringify(data));
    }
    if (req.method !== 'POST') return respond(405, {});
    if (!session) return respond(401, {});
    const body = await parseRequest(req);
    const lang = body?.language;
    if (lang !== 'en' && lang !== 'ja') return respond(400, {});
    const ticket = typeof body.ticket === 'string' ? tickets.get(body.ticket) : undefined;
    if (!ticket || ticket.expires <= Date.now() || ticket.session !== hash(session)) return respond(403, {});
    if (!await sessionHasSubtitleAccess(upstream, session)) return respond(403, {});
    const { cues } = ticket;
    if (cues.length > 120 || !cacheDir) return respond(422, {});
    const key = hash(JSON.stringify([ticket.path, lang, cues]));
    const path = join(cacheDir, key + '.json');
    try {
        const cached = JSON.parse(await readFile(path, 'utf8'));
        if (Array.isArray(cached) && cached.length === cues.length && cached.every(value => typeof value === 'string')) {
            return respond(200, { lines: cached });
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Could not read the subtitle translation cache');
    }

    let job = jobs.get(key);
    if (!job) {
        if (jobs.size >= 3) return respond(429, {});
        job = (async () => {
            const lines = cues.map(cue => cue.text[lang as TranslationLanguage] || '');
            const pending = new Map<string, number[]>();
            cues.forEach((cue, i) => {
                const text = cue.text.zh?.trim();
                if (lines[i] || !text) return;
                const indexes = pending.get(text) ?? [];
                indexes.push(i);
                pending.set(text, indexes);
            });
            const tasks = [...pending];
            const deadline = Date.now() + 55_000;
            async function translate() {
                while (tasks.length) {
                    const [text, indexes] = tasks.shift()!;
                    const time = deadline - Date.now();
                    if (text.length > 1000 || time <= 0) throw new Error('Subtitle translation limit');
                    const reply = await fetch(upstream + '/api/translate', {
                        method: 'POST',
                        headers: { Authorization: session!, 'Content-Type': 'application/json', 'X-BeeEVAL-Website': '1' },
                        body: JSON.stringify({ text, target_lang: lang }),
                        signal: AbortSignal.timeout(Math.min(time, 20_000)),
                    });
                    if (!reply.ok) throw new Error('Subtitle translation failed');
                    const data = await reply.json();
                    const translated = typeof data.translated === 'string' ? data.translated.trim() : '';
                    const unchangedChinese = lang === 'en' && translated === text && /\p{Script=Han}/u.test(text);
                    if (!translated || unchangedChinese || data.target_lang !== lang) throw new Error('Invalid subtitle translation');
                    indexes.forEach(i => { lines[i] = translated; });
                }
            }
            const outcomes = await Promise.allSettled([translate(), translate()]);
            if (outcomes.some(result => result.status === 'rejected')) throw new Error('Incomplete subtitle track');
            const staging = path + '.' + randomUUID();
            await writeFile(staging, JSON.stringify(lines), { mode: 0o600 });
            await rename(staging, path);
            return lines;
        })().finally(() => jobs.delete(key));
        jobs.set(key, job);
    }
    try { respond(200, { lines: await job }); }
    catch { respond(503, {}); }
}
