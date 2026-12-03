import type { CodegenConfig } from '@graphql-codegen/cli';

const config: CodegenConfig = {
  schema: 'schema.graphql',
  documents: ['ops/*.graphql'],
  generates: {
    'out/': {
      preset: 'client',
      presetConfig: { fragmentMasking: false },
      config: { documentMode: 'string', importExtension: '.js', useTypeImports: true, scalars: { Unverified: 'unknown' } },
    },
  },
};
export default config;
