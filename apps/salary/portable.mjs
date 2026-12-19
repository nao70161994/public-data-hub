// Inline the production build so a single file can be opened locally without a server.
import { readFileSync, writeFileSync } from 'node:fs';
const load = (path) => readFileSync('dist/' + path, 'utf8');
const logo = 'data:image/svg+xml;base64,' + Buffer.from(load('mark.svg')).toString('base64');
const html = load('index.html')
  .replace(
    /<script type="module" src="\/(_astro\/[a-zA-Z0-9_.-]+\.js)"><\/script>/g,
    (_, path) => '<script type="module">' + load(path) + '</script>',
  )
  .replaceAll('/mark.svg', logo)
  .replace(/<a class="permalink"[^>]*>.*?<\/a>/gs, '')
  .replace(/href="\/company\/[a-z0-9-]+\/"/g, 'href="#detail"');
if (/src="\//.test(html) || html.includes('class="permalink"'))
  throw new Error('Check build output before exporting.');
writeFileSync('dist/salary-preview.html', html);
