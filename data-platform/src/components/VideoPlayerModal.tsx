import React, { useEffect, useRef, useState } from 'react';
import { Loader2, X, Lock, Play, Pause, RefreshCw } from 'lucide-react';
import { signVideo, type VideoQuality } from '../api';
import { SERVER_URL } from '../config';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import VideoSubtitles, { type SubtitleCue } from './VideoSubtitles';
import { useBufferedPlayback } from '../hooks/useBufferedPlayback';
import { canAccessVideoSubtitles } from '../utils/subtitleAccess';

interface Props {
    open: boolean;
    videoPath: string | null;
    title?: string | null;
    onClose: () => void;
    /** Legacy viewer sample whitelist. Membership video access is authorized by the signing API. */
    allowTrial?: boolean;
    subtitles?: readonly SubtitleCue[];
}

type LoadPhase = 'idle' | 'signing' | 'requesting' | 'metadata' | 'buffering' | 'ready' | 'error';

const PHASE_KEYS: Record<LoadPhase, string> = {
    idle: '',
    signing: 'generating_link',
    requesting: 'requesting_video',
    metadata: 'received_preparing',
    buffering: 'buffering',
    ready: '',
    error: 'load_failed',
};

function safeDecode(value: string) {
    try { return decodeURIComponent(value); } catch { return value; }
}

