import { definePlugin, runWorker } from "@paperclipai/plugin-sdk";

/**
 * Worker minimal : l'interface lit l'API de l'hôte en même origine (le worker
 * ne peut pas joindre l'API locale, le filtre SSRF bloque les IP privées).
 */
const plugin = definePlugin({
  async setup(ctx) {
    ctx.data.register("health", async () => ({ status: "ok", checkedAt: new Date().toISOString() }));
  },

  async onHealth() {
    return { status: "ok", message: "Questions plugin worker is running" };
  },
});

export default plugin;
runWorker(plugin, import.meta.url);
