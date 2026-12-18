// 被系统重载时只取正文。读完再启动三维场景，即使此时没有 WebGL 也能翻页。
import { createDreamReader, readBookmark } from './dream-reader.js';

export const book = import.meta.glob('/content/dream.json', { eager: true, import: 'default' })['/content/dream.json'];
export const bookmark = readBookmark(book?.scenes?.length);

export function resumeDream() {
  if (!bookmark) return;
  return new Promise((resolve) => {
    const reader = createDreamReader(book, {
      fullscreen: true,
      distance: () => bookmark.distance,
      onClose() {
        reader.dispose();
        resolve();
      },
    });
    reader.read(bookmark.page - 1);
  });
}
