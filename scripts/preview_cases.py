"""Read-only evaluation records from the travel report included in the website preview."""
import csv
import json
import unicodedata
from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qs


PROJECT = Path(__file__).resolve().parents[1]
MODEL, VERSION, DOMAIN = '蔚来ET5', '3.2.2', '出行域'
SOURCE_NOTE = {
    'zh': '预览数据来自蔚来 ET5 出行评测报告。可查看原始对话和指标评分，报告未附测试视频。',
    'en': 'These records come from the NIO ET5 travel report. Transcripts and metric scores are available. The archive contains no video files.',
    'ja': 'NIO ET5の移動支援評価レポートに収録された記録です。実際の対話と指標別スコアを確認できます。映像は収録されていません。',
}
LABEL_MAPS = {
    'aggregation/metrics-map': 'metrics', 'aggregation/domains-map': 'domains',
    'aggregation/task-detail-map': 'tasks', 'aggregation/brand-map': 'brands',
}


@lru_cache(maxsize=1)
def translations():
    return json.loads((PROJECT / 'translations/preview/travel-cases.json').read_text())


def localized(key, source):
    return {key: source, **{f'{key}_{lang}': text for lang, text in translations().get(source, {}).items()}}


@lru_cache(maxsize=1)
def records(root):
    source = Path(root) / 'reports/travel/蔚来ET5出行案例明细.csv'
    rows = []
    with source.open(encoding='utf-8-sig', newline='') as stream:
        for item in csv.DictReader(stream):
            scores = json.loads(item['指标评分与评审反馈JSON'] or '[]')
            for score in scores:
                for field in ('feedback', 'selection_reason'):
                    if score.get(field):
                        score.update(localized(field, score[field]))
            rows.append({
                'id': item['record_id'], 'case_id': item['case_id'], 'video_name': '',
                'brand_model': MODEL, 'system_version': VERSION, 'function_domain': DOMAIN,
                'task_detail': item['场景类型'], 'acceptance_tag': item['验收梯度'],
                **localized('case_definition', item['题库请求']),
                'metadata': {
                    **localized('user_question', item['实际提问']),
                    **localized('system_response', item['存储回复']),
                    'task_success': {'True': True, 'False': False}.get(item['任务成功标签']),
                    'response_quality_score': float(item['用例质量分']) if item['用例质量分'] else None,
                },
                'evaluation_scores': scores,
            })
    return rows


def normalized(text):
    return ''.join(c for c in unicodedata.normalize('NFKC', text).casefold() if c.isalnum())


def page(rows, query, case_search):
    params = {k: v[0] for k, v in parse_qs(query, max_num_fields=100).items()}
    fields = ('brand_model', 'system_version', 'function_domain', 'task_detail', 'acceptance_tag', 'case_id', 'video_name')
    matches = [r for r in rows if all(not params.get(k) or r[k] == params[k] for k in fields)]
    if params.get('result_id'):
        matches = [r for r in matches if r['id'] == params['result_id']]
    if params.get('case_id_search'):
        matches = [r for r in matches if params['case_id_search'] in r['case_id']]
    if 'min_score' in params or 'max_score' in params:
        minimum = float(params.get('min_score', '-inf'))
        maximum = float(params.get('max_score', 'inf'))
        exclusive = params.get('max_score_exclusive') == 'true'
        def within(row):
            score = row['metadata']['response_quality_score']
            return score is not None and minimum <= score <= maximum and not (exclusive and score == maximum)
        matches = [r for r in matches if within(r)]
    terms = [normalized(word) for word in params.get('search', '').split()]
    if terms:
        def contains(row):
            text = ' '.join(str(v) for v in [*row.values(), *row['metadata'].values()] if isinstance(v, str))
            haystack = normalized(text)
            return all(term in haystack for term in terms)
        matches = [r for r in matches if contains(r)]
    if params.get('facets_only') == 'true':
        return {'facets': {'task_types': sorted({r['task_detail'] for r in matches}),
                           'difficulties': sorted({r['acceptance_tag'] for r in matches})}}
    matches.sort(key=lambda r: (r['case_id'], r['id']), reverse=params.get('sort_order') == 'desc')
    offset = max(0, int(params.get('offset', 0)))
    limit = min(100, max(1, int(params.get('limit', 30))))
    selected = matches[offset:offset + limit]
    case_ids = list(dict.fromkeys(r['case_id'] for r in matches))
    if params.get('group_by_case') == 'true':
        selected_ids = set(case_ids[offset:offset + limit])
        selected = [r for r in matches if r['case_id'] in selected_ids]
    if case_search or params.get('index_only') == 'true':
        selected = [{k: v for k, v in r.items() if k != 'evaluation_scores'} for r in selected]
    return {'data': selected, 'total': len(matches), 'total_cases': len(case_ids),
            'offset': offset, 'limit': limit, 'warning': SOURCE_NOTE['ja'], 'warning_translations': SOURCE_NOTE}


def read(endpoint, query, root):
    if endpoint in LABEL_MAPS:
        labels = json.loads((PROJECT / 'data-platform/src/locales/en/evaluationLabels.json').read_text())
        return labels[LABEL_MAPS[endpoint]]
    if endpoint == 'video/filter-options':
        return {'brand_models': [MODEL], 'system_versions': [VERSION], 'function_domains': [DOMAIN]}
    if endpoint == 'video/batches':
        return {'batches': []}
    if endpoint == 'aggregation/vehicles':
        count = len({r['case_id'] for r in records(root)})
        return [{'brand_model': MODEL, 'system_version': VERSION, 'video_count': count,
                 'has_cache': False, 'last_computed_at': None}]
    if endpoint in ('cases/search', 'video/all-results'):
        return page(records(root), query, endpoint == 'cases/search')
    return None
