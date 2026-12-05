// The review bundle includes the en→ja model. Published builds use the authenticated
// translation API directly, with no browser model or additional external service.
const pair = { from: 'en', to: 'ja' };
const assets = `${import.meta.env.BASE_URL}review-model/`;
type Call = (name: string, args: unknown[], transfer?: Transferable[]) => Promise<unknown>;
let ready: Promise<Call> | undefined;

async function startWorker(): Promise<Call> {
  const worker = new Worker(assets + 'translator-worker.js');
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let sequence = 0;
  let unavailable = false;
  worker.onmessage = ({ data }) => {
    const callback = pending.get(data.id);
    if (!callback) return;
    pending.delete(data.id);
    if (data.error) callback.reject(new Error(data.error.message));
    else callback.resolve(data.result);
  };
  worker.onerror = () => {
    unavailable = true;
    for (const callback of pending.values()) callback.reject(new Error('Translation worker unavailable'));
    pending.clear();
    ready = undefined;
    worker.terminate();
  };
  const call: Call = (name, args, transfer = []) => new Promise((resolve, reject) => {
    if (unavailable) return reject(new Error('Translation worker unavailable'));
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, name, args }, transfer);
  });
  const read = async (name: string) => {
    const response = await fetch(assets + name);
    if (!response.ok) throw new Error('Japanese model asset unavailable');
    return response.arrayBuffer();
  };
  try {
    await call('initialize', [{ cacheSize: 0 }]);
    const [model, shortlist, source, target] = await Promise.all(['model', 'lex', 'srcvocab', 'trgvocab'].map(read));
    await call('loadTranslationModel', [pair, { model, shortlist, vocabs: [source, target] }], [model, shortlist, source, target]);
    return call;
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

export async function previewJapanese(text: string, savedEnglish: string | null | undefined, getEnglish: (text: string) => Promise<string>) {
  const hasHan = (s: string) => /[一-鿿]/.test(s);
  const knownEnglish = savedEnglish?.trim();
  const source = knownEnglish && !hasHan(knownEnglish) ? knownEnglish : hasHan(text) ? await getEnglish(text) : text;
  if (!source?.trim() || (hasHan(text) && source.trim() === text.trim())) throw new Error('English translation unavailable');
  ready ??= startWorker().catch(error => { ready = undefined; throw error; });
  const translate = await ready;
  const texts = async (sources: string[]) => {
    const result = await translate('translate', [{
      models: [pair], texts: sources.map(text => ({ text, html: false, qualityScores: false })),
    }]) as { target: { text: string } }[];
    return result.map(entry => entry.target.text);
  };
  // Bergamot can translate a unit or round a value. Keep each complete measurement
  // together and restore it at its translated position, including repeated values.
  const protectedTerm = /(BeeEVAL|BeeScene|\d+(?:[.,]\d+)?[ \t]*(?:ms|µs|μs|km\/h|m\/s|chars\/s|tokens\/s|kWh|dB|Hz|°C|fps|s)(?![A-Za-z])|[A-Za-z0-9._:/+%-]*\d[A-Za-z0-9_:/+%-]*(?:\.[A-Za-z0-9]+)*)/g;
  const parts = source.split(protectedTerm);
  const markerBase = 91623001;
  const markers = new Map<string, string>();
  const masked = parts.map((part, index) => {
    if (index % 2 === 0) return part;
    const marker = String(markerBase + markers.size);
    markers.set(marker, part);
    return marker;
  }).join('');
  const [sentence] = await texts([masked]);
  const remaining = new Map(markers);
  let duplicate = false;
  let translated = sentence.replace(/\d+/g, number => {
    if (!markers.has(number)) return number;
    if (!remaining.delete(number)) duplicate = true;
    return markers.get(number)!;
  });
  if (remaining.size || duplicate) {
    // When the model drops a marker, translate only the surrounding prose.
    const prose = parts.filter((part, i) => i % 2 === 0 && /\p{L}/u.test(part));
    const localized = await texts(prose);
    let next = 0;
    translated = parts.map((part, i) => i % 2 === 0 && /\p{L}/u.test(part) ? localized[next++] : part).join('');
  }
  if (!translated?.trim()) throw new Error('Japanese translation unavailable');
  return { original: text, translated };
}
