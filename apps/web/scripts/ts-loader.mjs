import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z0-9]+$/i.test(specifier)
    ) {
      const parentUrl = context.parentURL;
      if (parentUrl) {
        const fileCandidate = new URL(`${specifier}.ts`, parentUrl);
        if (existsSync(fileURLToPath(fileCandidate))) {
          return nextResolve(fileCandidate.href, context);
        }
        const indexCandidate = new URL(`${specifier}/index.ts`, parentUrl);
        if (existsSync(fileURLToPath(indexCandidate))) {
          return nextResolve(indexCandidate.href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
