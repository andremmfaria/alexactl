// Generates scratch projects seeded with the root devDependencies.
import fs from 'node:fs';
import path from 'node:path';
const root = JSON.parse(fs.readFileSync('<repo-checkout>/package.json', 'utf8'));
const mk = (dir, extraDev, extra = {}) => {
  fs.mkdirSync(dir, { recursive: true });
  const pkg = { name: 'spike-' + path.basename(dir), version: '0.0.0', private: true, type: 'module',
    dependencies: { zod: root.dependencies.zod },
    devDependencies: { ...root.devDependencies, ...extraDev }, ...extra };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
};
const cg = { '@graphql-codegen/cli': '8.0.0', '@graphql-codegen/client-preset': '7.0.1' };
mk('g16', { ...cg, graphql: '16.15.0' });
mk('g17', { ...cg, graphql: '17.1.0' });
mk('oat-plain', { 'openapi-typescript': '7.13.0' });
mk('oat-override', { 'openapi-typescript': '7.13.0' }, { overrides: { 'openapi-typescript': { typescript: '$typescript' } } });
mk('hey', { '@hey-api/openapi-ts': '0.99.0' });
