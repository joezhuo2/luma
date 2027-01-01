import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { readFileSync } from "fs";
import { randomBytes } from "crypto";
import { componentTagger } from "lovable-tagger";
import { obsidianApi } from "./server/obsidian/plugin";
import { calendarApi } from "./server/calendar/plugin";
import { mailApi } from "./server/mail/plugin";
import { tradesApi } from "./server/trades/plugin";
import { plaidApi } from "./server/plaid/plugin";
import { wishlistApi } from "./server/wishlist/plugin";
import { aiApi } from "./server/ai/plugin";
import { createAiConfig } from "./server/ai/config";
import { dataApi } from "./server/data/plugin";
import { localSessionApi } from "./server/auth/localSession";
import { createLocalVerifier, createRequireUser } from "./server/auth/requireUser";

const liteStaysOffMain = (): Plugin => ({
  name: "lite-stays-off-main",
  generateBundle(_, bundle) {
    const entry = (name: string) => Object.values(bundle).find((c) => c.type === "chunk" && c.isEntry && c.name === name);
    const main = entry("main");
    const lite = entry("lite");
    if (!main || !lite) return;
    const seen = new Map<string, number>();
    const walk = (file: string, trail: string[], lazyHops: number) => {
      if (file === main.fileName) this.error(`lite.html would load the main app: ${[...trail, file].join(" -> ")}`);
      if ((seen.get(file) ?? -1) >= lazyHops) return;
      seen.set(file, lazyHops);
      const chunk = bundle[file];
      if (chunk?.type !== "chunk") return;
      for (const next of chunk.imports) walk(next, [...trail, file], 0);
      if (lazyHops > 0) for (const next of chunk.dynamicImports) walk(next, [...trail, file], lazyHops - 1);
    };
    walk(lite.fileName, [], 2);
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // The empty prefix loads unprefixed vars too. OBSIDIAN_VAULT_PATH and the
  // GOOGLE_* keys are deliberately not VITE_-prefixed: they are only ever read
  // here, on the server side, so they never get inlined into the client bundle.
  const env = loadEnv(mode, process.cwd(), "");

  // Built once per server so the token cache is shared across both plugins.
  const apiToken = randomBytes(32).toString("hex");
  const requireUser = createRequireUser(createLocalVerifier(apiToken));

  const mailConfig = {
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    microsoftClientId: env.MICROSOFT_CLIENT_ID,
    microsoftClientSecret: env.MICROSOFT_CLIENT_SECRET,
    redirectUri: env.MAIL_REDIRECT_URI,
    aiProvider: env.MAIL_AI_PROVIDER,
    aiModel: env.MAIL_AI_MODEL,
    aiApiKey: env.MAIL_AI_API_KEY,
  };
  // One per server, so a key saved in Settings → AI reaches the Courier at once.
  const ai = createAiConfig(env);

  const { version } = JSON.parse(readFileSync(path.resolve(__dirname, "package.json"), "utf8"));

  return {
    // Shown in Settings → Diagnostics reports (src/lib/native/diagnostics.ts).
    define: {
      __APP_VERSION__: JSON.stringify(version),
    },
    server: {
      // Loopback only. "::" bound every interface, which served the vault and
      // calendar to anything on the same network. Correct while this runs
      // natively on host hardware; inside Docker or WSL2 this would have to
      // return to "0.0.0.0" and the route gating would carry the security
      // burden alone.
      host: "127.0.0.1",
      port: 8080,
      // Tauri's devUrl is fixed at 8080. A second server sliding to 8081
      // would share node_modules/.vite with the first, and their dependency
      // re-optimizations wipe each other's cache (504s, pages failing to load).
      strictPort: true,
      hmr: {
        overlay: false,
      },
      // Cargo writes thousands of files under src-tauri/target during
      // `dev:desktop`; watching them would trigger endless reloads.
      watch: {
        ignored: ["**/src-tauri/**", "**/server-dist/**"],
      },
    },
    // Keep Tauri CLI output visible when Vite runs as its beforeDevCommand.
    clearScreen: false,
    plugins: [
      react(),
      obsidianApi(env.OBSIDIAN_VAULT_PATH, requireUser),
      calendarApi(
        {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          redirectUri: env.GOOGLE_REDIRECT_URI,
          // Written back into .env.local by the OAuth callback, so a restart
          // picks the connection straight back up.
          refreshToken: env.GOOGLE_REFRESH_TOKEN,
          extraRefreshTokens: env.GOOGLE_REFRESH_TOKENS_EXTRA,
        },
        requireUser,
      ),
      aiApi(ai, requireUser),
      mailApi(mailConfig, requireUser, ai),
      tradesApi(mailConfig, requireUser),
      plaidApi({ clientId: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET, env: env.PLAID_ENV }, requireUser),
      wishlistApi(requireUser),
      localSessionApi(apiToken),
      dataApi(
        { rootDir: env.CRYSTAL_DATA_ROOT, supabaseUrl: env.VITE_SUPABASE_URL, supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY },
        requireUser,
      ),
      mode === "development" && componentTagger(),
      liteStaysOffMain(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, "index.html"),
          lite: path.resolve(__dirname, "lite.html"),
        },
        output: {
          assetFileNames: (asset) =>
            asset.names?.includes("eng.traineddata.gz") ? "assets/tesseract/[name][extname]" : "assets/[name]-[hash][extname]",
          // Vendor code in chunks of its own, so their file names (content
          // hashes) only change when the dependency does and an update to the
          // app does not invalidate them. framer-motion is left to Rollup: one
          // chunk for it would pull the animation features, which
          // src/lib/motion/motionFeatures.ts loads after the first render, back into
          // startup.
          manualChunks(id) {
            if (!id.includes("node_modules")) return;
            if (/node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(id)) return "react";
          },
        },
      },
    },
  };
});
