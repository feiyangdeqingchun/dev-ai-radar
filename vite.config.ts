import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 使用相对路径 base，兼容 GitHub Pages 子路径与 Cloudflare Pages 静态部署
export default defineConfig({
  plugins: [react()],
  base: './',
});