function readableVideoTitle(title: string | null | undefined, videoPath: string, label: string, language: string) {
    const caption = safeDecode(title ?? '').trim();
    const storageName = /[\\/]|\.(?:mp4|mov|avi|mkv|webm|m4v|wmv|flv|m3u8)(?=$|[?#\s])|\b(?:null|undefined)\b/i;
    if (caption && !storageName.test(caption) && (language !== 'en' || !/\p{Script=Han}/u.test(caption))) {
        return caption;
    }

    const filename = safeDecode(videoPath).split(/[?#]/)[0].split(/[\\/]/).pop() ?? '';
    const caseId = filename.match(/^(\d+)(?=[\s_\-\u2010-\u2015.]|$)/)?.[1];
    return caseId ? `${label} · ${caseId}` : label;
}

/**
 * 通用视频弹窗。点击 markdown 链接 (.mp4) 时弹出，不离开当前页。
 *
 * 路径判断逻辑：以 / 开头的视为 NAS 路径，默认走 1080p 代理流；
 * 其他（含 http(s)://、相对路径）走 /api/video/stream，与 AskBeeEval 保持一致。
 *
 * 性能：
 * - NAS 默认 proxy，体积约为 4K 原片的 1/10~1/20，跨公网首开快很多
 * - preload="auto" 提前缓冲；只有用户点击才开始播放
 * - 分阶段加载提示（请求/元数据/缓冲/就绪），让用户感知到进度
 */
const VideoPlayerModal: React.FC<Props> = ({ open, videoPath, title, onClose, allowTrial = false, subtitles }) => {
    const { t, i18n } = useTranslation();
    const { user } = useAuth();
    const videoRef = useRef<HTMLVideoElement>(null);
    const [phase, setPhase] = useState<LoadPhase>('idle');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    // 弹窗打开时记录开始时间，让 progress 文案显示「已等待 Xs」
    const [openAt, setOpenAt] = useState<number>(0);
    const [, setNow] = useState<number>(0);

    // 签名 URL：每次打开都重新签，避免拿到过期 token
    const [signedUrl, setSignedUrl] = useState<string | null>(null);
    const [signedSubtitles, setSignedSubtitles] = useState<{ path: string; cues: readonly SubtitleCue[]; ticket?: string }>();
    const displayedSubtitles = subtitles ?? (signedSubtitles?.path === videoPath ? signedSubtitles.cues : undefined);

    const playback = useBufferedPlayback(videoRef, open ? signedUrl : null);
    const requestGeneration = useRef(0);
    // NAS：默认代理流；用户可切换原片
    const [quality, setQuality] = useState<Exclude<VideoQuality, 'auto'>>('proxy');
    const [proxyReady, setProxyReady] = useState(false);
    const [resolvedQuality, setResolvedQuality] = useState<'proxy' | 'original' | string>('proxy');
    // 播放出错时自动重签一次（token 过期 / proxy 瞬时 503）
    const resignOnceRef = useRef(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const stallRetriedRef = useRef(false);
    const resumeOnLoadRef = useRef(false);
    const qualitySeekRef = useRef<{ path: string; seconds: number } | null>(null);
    const playbackRef = useRef(playback);
    playbackRef.current = playback;
    const phaseRef = useRef(phase);
    phaseRef.current = phase;

    useEffect(() => {
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        if (open) {
            window.addEventListener('keydown', handleEsc);
        }
        return () => window.removeEventListener('keydown', handleEsc);
    }, [open, onClose]);

    // 打开新视频时重置为代理流
    useEffect(() => {
        if (open && videoPath) {
            setQuality('proxy');
            resignOnceRef.current = false;
            stallRetriedRef.current = false;
            resumeOnLoadRef.current = false;
            qualitySeekRef.current = null;
        }
    }, [open, videoPath]);

    // 核心效果：打开时 → 调 sign 拿带 token 的 URL；关闭时 → 暂停并清状态
    useEffect(() => {
        let cancelled = false;
        const generation = ++requestGeneration.current;
        if (open && videoPath) {
            setPhase('signing');
            setErrorMsg(null);
            setOpenAt(Date.now());
            setSignedUrl(null);

            // LLM 生成的 markdown 链接可能含 URL 编码的中文路径，解码后再签名，
            // 避免 sign 端点对已编码路径再次 quote() 导致双重编码 → NAS 404。
            const decodedPath = safeDecode(videoPath);

            // 启发式：以 / 开头视为 NAS 路径；其余按 local 处理
            const source = decodedPath.startsWith('/') ? 'nas' : 'local';
            const signQuality: VideoQuality = source === 'nas' ? quality : 'auto';
            signVideo(decodedPath, source, signQuality)
                .then((res) => {
                    if (cancelled || generation !== requestGeneration.current) return;
                    // 后端返回的是相对 URL，前端按 SERVER_URL 拼绝对（或保持相对）
                    const absolute = res.url.startsWith('http')
                        ? res.url
                        : `${SERVER_URL}${res.url}`;
                    setSignedUrl(absolute);
                    setSignedSubtitles({ path: videoPath, cues: res.subtitles ?? [], ticket: res.subtitle_ticket });
                    setResolvedQuality(res.quality || (source === 'nas' ? quality : 'original'));
                    setProxyReady(Boolean(res.proxy_ready));
                    setPhase('requesting');
                })
                .catch((err) => {
                    if (cancelled) return;
                    setPhase('error');
                    setErrorMsg(err?.response?.status === 403 ? t('video_access_denied') : t('sign_failed'));
                });
        } else {
            videoRef.current?.pause();
            setPhase('idle');
            setSignedUrl(null);
        }
        return () => {
            cancelled = true;
        };
    }, [open, videoPath, quality, loadAttempt, t]);

    useEffect(() => {
        if (open && signedUrl && resumeOnLoadRef.current) {
            resumeOnLoadRef.current = false;
            playbackRef.current.play();
        }
    }, [open, signedUrl]);

    // A media request can hang without raising a native error. Retry once after
    // 12 seconds without media progress, then show an explicit retry action.
    useEffect(() => {
        const video = videoRef.current;
        if (!open || !signedUrl || !video) return;
        let lastProgressAt = Date.now(), lastTime = video.currentTime, lastEnd = 0, lastReady = video.readyState;
        // Bytes may arrive before an MP4 exposes a buffered time range.
        const onNetworkProgress = () => { lastProgressAt = Date.now(); };
        video.addEventListener('progress', onNetworkProgress);
        const timer = window.setInterval(() => {
            const end = video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0;
            const now = Date.now();
            if (end !== lastEnd || video.currentTime !== lastTime || video.readyState > lastReady) {
                lastProgressAt = now;
            }
            lastEnd = end;
            lastTime = video.currentTime;
            lastReady = video.readyState;
            if (!playbackRef.current.requested || video.ended || phaseRef.current === 'error') {
                lastProgressAt = now;
                return;
            }
            if (now - lastProgressAt < 12000) return;
            lastProgressAt = now;
            if (!stallRetriedRef.current) {
                stallRetriedRef.current = true;
                resumeOnLoadRef.current = true;
                setLoadAttempt(n => n + 1);
            } else {
                playbackRef.current.pause();
                setPhase('error');
                setErrorMsg(t('video_connection_stalled'));
            }
        }, 1000);
        return () => {
            window.clearInterval(timer);
            video.removeEventListener('progress', onNetworkProgress);
        };
    }, [open, signedUrl, t]);

    // 「已等待 Xs」每秒更新一次，仅在还没就绪时跑
    useEffect(() => {
        if (phase === 'ready' || phase === 'idle' || phase === 'error') return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [phase]);

    if (!open || !videoPath) return null;

    // Explicit memberships use server-side video authorization; Trial signing validates the travel domain.
    if (user?.role === 'viewer' && !['trial', 'plus', 'pro'].includes(user?.membership_tier || '') && !allowTrial) {
        return (
            <div
                className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/60 backdrop-blur-sm p-4"
                onClick={onClose}
            >
                <div
                    className="bg-surface-raised rounded-2xl border border-ink/[0.08] shadow-2xl px-10 py-14 flex flex-col items-center gap-4 max-w-sm text-center relative"
                    onClick={(e) => e.stopPropagation()}
                >
                    <button onClick={onClose} className="absolute top-4 right-4 text-text-muted hover:text-text-primary">
                        <X className="w-5 h-5" />
                    </button>
                    <div className="w-16 h-16 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                        <Lock className="w-8 h-8 text-amber-700" />
                    </div>
                    <p className="text-base text-text-secondary">{t('trial_locked_video')}</p>
                </div>
            </div>
        );
    }

    const elapsedSec = phase === 'ready' || phase === 'idle' ? 0 : Math.floor((Date.now() - openAt) / 1000);
    const awaitingClick = Boolean(signedUrl && !playback.requested && phase !== 'error');
    const showOverlay = (phase !== 'ready' && phase !== 'idle') || playback.waiting;
    const displayTitle = readableVideoTitle(title, videoPath, t('video_evidence'), i18n.language.split('-')[0]);
    const isNas = Boolean(videoPath && (videoPath.startsWith('/') || videoPath.startsWith('%2F') || videoPath.startsWith('%2f')));

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/60 backdrop-blur-sm p-4"
            onClick={onClose}
        >
            <div
                className="bg-surface-overlay rounded-2xl shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-5 py-3 border-b border-ink/15 bg-surface-overlay gap-3">
                    <div className="text-text-primary font-medium truncate pr-2 min-w-0" data-video-preview-title>
                        {displayTitle}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {isNas && (
                            <>
                                <span className="hidden sm:inline text-[11px] px-2 py-0.5 rounded-full border border-ink/15 text-slate-700">
                                    {resolvedQuality === 'proxy'
                                        ? (proxyReady ? t('quality_proxy_ready') : t('quality_proxy'))
                                        : (quality === 'proxy' && !proxyReady
                                            ? t('quality_original_warming')
                                            : t('quality_original'))}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (videoPath && videoRef.current && Number.isFinite(videoRef.current.currentTime)) {
                                            qualitySeekRef.current = { path: videoPath, seconds: videoRef.current.currentTime };
                                        }
                                        setQuality((q) => (q === 'proxy' ? 'original' : 'proxy'));
                                    }}
                                    className="text-xs px-2.5 py-1 rounded-md border border-ink/15 text-slate-700 hover:bg-surface-overlay transition-colors"
                                >
                                    {quality === 'proxy' ? t('switch_to_original') : t('switch_to_proxy')}
                                </button>
                            </>
                        )}
                        <button
                            onClick={onClose}
                            className="text-slate-700 hover:text-text-primary p-1.5 rounded-full hover:bg-surface-overlay transition-colors"
                            aria-label="Close"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>
                <div className="flex-1 flex items-center justify-center bg-black overflow-hidden relative min-h-[240px]">
                    <video
                        ref={videoRef}
                        controls
                        preload="auto"
                        playsInline
                        src={signedUrl || undefined}
                        className={signedUrl ? "max-h-[62vh] w-full object-contain" : "max-h-[80vh] max-w-full"}
                        onLoadStart={() => setPhase('requesting')}
                        onLoadedMetadata={event => {
                            const position = qualitySeekRef.current;
                            if (position?.path === videoPath) {
                                const media = event.currentTarget;
                                if (Number.isFinite(media.duration)) {
                                    media.currentTime = Math.min(position.seconds, media.duration);
                                }
                                qualitySeekRef.current = null;
                            }
                            setPhase('metadata');
                        }}
                        onWaiting={() => setPhase('buffering')}
                        onCanPlay={() => {
                            setPhase('ready');
                        }}
                        onPlaying={() => setPhase('ready')}
                        onError={(e) => {
                            const v = e.currentTarget as HTMLVideoElement;
                            const code = v.error?.code;
                            const codeMsg: Record<number, string> = {
                                1: 'aborted',
                                2: 'network',
                                3: 'decode',
                                4: 'src not supported',
                            };
                            const msg = code ? codeMsg[code] || `code=${code}` : 'unknown';

                            // network/decode/src：自动重签一次（处理 token 过期或 proxy 瞬时不可用）
                            if (!resignOnceRef.current && videoPath && (code === 2 || code === 3 || code === 4)) {
                                resignOnceRef.current = true;
                                const generation = requestGeneration.current;
                                setPhase('signing');
                                setErrorMsg(null);
                                const decodedPath = safeDecode(videoPath);
                                const source = decodedPath.startsWith('/') ? 'nas' : 'local';
                                const signQuality: VideoQuality = source === 'nas' ? quality : 'auto';
                                signVideo(decodedPath, source, signQuality)
                                    .then((res) => {
                                        if (generation !== requestGeneration.current) return;
                                        const absolute = res.url.startsWith('http')
                                            ? res.url
                                            : `${SERVER_URL}${res.url}`;
                                        setSignedUrl(absolute);
                                        setSignedSubtitles({ path: videoPath, cues: res.subtitles ?? [], ticket: res.subtitle_ticket });
                                        setResolvedQuality(res.quality || (source === 'nas' ? quality : 'original'));
                                        setProxyReady(Boolean(res.proxy_ready));
                                        setPhase('requesting');
                                    })
                                    .catch((err) => {
                                        if (generation !== requestGeneration.current) return;
                                        setPhase('error');
                                        setErrorMsg(err?.response?.status === 403 ? t('video_access_denied') : msg);
                                    });
                                return;
                            }

                            setPhase('error');
                            setErrorMsg(msg);
                        }}
                    >
                        {t('browser_not_supported')}
                    </video>
                    {showOverlay && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 pointer-events-none">
                            {phase === 'error' ? (
                                <div className="text-red-700 text-sm font-medium">
                                    {t(PHASE_KEYS[phase])}
                                    {errorMsg ? `（${errorMsg}）` : ''}
                                </div>
                            ) : (
                                <>
                                    {!awaitingClick && <Loader2 className="w-8 h-8 text-white/80 animate-spin mb-2" />}
                                    <div className="text-white/90 text-sm font-medium">
                                        {awaitingClick ? t('video_click_to_start') : playback.waiting ? t('buffering_for_smooth_playback') : t(PHASE_KEYS[phase])}
                                    </div>
                                    <div className="text-white/50 text-xs mt-1 font-mono">
                                        {!awaitingClick && elapsedSec > 2 ? t('waited_seconds', { seconds: elapsedSec }) : ''}
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                    {phase === 'error' && (
                        <button type="button" onClick={() => {
                            stallRetriedRef.current = false;
                            resignOnceRef.current = false;
                            resumeOnLoadRef.current = true;
                            setLoadAttempt(n => n + 1);
                        }} className="absolute bottom-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-slate-900 shadow-lg">
                            <RefreshCw size={16} />{t('reload_video')}
                        </button>
                    )}
                    {signedUrl && phase !== 'error' && (!playback.requested || playback.waiting) && (
                        <div className="absolute inset-x-0 bottom-14 flex flex-col items-center gap-2 pointer-events-none">
                            <button type="button" onClick={playback.requested ? playback.pause : playback.play}
                                className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-slate-900 shadow-lg">
                                {playback.requested ? <Pause size={16} /> : <Play size={16} />}
                                {t(playback.requested ? 'cancel_pending_playback' : 'play_video')}
                            </button>
                            <span className="text-xs text-white/80 rounded bg-black/70 px-2 py-1">
                                {t('video_buffer_progress', { seconds: Math.floor(playback.ahead), target: Math.ceil(playback.target) })}
                            </span>
                        </div>
                    )}
                </div>
                {signedUrl && canAccessVideoSubtitles(user) && <VideoSubtitles key={videoPath} videoRef={videoRef} videoPath={safeDecode(videoPath)} cues={displayedSubtitles} ticket={signedSubtitles?.path === videoPath ? signedSubtitles.ticket : undefined} />}
            </div>
        </div>
    );
};

export default VideoPlayerModal;
