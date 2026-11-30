// Test preload: resolve `server-only` the way Next does on the server (its empty react-server
// build), so server modules load under node:test while still throwing in client bundles.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== "server-only") return nextResolve(specifier, context);
    return nextResolve(specifier, { ...context, conditions: [...context.conditions, "react-server"] });
  },
});
