// tests/helpers/content-source.mjs
export const CONTENT_FILES = ['content/content.js'];
export const CONTENT_SOURCE = CONTENT_FILES.map(file => {
  const path = `C:/Users/ajhar/code/ats-fill-imp_2612021745_331_ats-fill/${file}`;
  return require('fs').readFileSync(path, 'utf8');
}).join('\n');