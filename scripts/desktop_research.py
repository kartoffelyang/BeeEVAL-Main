"""Render public research summaries into the initial desktop HTML."""
from html import escape
import json
from pathlib import Path
import shutil


def label(zh, en, ja):
    return '<span data-zh="{}" data-en="{}" data-ja="{}">{}</span>'.format(
        *(escape(text, quote=True) for text in (zh, en, ja, zh)))


def insert(path, marker, markup):
    source = path.read_text()
    if source.count(marker) != 1:
        raise ValueError(f'Missing or repeated {marker} in {path}')
    path.write_text(source.replace(marker, markup))


def build_desktop_research(root, dist):
    reports = json.loads((dist / 'assets/report-previews.json').read_text())
    features = json.loads((root / 'site/assets/research/desktop-features.json').read_text())
    vehicle_terms = json.loads((root / 'data-platform/src/data/vehicleTerms.json').read_text())
    # Curated claims apply only to the report edition that supplied them.
    features = {key: item for key, item in features.items()
                if key in reports and item['revision'] == reports[key].get('revision')}
    for item in features.values():
        names = vehicle_terms[item['vehicleModel']]['names']
        item['name'] = [names[language] for language in ('zh', 'en', 'ja')]
        src = root / 'data-platform/public/vehicles' / item['vehicleImage']
        dest = dist / 'assets/research' / item['cover']
        if not dest.exists():
            shutil.copyfile(src, dest)

    featured = features.get('zeekr9x')
    intro = label('实车评测', 'Vehicle test', '実車評価')
    score = label('综合评分', 'Overall score', '総合スコア')
    completion = label('任务完成率', 'Task completion', 'タスク完了率')
    link = label('进入 BeeEVAL 数据库', 'Open BeeEVAL Database', 'BeeEVAL データベースを開く')
    scope = label('12 款量产车型对标', '12 production vehicles compared', '量産車12車種を比較')
    title = label(*featured['name']) if featured else ''
    hero = f'''<article class="desktop-feature">
      <div class="feature-photo"><img src="/assets/research/{escape(featured['cover']) if featured else ''}" width="1200" height="480" alt="{escape(featured['name'][1]) if featured else ''}" fetchpriority="high"></div>
      <div class="feature-content"><div class="feature-heading"><div class="feature-type">{intro}</div><h2>{title}</h2></div>
      <dl class="feature-metrics"><div><dt>{score}</dt><dd>3.65 <small>/ 5</small></dd></div><div><dt>{completion}</dt><dd>80.8<small>%</small></dd></div></dl>
      <div class="feature-foot"><span>{scope}</span><a href="/data/">{link} ↗</a></div></div></article>'''
    insert(dist/'index.html', '<!-- desktop:feature -->', hero if featured else '')

    cards = {}
    drafts = []
    limited_free = []
    for key, report in reports.items():
        href = '/preview.html?report=' + key
        if report['access'] == 'admin':
            drafts.append(f'''<div class="library-draft"><span>{label('待上线','Coming soon','公開予定')}</span>
                <h3>{label(report['title'], report['en']['title'], '2026年コックピットAI業界動向白書')}</h3>
                <a hidden data-admin-draft data-report-link="{key}" href="{href}">{label('管理员阅读','Read as administrator','管理者として閲覧')} →</a></div>''')
            continue
        item = features.get(key)
        title = label(*item['name']) if item else label(report['title'],report['en']['title'],report.get('ja',report['en'])['title'])
        finding = label(*item['finding']) if item else label(report['summary'],report['en']['summary'],report.get('ja',report['en'])['summary'])
        image = ''
        if item:
            cover = f'/assets/research/{escape(item["cover"])}'
            scale = item.get('coverScale', 1)
            image = f'<div class="library-cover" style="--cover: url(\'{cover}\'); --cover-scale: {scale}"><img src="{cover}" alt=""></div>'
        badge = label('会员报告','Member report','会員向け')
        if report['access'] == 'free' and report.get('badge') == '限时免费':
            limited_free.append(key)
            badge = '<span class="library-free-badge">' + label('限时免费','Limited-time free','期間限定無料') + '</span>'
        cards[key] = f'''<a class="library-card" data-report-link="{key}" href="{href}"><div class="library-image">{image}</div>
            <div class="library-copy"><div class="library-meta">{badge}<span>中 / EN / 日</span></div>
            <h2>{title}</h2><p>{finding}</p><span class="library-read">{label('查看报告','View report','レポートを見る')} →</span></div></a>'''
    heading = label('已发布的车型研究','Published vehicle studies','公開中の車種別調査')
    library = f'<section class="desktop-library"><h2 class="library-heading">{heading}<small>{len(cards):02d}</small></h2><div class="library-cards">{"".join(cards.values())}</div>{"".join(drafts)}</section>'
    insert(dist/'reports.html', '<!-- desktop:library -->', library)
    home_keys = ['lanshan', 'e260l', 'xpeng-gx', 'vw-idera9x', 'nio-et5']
    ordered_keys = dict.fromkeys([*limited_free, *home_keys, *cards])
    related_keys = [key for key in ordered_keys if key in cards][:max(6, len(limited_free))]
    related = ''.join(cards[k] for k in related_keys)
    insert(dist/'index.html', '<!-- desktop:related -->', f'<div class="desktop-related">{related}</div>' if related else '')
