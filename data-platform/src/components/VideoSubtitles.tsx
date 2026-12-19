import { useEffect, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

type Language = 'zh' | 'en' | 'ja';

export interface SubtitleCue {
    start: number;
    end: number;
    text: Partial<Record<Language, string>>;
}

const labels = {
    zh: { subtitles: '字幕', missing: '当前语言的字幕暂不可用' },
    en: { subtitles: 'Subtitles', missing: 'Subtitles unavailable in this language' },
    ja: { subtitles: '字幕', missing: 'この言語の字幕はありません' },
};

export default function VideoSubtitles({ videoRef, cues }: {
    videoRef: RefObject<HTMLVideoElement | null>;
    cues: readonly SubtitleCue[];
}) {
    const { i18n } = useTranslation();
    const locale = i18n.language.split('-')[0];
    const siteLanguage: Language = locale === 'en' || locale === 'ja' ? locale : 'zh';
    const [selection, setSelection] = useState<Language>();
    const [time, setTime] = useState(0);
    const language = selection ?? siteLanguage;
    const copy = labels[siteLanguage];

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const syncTime = () => setTime(video.currentTime);
        const events = ['loadedmetadata', 'timeupdate', 'seeking', 'seeked', 'emptied'];
        syncTime();
        events.forEach(event => video.addEventListener(event, syncTime));
        return () => events.forEach(event => video.removeEventListener(event, syncTime));
    }, [videoRef]);

    const lines = cues
        .filter(cue => cue.start <= time && time < cue.end)
        .map(cue => cue.text[language])
        .filter(Boolean);
    const available = cues.some(cue => Boolean(cue.text[language]));

    return (
        <section className="shrink-0 border-t border-ink/15 bg-surface-overlay px-5 py-3" aria-label={copy.subtitles}>
            <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-text-primary">{copy.subtitles}</span>
                <div role="group" aria-label={copy.subtitles} className="flex flex-wrap justify-end gap-1">
                    {([
                        ['zh', '中文'], ['en', 'English'], ['ja', '日本語'],
                    ] as const).map(([choice, label]) => (
                        <button
                            key={choice}
                            type="button"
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
            <div data-subtitle-text lang={language} className="min-h-12 max-h-24 overflow-y-auto whitespace-pre-line pt-2 text-center text-base leading-relaxed text-text-primary">
                {available ? lines.join('\n') : <span className="text-sm text-text-secondary" lang={siteLanguage}>{copy.missing}</span>}
            </div>
        </section>
    );
}
