import { run } from "./generate.ts";

// usage: npm run spec:codegen-graphql [-- --check] [--root <repo>]
// Writes lib/alexa-client/src/generated/graphql/{gql,graphql,index}.ts. With --check it regenerates in
// memory and exits 1 when a committed file differs.

async function main(args: string[]): Promise<number> {
  const i = args.indexOf("--root");
  const root = i >= 0 && args[i + 1] ? args[i + 1] : process.cwd();
  const res = await run(root, args.includes("--check"));
  (res.ok ? console.log : console.error)(res.message);
  return res.ok ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : "codegen-graphql failed");
    process.exitCode = 1;
  },
);
