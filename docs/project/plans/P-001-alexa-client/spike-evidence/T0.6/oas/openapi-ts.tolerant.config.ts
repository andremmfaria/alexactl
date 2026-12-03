import { defineConfig } from '@hey-api/openapi-ts';

// Tolerance policy of plan D9 expressed as hey-api zod resolvers.
const REQUIRED = new Set<string>(['Device.id']);

export default defineConfig({
  input: 'openapi.yaml',
  output: { path: 'out-hey-tolerant', module: { extension: '.js' } },
  plugins: [
    '@hey-api/typescript',
    {
      name: 'zod',
      '~resolvers': {
        object(ctx: any) {
          const { $, symbols, schema, walk, applyModifiers, plugin } = ctx;
          const z = symbols.z;
          const shape = $.object().pretty();
          for (const name in schema.properties ?? {}) {
            const res = walk(schema.properties[name], { path: ctx.path, plugin });
            ctx._childResults.push(res);
            const fin = applyModifiers(res, { optional: false });
            if (process.env.DBG) console.error('PATH', JSON.stringify(ctx.path?.value ?? ctx.path), name); const isReq = REQUIRED.has(`Device.${name}`);
            shape.prop(name, isReq ? fin.chain : fin.chain.attr('nullish').call());
          }
          const additional = ctx.nodes.additionalProperties(ctx);
          if (additional) return $(z).attr('record').call($(z).attr('string').call(), additional);
          return $(z).attr('looseObject').call(shape);
        },
        enum(ctx: any) {
          return ctx.$(ctx.symbols.z).attr('string').call();
        },
      },
    },
  ],
});
