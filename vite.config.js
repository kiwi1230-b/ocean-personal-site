// Vite 配置：把 three.js 单独打成一个文件，更新网站内容时访客浏览器可继续使用缓存
import { defineConfig } from 'vite';
import { readerPlugin } from './scripts/reader.mjs';
import { sceneAssetPlugin } from './scripts/scene-assets.mjs';
import verified from './scripts/scene-mirror.json' with { type: 'json' };

// 部署在子路径时（如 GitHub Pages 的 https://用户名.github.io/仓库名/）用环境变量 VITE_BASE 指定，默认放在根路径
export default defineConfig({
  define: { __OCEAN_BUILD__: JSON.stringify(new Date().toISOString()) },
  base: process.env.VITE_BASE || '/',
  plugins: [readerPlugin(), sceneAssetPlugin(verified)],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three/ }],
        },
      },
    },
    chunkSizeWarningLimit: 800, // three.js 本身约 700KB（压缩后约 180KB），属正常
  },
});
