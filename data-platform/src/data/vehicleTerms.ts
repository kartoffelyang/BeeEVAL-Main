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
