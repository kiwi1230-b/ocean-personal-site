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
      id: 'page', title: '详情', file: 'page.md', layout: 'resume', cover: '/img.jpg',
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
  assert.ok(html.includes('<div class="markdown resume"><h2>标题</h2>'));
  assert.ok(html.includes('<strong>正文</strong>'));
  assert.ok(html.includes('src="/nested/img.jpg"'));
  assert.ok(html.includes('href="/nested/demo/"'));
  assert.ok(html.includes('href="https://example.org/"'));
});

test('作品封面可以直接打开成品，过程链接和站内案例仍可独立访问', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-showcase-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'sections'));
  writeFileSync(join(dir, 'site.json'), JSON.stringify({ name: 'K', tagline: '浅海' }));
  writeFileSync(join(dir, 'sections/01-works.json'), JSON.stringify({
    id: 'works', title: '项目', layout: 'showcase',
    children: [
      { id: 'demo', title: '样例', cover: '/img.webp', links: [{ label: '体验', url: '/demo/' }] },
      {
        id: 'study', title: '练习', actionLabel: '试一试', cover: '/cover.webp', body: '判断依据',
      },
    ],
  }));
  const html = renderReader(dir, '/nested/');
  assert.match(html, /class="work-open" href="\/nested\/demo\/" target="_blank" rel="noopener"/);
  assert.match(html, /loading="lazy" src="\/nested\/img.webp"/);
  assert.match(html, /class="work-detail" href="#\/works\/demo"/);
  assert.match(html, /class="work-open" href="#\/works\/study"/);
  assert.equal((html.match(/class="work-detail"/g) || []).length, 1);
  assert.ok(html.includes('class="reader-cover" loading="lazy" src="/nested/cover.webp"'));
  assert.ok(html.includes('<p>判断依据</p>'));
  assert.ok(html.includes('class="hero-tagline">浅海</p>'));
  assert.ok(html.includes('src="/nested/images/sea.webp"'));
  assert.ok(html.includes('srcset="/nested/images/sea-mobile.webp"'));
  assert.ok(html.includes('<details class="reader-menu">'));
  assert.equal((html.match(/class="article-next"/g) || []).length, 2);
  assert.ok(html.includes('href="#/works/study"><span>下一个项目</span>练习'));
  assert.ok(html.includes('href="#/works/demo"><span>下一个项目</span>样例'));
  assert.doesNotMatch(html, /class="contact-link"/);
});

test('双角色共用封面和详情图，静态可读，台词转义并校验格式', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-duo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'sections'));
  writeFileSync(join(dir, 'site.json'), JSON.stringify({ name: 'K' }));
  const duo = {
    scene: '/garden.svg', caption: '短句预览',
    characters: [
      { name: '甲', image: '/one.webp', lines: ['你 & 我', '一张 "纸"'] },
      { name: '乙', image: '/two.webp', lines: ['<你好>'] },
    ],
  };
  const render = () => {
    writeFileSync(join(dir, 'sections/01-works.json'), JSON.stringify({
      id: 'works', title: '项目', layout: 'showcase', children: [{ id: 'pair', title: '作品', duo }],
    }));
    return renderReader(dir, '/nested/');
  };
  const html = render();
  for (const asset of ['garden.svg', 'one.webp', 'two.webp']) {
    assert.equal(html.split(`src="/nested/${asset}"`).length - 1, 2);
  }
  assert.ok(html.includes('<strong>甲</strong><span>你 &amp; 我</span>'));
  assert.ok(html.includes('data-lines="[&quot;&lt;你好&gt;&quot;]"'));
  assert.ok(html.includes('短句预览'));
  assert.equal(html.match(/data-lines=/g).length, 2);
  duo.characters[1].lines = '格式错误';
  assert.throws(render, /需要背景和两个角色/);
});

test('页尾根据内容树查找作品和联系入口，单个项目不循环到自身', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-links-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'sections'));
  writeFileSync(join(dir, 'site.json'), JSON.stringify({ name: 'K', contactRoute: 'hello' }));
  writeFileSync(join(dir, 'sections/01-cv.json'), JSON.stringify({
    id: 'cv', title: '介绍', body: '## 经历', layout: 'resume',
  }));
  writeFileSync(join(dir, 'sections/02-samples.json'), JSON.stringify({
    id: 'samples', title: '作品', layout: 'showcase', children: [{ id: 'first', title: '样例', body: '内容' }],
  }));
  writeFileSync(join(dir, 'sections/03-hello.json'), JSON.stringify({
    id: 'hello', title: '写信', links: [{ label: '发邮件', url: 'mailto:hi@example.org' }],
  }));
  const html = renderReader(dir, '/nested/');
  assert.ok(html.includes('href="#/samples">看作品'));
  assert.equal((html.match(/class="contact-link" href="#\/hello">写信/g) || []).length, 2);
  assert.ok(html.includes('href="mailto:hi@example.org"'));
  assert.doesNotMatch(html, /下一个项目/);
});
