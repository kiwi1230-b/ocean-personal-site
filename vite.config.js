// Vite 配置：把 three.js 单独打成一个文件，更新网站内容时访客浏览器可继续使用缓存
import { defineConfig } from 'vite';

export default defineConfig({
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
