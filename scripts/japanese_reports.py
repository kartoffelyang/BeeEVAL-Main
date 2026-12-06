"""Build Japanese editions from the English report layout and localized copy."""
from html import escape, unescape
from html.parser import HTMLParser
import json
import re


class ReportPage(HTMLParser):
    def __init__(self, source, translations):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.translations = translations
        self.lines = [0] + [match.end() for match in re.finditer('\n', source)]
        self.edits = []
        self.pending_text = None
        self.raw = False

    def source_offset(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def replace_text(self, end):
        start = self.pending_text
        self.pending_text = None
        if start is None:
            return
        raw = self.source[start:end]
        value = unescape(raw).strip()
        if value in self.translations:
            localized = escape(self.translations[value], quote=False)
            self.edits.append((start, end, raw.replace(raw.strip(), localized)))

    def handle_starttag(self, tag, attrs):
        self.replace_text(self.source_offset())
        self.raw = tag in ('script', 'style')
        original = self.get_starttag_text()
        def attribute(match):
            name, quote, value = match.groups()
            translated = 'ja' if tag == 'html' and name == 'lang' else self.translations.get(unescape(value))
            if translated is None:
                return match.group()
            return name + '=' + quote + escape(translated, quote=True) + quote
        updated = re.sub(r"""\b(lang|title|alt|placeholder|aria-label)=(["'])(.*?)\2""", attribute, original)
        if updated != original:
            start = self.source_offset()
            self.edits.append((start, start + len(original), updated))

    def handle_endtag(self, tag):
        self.replace_text(self.source_offset())
        self.raw = False

    def handle_data(self, data):
        if not self.raw and self.pending_text is None:
            self.pending_text = self.source_offset()

    handle_entityref = handle_data
    handle_charref = handle_data

    def handle_comment(self, data):
        self.replace_text(self.source_offset())

    def render(self):
        self.feed(self.source)
        self.close()
        self.replace_text(len(self.source))
        chunks = []
        previous = 0
        for start, end, value in self.edits:
            chunks.extend((self.source[previous:start], value))
            previous = end
        return ''.join(chunks) + self.source[previous:]


def build_japanese_reports(root, dist):
    for english in (dist / 'reports').glob('*/en.html'):
        catalog = root / 'translations' / 'reports' / (english.parent.name + '.json')
        if not catalog.is_file():
            continue
        translations = json.loads(catalog.read_text())
        # The translation catalog is keyed to the exact English edition in Git.
        original = root / 'site' / 'reports' / english.parent.name / 'en.html'
        source = original.read_text()
        rendered = ReportPage(source, translations).render()
        if source != english.read_text():
            notice = ('<aside lang="ja" style="padding:12px 4%;background:#fff7dc;color:#27241c;'
                      'font:15px/1.6 sans-serif">日本語版は翻訳時点の評価内容を掲載しています。'
                      ' 最新版を読む　<a href="index.html">中文</a> ／ '
                      '<a href="en.html" lang="en">English</a></aside>')
            rendered = re.sub(r'<body\b[^>]*>', lambda match: match.group() + notice,
                              rendered, count=1, flags=re.IGNORECASE)
        english.with_name('ja.html').write_text(rendered)
