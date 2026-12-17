import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../public/portfolio/', import.meta.url);
const home = readFileSync(new URL('index.html', root), 'utf8');
const ids = new Set(Array.from(home.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
const files = readdirSync(new URL('works/', root)).filter((file) => file.endsWith('.html'));

test('作品集背景视频在确认需要播放前不给浏览器可预加载的地址', () => {
  const video = home.match(/<video class="hero-video"[\s\S]*?<\/video>/)?.[0];
  assert.ok(video);
  assert.match(video, /data-src="assets\/hero-bg-v13-web.mp4"/);
  assert.match(video, /preload="none"/);
  assert.doesNotMatch(video, /\ssrc=|<source|\sautoplay/);
  assert.match(home, /matchMedia\('\(max-width:760px\), \(prefers-reduced-motion: reduce\)'\)/);
});

for (const file of files) {
  test(`${file} 的顶栏链接有效，返回链接落在原作品卡片`, () => {
    const page = readFileSync(new URL('works/' + file, root), 'utf8');
    const targets = Array.from(page.matchAll(/href="\.\.\/index\.html#([^"]+)"/g), (match) => match[1]);
    for (const id of targets) assert.ok(ids.has(id), `首页缺少 #${id}`);
    const back = page.match(/class="back-link" href="\.\.\/index\.html#([^"]+)"/)?.[1];
    assert.ok(back, '缺少返回精选作品的链接');
    const card = Array.from(home.matchAll(/<a\b[^>]+>/g), (match) => match[0])
      .find((tag) => tag.includes(`id="${back}"`));
    assert.ok(card?.includes(`href="works/${file}"`), '返回链接没有对应到原卡片');
  });
}
