const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

// Bound transform concurrency on hosts exposing many CPUs but limited memory.
// Keep Expo's monorepo resolution, assets and platform defaults intact.
const config = getDefaultConfig(__dirname);
config.maxWorkers = 1;
// Observe additions as well as edits in the shared web/native domain modules.
config.watchFolders = [...new Set([...(config.watchFolders || []), path.resolve(__dirname, "../shared")])];
module.exports = config;
