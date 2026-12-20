import { useEffect, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Converter } from 'opencc-js/t2cn';
import { translateVideoSubtitles } from '../api';
import { correctVerifiedWakeWord } from '../data/vehicleTerms';

type Language = 'zh' | 'en' | 'ja';
const simplify = Converter({ from: 't', to: 'cn' });
const htmlLanguages = { zh: 'zh-CN', en: 'en', ja: 'ja' };

export interface SubtitleCue {
    start: number;
    end: number;
    text: Partial<Record<Language, string>>;
}

const labels = {
    zh: { subtitles: '字幕', missing: '此视频暂时没有带时间戳的语音转写', translating: '正在翻译字幕，视频可继续播放…', failed: '字幕翻译暂未完成', retry: '重试', unavailable: '当前语言的字幕暂不可用' },
    en: { subtitles: 'Subtitles', missing: 'This video does not have a timed transcript yet', translating: 'Translating subtitles… You can keep watching.', failed: 'Could not finish translating the subtitles', retry: 'Retry', unavailable: 'Subtitles are unavailable for this language' },
    ja: { subtitles: '字幕', missing: 'この動画にはまだタイムコード付きの文字起こしがありません', translating: '字幕を翻訳中です。再生は続けられます。', failed: '字幕を翻訳できませんでした', retry: '再試行', unavailable: 'この言語の字幕はありません' },
};

export default function VideoSubtitles({ videoRef, cues, ticket, videoPath }: {
    videoRef: RefObject<HTMLVideoElement | null>;
    cues?: readonly SubtitleCue[];
    ticket?: string;
    videoPath?: string;
}) {
    const { i18n } = useTranslation();
    const locale = i18n.language.split('-')[0];
    const siteLanguage: Language = locale === 'en' || locale === 'ja' ? locale : 'zh';
    const [selection, setSelection] = useState<Language>();
    const [time, setTime] = useState(0);
    const language = selection ?? siteLanguage;
    const copy = labels[language];
    const [translations, setTranslations] = useState<Partial<Record<'en' | 'ja', string[]>>>({});
    const [error, setError] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const originalAvailable = !!cues?.some(cue => cue.text.zh?.trim());
    const available = !!cues?.length && cues.every(cue => !cue.text.zh?.trim() || Boolean(cue.text[language]));
    const translated = language === 'zh' ? undefined : translations[language];
    const canTranslate = !!ticket && originalAvailable && language !== 'zh' && !available && !translated;

    useEffect(() => {
        if (!canTranslate || !ticket) return;
        const controller = new AbortController();
        setError(undefined);
        translateVideoSubtitles(ticket, language, controller.signal).then(lines => {
            if (controller.signal.aborted) return;
            if (!Array.isArray(lines) || lines.length !== cues?.length) throw new Error('Incomplete subtitles');
            setTranslations(current => ({ ...current, [language]: lines }));
        }).catch(() => {
            if (!controller.signal.aborted) setError(language);
        });
        return () => controller.abort();
    }, [ticket, language, canTranslate, cues?.length, attempt]);


    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        let lastCues: string | undefined;
        function syncAt(mediaTime: number) {
            const active = (cues ?? []).flatMap((cue, i) => cue.start <= mediaTime && mediaTime < cue.end ? [i] : []).join(',');
            if (active === lastCues) return;
            lastCues = active;
            setTime(mediaTime);
        }
        const syncTime = () => syncAt(video.seeking ? -1 : video.currentTime);
        const clearTime = () => syncAt(-1);
        const supportsFrameTime = typeof video.requestVideoFrameCallback === 'function';
        let frame = 0;
        if (supportsFrameTime) {
            const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
                if (!video.seeking) syncAt(metadata.mediaTime);
                frame = video.requestVideoFrameCallback(onFrame);
            };
            frame = video.requestVideoFrameCallback(onFrame);
        }
        const syncEvents = supportsFrameTime ? ['loadedmetadata', 'seeked', 'pause'] : ['loadedmetadata', 'seeked', 'pause', 'timeupdate'];
        const clearEvents = ['seeking', 'emptied', 'ended'];
        syncTime();
        syncEvents.forEach(event => video.addEventListener(event, syncTime));
        clearEvents.forEach(event => video.addEventListener(event, clearTime));
        return () => {
            if (supportsFrameTime) video.cancelVideoFrameCallback(frame);
            syncEvents.forEach(event => video.removeEventListener(event, syncTime));
            clearEvents.forEach(event => video.removeEventListener(event, clearTime));
        };
    }, [videoRef, cues]);

    const lines = (cues ?? [])
        .map((cue, i) => cue.start <= time && time < cue.end ? (translated?.[i] || cue.text[language]) : undefined)
        .filter((line): line is string => Boolean(line));
    const subtitleText = language === 'zh'
        ? lines.map(line => correctVerifiedWakeWord(simplify(line), videoPath)).join('\n')
        : lines.join('\n');
    const message = !cues?.length ? copy.missing : canTranslate
        ? (error === language ? copy.failed : copy.translating) : copy.unavailable;

    return (
        <section className="video-subtitles shrink-0 border-t border-ink/15 bg-surface-overlay px-5 py-3" aria-label={copy.subtitles} lang={htmlLanguages[language]}>
            <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-text-primary">{copy.subtitles}</span>
                <div role="group" aria-label={copy.subtitles} className="flex flex-wrap justify-end gap-1">
                    {([
                        ['zh', '中文'], ['en', 'English'], ['ja', '日本語'],
                    ] as const).map(([choice, label]) => (
                        <button
                            key={choice}
                            type="button"
                            lang={htmlLanguages[choice]}
                            aria-pressed={language === choice}
                            onClick={() => setSelection(choice === siteLanguage ? undefined : choice)}
                            className={`min-h-8 rounded-md border px-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${language === choice
                                ? 'border-ink/60 bg-ink text-white'
                                : 'border-transparent text-text-secondary hover:border-ink/20 hover:bg-surface-raised'}`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>
            <div data-subtitle-text className="min-h-12 max-h-24 overflow-y-auto whitespace-pre-line pt-2 text-center text-base leading-relaxed text-text-primary">
                {available || translated ? subtitleText : (
                    <span role="status" className="text-sm text-text-secondary">
                        {message}
                        {canTranslate && error === language && (
                            <button type="button" className="ml-3 underline" onClick={() => setAttempt(n => n + 1)}>{copy.retry}</button>
                        )}
                    </span>
                )}
            </div>
        </section>
    );
}
