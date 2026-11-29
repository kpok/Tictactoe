import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
const configuredOrigin = process.env.THREEFOLD_API_URL?.trim();
let mobileApiOrigin = '';
if (configuredOrigin) {
  const url = new URL(configuredOrigin);
  if (url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') {
    throw new Error('THREEFOLD_API_URL must be an HTTPS origin without credentials or a path');
  }
  mobileApiOrigin = url.origin;
}

await rm(new URL('../dist/',import.meta.url),{recursive:true,force:true});
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});
await cp(new URL('../web/',import.meta.url),new URL('../dist/',import.meta.url),{recursive:true});
await writeFile(new URL('../dist/mobile-config.js', import.meta.url),
  `export const mobileApiOrigin = ${JSON.stringify(mobileApiOrigin)};\n`);
console.log('Built self-contained web/PWA assets in dist/ (online requires the Node server).');
