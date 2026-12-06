"""Install the private, version-matched full editions for the public catalog."""
import hashlib
import json
from pathlib import Path
import shutil


def install_reports(root, dist, source):
    catalog = json.loads((root / 'site/assets/report-previews.json').read_text())
    manifest = json.loads((root / 'translations/report-editions.json').read_text())
    if set(catalog) != set(manifest):
        raise ValueError('Report catalog and edition manifest differ')
    destination = dist / 'reports'
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir()
    if not source:
        print('Preview-only build. Set BEEEVAL_REPORT_SOURCE for protected full editions.')
        return
    for report, editions in manifest.items():
        required = {'index.html', 'en.html'}
        if catalog[report].get('japanesePath'):
            required.add('ja.html')
        if set(editions) != required:
            raise ValueError(f'Incomplete editions for {report}')
        (destination / report).mkdir()
        for filename, digest in editions.items():
            src = Path(source) / report / filename
            if hashlib.sha256(src.read_bytes()).hexdigest() != digest:
                raise ValueError(f'Full edition differs from manifest: {report}/{filename}')
            shutil.copyfile(src, destination / report / filename)
