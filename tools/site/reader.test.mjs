import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderReader } from '../../scripts/reader.mjs';

test('阅读版从内容树生成多级锚点和正文，跳过空站点，并支持部署子路径', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-reader-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'sections'));
  writeFileSync(join(dir, 'site.json'), JSON.stringify({ name: 'A & B' }));
  writeFileSync(join(dir, 'page.md'), '## 标题\n\n**正文**');
  writeFileSync(join(dir, 'sections/01-empty.json'), JSON.stringify({ id: 'empty', title: '空' }));
  writeFileSync(join(dir, 'sections/02-group.json'), JSON.stringify({
    id: 'group', title: '列表', body: '简介',
    children: [{ id: 'sub', title: '分类', children: [{
      id: 'page', title: '详情', file: 'page.md', cover: '/img.jpg',
      links: [{ label: '站内', url: '/demo/' }, { label: '站外', url: 'https://example.org/' }],
    }] }],
  }));
  const html = renderReader(dir, '/nested/');
  assert.match(html, /A &amp; B/);
  assert.doesNotMatch(html, /empty/);
  for (const route of ['group', 'group/sub', 'group/sub/page']) {
    assert.ok(html.includes(`<article id="/${route}"`));
    assert.ok(html.includes(`href="#/${route}"`));
  }
  assert.ok(html.includes('<p>简介</p>'));
  assert.ok(html.includes('<strong>正文</strong>'));
  assert.ok(html.includes('src="/nested/img.jpg"'));
  assert.ok(html.includes('href="/nested/demo/"'));
  assert.ok(html.includes('href="https://example.org/"'));
});
