#!/usr/bin/env python3
"""Build the website's source download without local sessions or dependencies."""
import json
import os
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

os.chdir(Path(__file__).resolve().parent)
base = Path('plugins/mermaid-preview')
version = json.loads((base / '.codex-plugin/plugin.json').read_text())['version']
assert json.loads(Path('package.json').read_text())['version'] == version
archive = Path(f'site/FlowPop-{version}.zip')
files = [Path(p) for p in ['.agents/plugins/marketplace.json', 'install.sh', 'iterm-integration.sh',
                          'codex-mermaid', 'watch.py', 'resume.mjs', 'history.mjs',
                          'test/example.md', 'test/preview.test.mjs']]
files.extend(base / p for p in ['.codex-plugin/plugin.json', 'package.json', 'package-lock.json',
             'WebKit.swift', 'diagram.js', 'cache.mjs', 'render.mjs', 'viewer.mjs', 'hooks/hooks.json',
             'hooks/clicks.py', 'hooks/clicks.mjs', 'hooks/stop.mjs', 'hooks/terminal.mjs', 'hooks/split.applescript'])
with ZipFile(archive, 'w', ZIP_DEFLATED) as package:
    for path in files:
        package.write(path, 'FlowPop' / path)
    readme = Path('README.md').read_text()
    readme = re.sub(r'!\[.*?\]\(preview.png\)', '![发布流程渲染示例](example.png)', readme)
    package.writestr('FlowPop/README.md', readme)
    package.write('site/example.png', 'FlowPop/example.png')
page = Path('site/index.html')
text = re.sub(r'FlowPop-\d+\.\d+\.\d+\.zip', archive.name, page.read_text())
page.write_text(re.sub(r'v\d+\.\d+\.\d+', 'v' + version, text))
with ZipFile(archive) as package:
    assert package.testzip() is None
    assert package.getinfo('FlowPop/install.sh').external_attr >> 16 & 0o111
for link in re.findall(r'(?:href|src)="([^"#]+)"', page.read_text()):
    if not link.startswith("https://"):
        assert (page.parent / link).is_file(), link
print(archive)
