// Empaqueta una función de Supabase (index.ts + _shared) en un solo script para poder correrla en los tests.
// Va en un proceso aparte porque esbuild no anda dentro de happy-dom. Las librerías externas (supabase-js,
// web-push, Anthropic) se cambian por los dobles que define tests/helpers/funciones.js.
import { build } from 'esbuild';

const r = await build({
  entryPoints: [process.argv[2]], bundle: true, write: false, format: 'iife', platform: 'neutral', target: 'es2022',
  plugins: [{ name: 'dobles', setup(b) {
    b.onResolve({ filter: /^(https?:|npm:)/ }, a => ({ path: a.path, namespace: 'doble' }));
    b.onLoad({ filter: /.*/, namespace: 'doble' }, () => ({ contents: 'export const createClient = (...a) => __dobles.createClient(...a); export default __dobles.libreria;', loader: 'js' }));
  } }],
});
process.stdout.write(r.outputFiles[0].text);
