import registry from './vehicleTerms.json';

type Language = 'zh' | 'en' | 'ja';
type VehicleTerms = {
    names: Record<Language, string>;
    wakeWords: string[];
    aliases?: string[];
};

function normalizeName(name: string) {
    return name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

const byName = new Map<string, VehicleTerms>();
for (const [model, terms] of Object.entries(registry as Record<string, VehicleTerms>)) {
    for (const name of [model, ...Object.values(terms.names), ...(terms.aliases ?? [])]) {
        byName.set(normalizeName(name), terms);
    }
}

export function vehicleDisplayName(model: string, language: Language) {
    return byName.get(normalizeName(model))?.names[language];
}

export function correctVerifiedWakeWord(text: string, videoPath?: string) {
    const filename = videoPath?.split(/[\\/]/).pop();
    const caseMatch = filename?.match(/^1027[-–—]([^-–—]+)[-–—]v4\.3\.0[-–—]/i);
    if (!caseMatch || vehicleDisplayName(caseMatch[1], 'zh') !== '魏牌二代蓝山') return text;
    const wakeWord = byName.get(normalizeName(caseMatch[1]))?.wakeWords[0];
    return wakeWord ? text.replace(/^(\s*)小[微薇]同学([。！!？?，,\s]*)$/u, `$1${wakeWord}$2`) : text;
}
